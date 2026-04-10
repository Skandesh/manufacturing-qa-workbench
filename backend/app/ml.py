from __future__ import annotations

import csv
import io
from collections import Counter
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from joblib import dump, load
from sklearn.ensemble import RandomForestClassifier
from sklearn.feature_extraction import DictVectorizer
from sklearn.metrics import accuracy_score, f1_score, precision_score, recall_score, roc_auc_score
from sklearn.model_selection import train_test_split

from .config_loader import DATASET_PATH, MODEL_PATH, load_config
from .database import count_feedback_rows, record_predictions
from .schemas import OperatorContext

DEFAULT_OPERATOR_CONTEXT = OperatorContext().model_dump(by_alias=False)

FEATURE_NUMERIC_FIELDS = [
  "vibration_rms",
  "temperature_motor",
  "current_phase_avg",
  "pressure_level",
  "rpm",
  "hours_since_maintenance",
  "ambient_temp",
  "rul_hours",
  "estimated_repair_cost",
]
FEATURE_CATEGORICAL_FIELDS = ["machine_type", "operating_mode"]
CORE_SENSOR_FIELDS = [
  "vibration_rms",
  "temperature_motor",
  "current_phase_avg",
  "pressure_level",
  "hours_since_maintenance",
  "rul_hours",
]
APPROVER_ORDER = [
  "Production Supervisor",
  "QA Reviewer",
  "QR Reviewer",
  "Engineering",
  "EHS",
]
DEVIATION_LABELS = {
  "within_sop": "No deviation / within SOP",
  "process_parameter_deviation": "Process parameter deviation",
  "maintenance_deferral": "Maintenance deferral",
  "batch_release_hold": "Batch release hold",
}


def has_text(value: Any) -> bool:
  return value is not None and str(value).strip() != ""


def as_float(value: Any) -> float | None:
  if not has_text(value):
    return None
  try:
    return float(value)
  except (TypeError, ValueError):
    return None


def as_int(value: Any) -> int | None:
  numeric = as_float(value)
  return int(numeric) if numeric is not None else None


def clip(value: float, lower: float = 0, upper: float = 100) -> float:
  return max(lower, min(upper, value))


def ordered_unique(values: list[str]) -> list[str]:
  seen: set[str] = set()
  ordered: list[str] = []
  for value in values:
    if not value or value in seen:
      continue
    seen.add(value)
    ordered.append(value)
  return ordered


def ordered_approvers(values: set[str]) -> list[str]:
  return sorted(
    values,
    key=lambda value: APPROVER_ORDER.index(value) if value in APPROVER_ORDER else 999,
  )


def parse_csv_text(csv_text: str) -> list[dict[str, str]]:
  buffer = io.StringIO(csv_text.lstrip("\ufeff"))
  reader = csv.DictReader(buffer)
  if reader.fieldnames is None:
    raise ValueError("CSV must include a header row.")

  rows: list[dict[str, str]] = []
  for raw_row in reader:
    cleaned_row = {
      (key or "").strip(): (value or "").strip()
      for key, value in raw_row.items()
      if key
    }
    if any(has_text(value) for value in cleaned_row.values()):
      rows.append(cleaned_row)
  return rows


def read_csv_file(path: str) -> list[dict[str, str]]:
  with open(path, "r", encoding="utf-8") as handle:
    return parse_csv_text(handle.read())


def normalize_context(context: dict[str, Any] | OperatorContext | None) -> dict[str, Any]:
  if isinstance(context, OperatorContext):
    return context.model_dump(by_alias=False)

  if isinstance(context, dict):
    return OperatorContext(**context).model_dump(by_alias=False)

  return DEFAULT_OPERATOR_CONTEXT.copy()


def normalize_rows(
  raw_rows: list[dict[str, str]],
  context: dict[str, Any] | OperatorContext | None = None,
) -> list[dict[str, Any]]:
  normalized_context = normalize_context(context)
  normalized_rows: list[dict[str, Any]] = []

  for index, raw_row in enumerate(raw_rows):
    machine_id = str(raw_row.get("machine_id") or f"M-{index + 1:03d}")
    request_id = f"{normalized_context['batch_id']}-{machine_id}-{index + 1:04d}"

    row = {
      "history_id": str(uuid4()),
      "created_at": datetime.now(timezone.utc).isoformat(),
      "request_id": request_id,
      "timestamp": raw_row.get("timestamp") or datetime.now(timezone.utc).isoformat(),
      "machine_id": machine_id,
      "machine_type": raw_row.get("machine_type") or "Unknown",
      "vibration_rms": as_float(raw_row.get("vibration_rms")),
      "temperature_motor": as_float(raw_row.get("temperature_motor")),
      "current_phase_avg": as_float(raw_row.get("current_phase_avg")),
      "pressure_level": as_float(raw_row.get("pressure_level")),
      "rpm": as_float(raw_row.get("rpm")),
      "operating_mode": raw_row.get("operating_mode") or "unknown",
      "hours_since_maintenance": as_float(raw_row.get("hours_since_maintenance")),
      "ambient_temp": as_float(raw_row.get("ambient_temp")),
      "rul_hours": as_float(raw_row.get("rul_hours")),
      "estimated_repair_cost": as_float(raw_row.get("estimated_repair_cost")),
      "historical_failure_proxy": as_int(raw_row.get("failure_within_24h")),
      "failure_type": raw_row.get("failure_type") or "unknown",
      **normalized_context,
    }
    row["input_payload"] = {
      key: row[key]
      for key in [
        "timestamp",
        "machine_id",
        "machine_type",
        "vibration_rms",
        "temperature_motor",
        "current_phase_avg",
        "pressure_level",
        "rpm",
        "operating_mode",
        "hours_since_maintenance",
        "ambient_temp",
        "rul_hours",
        "estimated_repair_cost",
        "historical_failure_proxy",
        "failure_type",
        "plant",
        "line",
        "batch_id",
        "product_family",
        "requested_duration_hours",
        "evidence_attached",
        "operator_justification",
        "requested_action",
      ]
    }
    normalized_rows.append(row)

  return normalized_rows


def build_feature_vector(row: dict[str, Any]) -> dict[str, Any]:
  features: dict[str, Any] = {}

  for field_name in FEATURE_NUMERIC_FIELDS:
    value = row.get(field_name)
    features[field_name] = 0.0 if value is None else float(value)
    features[f"{field_name}_missing"] = 1.0 if value is None else 0.0

  for field_name in FEATURE_CATEGORICAL_FIELDS:
    features[field_name] = row.get(field_name) or "unknown"

  return features


def _metric_status(value: float | None, metric_config: dict[str, Any]) -> str | None:
  if value is None:
    return None

  def breaches(lower: float | None, upper: float | None) -> bool:
    if lower is not None and upper is not None:
      return value < lower or value > upper
    if lower is not None:
      return value >= lower
    if upper is not None:
      return value <= upper
    return False

  reject = breaches(metric_config.get("reject_min"), metric_config.get("reject_max"))
  warning = breaches(metric_config.get("warning_min"), metric_config.get("warning_max"))

  if reject:
    return "reject"
  if warning:
    return "review"
  return None


def _risk_reason(label: str, value: float, units: str, status: str) -> str:
  qualifier = "critical breach" if status == "reject" else "warning band"
  suffix = f" {units}".strip()
  return f"{label} is {value:.2f}{suffix} which enters the SOP {qualifier}."


def _route_key(
  row: dict[str, Any],
  triggered_routes: set[str],
  severe_hold: bool,
  predicted_disposition: str,
) -> str:
  if severe_hold:
    return "batch_release_hold"
  if "maintenance_deferral" in triggered_routes or row["requested_action"] == "maintenance_deferral":
    return "maintenance_deferral"
  if predicted_disposition != "Likely Approve":
    return "process_parameter_deviation"
  return "within_sop"


def _qa_recommendation(predicted_disposition: str) -> str:
  if predicted_disposition == "Likely Reject":
    return "QA should recommend rejection and escalate to QR plus engineering."
  if predicted_disposition == "Proceed with Conditions":
    return "QA should collect controls, verify evidence, and route to QR for final disposition."
  return "QA can recommend approval while preserving routine line monitoring."


def _score_request(
  row: dict[str, Any],
  failure_probability: float,
  config: dict[str, Any],
) -> dict[str, Any]:
  quality_risk = 0.0
  safety_risk = 0.0
  delivery_risk = 0.0
  trigger_reasons: list[str] = []
  recommended_controls: list[str] = []
  approvers: set[str] = set()
  triggered_routes: set[str] = set()
  severe_hold = False

  for metric_name, metric_config in config["metrics"].items():
    status = _metric_status(row.get(metric_name), metric_config)
    if status is None:
      continue

    risk_weights = metric_config.get("risk", {})
    multiplier = 1.0 if status == "review" else 1.45
    quality_risk += float(risk_weights.get("quality", 0)) * multiplier
    safety_risk += float(risk_weights.get("safety", 0)) * multiplier
    delivery_risk += float(risk_weights.get("delivery", 0)) * multiplier
    trigger_reasons.append(
      _risk_reason(
        metric_config.get("label", metric_name),
        float(row[metric_name]),
        metric_config.get("units", ""),
        status,
      )
    )
    recommended_controls.extend(metric_config.get("controls", []))

    if metric_name in {"hours_since_maintenance", "rul_hours"}:
      triggered_routes.add("maintenance_deferral")
    else:
      triggered_routes.add("process_parameter_deviation")

    if status == "reject" and metric_name in {"temperature_motor", "pressure_level"}:
      severe_hold = True

  missing_fields = [field for field in CORE_SENSOR_FIELDS if row.get(field) is None]
  if missing_fields:
    quality_risk += 6
    delivery_risk += 8
    trigger_reasons.append(
      "Missing critical telemetry fields: " + ", ".join(missing_fields) + "."
    )
    recommended_controls.append(
      "Complete the missing telemetry before QA releases the request."
    )
    triggered_routes.add("process_parameter_deviation")

  if not row["evidence_attached"]:
    quality_risk += 6
    safety_risk += 4
    trigger_reasons.append(
      "Supporting evidence package is missing for this operator request."
    )
    recommended_controls.append("Attach batch evidence and deviation screenshots.")

  justification_min_length = config["approval_policy"]["justification_min_length"]
  if len(row["operator_justification"].strip()) < justification_min_length:
    quality_risk += 4
    delivery_risk += 6
    trigger_reasons.append(
      "Operator justification is below the SOP narrative minimum."
    )
    recommended_controls.append(
      "Expand the justification with probable cause and containment details."
    )

  context_rule = config.get("context_rules", {}).get(row["requested_action"], {})
  extra_risk = context_rule.get("extra_risk", {})
  quality_risk += float(extra_risk.get("quality", 0))
  safety_risk += float(extra_risk.get("safety", 0))
  delivery_risk += float(extra_risk.get("delivery", 0))
  approvers.update(context_rule.get("approvers", []))
  recommended_controls.extend(context_rule.get("controls", []))

  if row["requested_action"] == "hold_release":
    triggered_routes.add("batch_release_hold")
    severe_hold = True

  weights = config["weights"]
  quality_risk = clip(round(quality_risk))
  safety_risk = clip(round(safety_risk))
  delivery_risk = clip(round(delivery_risk))

  sop_risk_score = clip(
    round(
      quality_risk * float(weights["quality"])
      + safety_risk * float(weights["safety"])
      + delivery_risk * float(weights["delivery"])
    )
  )
  ml_failure_probability = round(float(failure_probability), 4)
  overall_risk_score = clip(
    round(
      sop_risk_score * float(weights["sop_risk"])
      + (ml_failure_probability * 100) * float(weights["ml_failure"])
      + (8 if severe_hold else 0)
    )
  )

  approval_policy = config["approval_policy"]
  if (
    severe_hold
    or ml_failure_probability >= float(approval_policy["reject_failure_probability"])
    or overall_risk_score >= float(approval_policy["reject_min_risk"])
  ):
    predicted_disposition = "Likely Reject"
  elif (
    trigger_reasons
    or ml_failure_probability >= float(approval_policy["review_failure_probability"])
    or overall_risk_score >= float(approval_policy["review_min_risk"])
  ):
    predicted_disposition = "Proceed with Conditions"
  else:
    predicted_disposition = "Likely Approve"

  primary_route = _route_key(row, triggered_routes, severe_hold, predicted_disposition)
  approvers.update(config["routing"].get(primary_route, []))

  if predicted_disposition != "Likely Approve":
    approvers.add("QR Reviewer")
  if severe_hold or safety_risk >= 60:
    approvers.add("EHS")

  trigger_reasons = ordered_unique(trigger_reasons)
  recommended_controls = ordered_unique(recommended_controls)
  if not recommended_controls:
    recommended_controls = [
      "Continue routine process verification and archive the approval package."
    ]

  approval_likelihood_pct = int(
    clip(
      round(100 - overall_risk_score + (4 if predicted_disposition == "Likely Approve" else 0)),
      1,
      99,
    )
  )
  prediction_confidence_pct = int(
    clip(
      round(
        55
        + abs(ml_failure_probability - 0.5) * 70
        + min(len(trigger_reasons), 6) * 3
      ),
      55,
      98,
    )
  )

  prediction = {
    **row,
    "predicted_disposition": predicted_disposition,
    "overall_risk_score": int(overall_risk_score),
    "quality_risk_score": int(quality_risk),
    "safety_risk_score": int(safety_risk),
    "delivery_risk_score": int(delivery_risk),
    "sop_risk_score": int(sop_risk_score),
    "ml_failure_probability": ml_failure_probability,
    "approval_likelihood_pct": approval_likelihood_pct,
    "prediction_confidence_pct": prediction_confidence_pct,
    "derived_deviation_type": DEVIATION_LABELS[primary_route],
    "required_approvers": ordered_approvers(approvers),
    "trigger_reasons": trigger_reasons,
    "recommended_controls": recommended_controls,
    "qa_recommendation": _qa_recommendation(predicted_disposition),
  }
  prediction["input_payload"] = row["input_payload"]
  return prediction


def _build_proxy_summary(predictions: list[dict[str, Any]]) -> dict[str, Any]:
  proxy_rows = [
    row for row in predictions if row.get("historical_failure_proxy") in {0, 1}
  ]
  failure_rows = [row for row in proxy_rows if row["historical_failure_proxy"] == 1]
  if not failure_rows:
    return {
      "available": bool(proxy_rows),
      "failure_rows": 0,
      "reject_capture_rate": None,
      "attention_capture_rate": None,
    }

  rejected_failures = [
    row for row in failure_rows if row["predicted_disposition"] == "Likely Reject"
  ]
  attention_failures = [
    row
    for row in failure_rows
    if row["predicted_disposition"] != "Likely Approve"
  ]
  return {
    "available": True,
    "failure_rows": len(failure_rows),
    "reject_capture_rate": round(len(rejected_failures) / len(failure_rows), 3),
    "attention_capture_rate": round(len(attention_failures) / len(failure_rows), 3),
  }


def _summarize_predictions(
  predictions: list[dict[str, Any]],
  model_summary: dict[str, Any],
) -> dict[str, Any]:
  counts = {
    "Likely Approve": 0,
    "Proceed with Conditions": 0,
    "Likely Reject": 0,
  }
  for prediction in predictions:
    counts[prediction["predicted_disposition"]] += 1

  total = len(predictions)
  average_risk = round(
    sum(prediction["overall_risk_score"] for prediction in predictions) / total,
    2,
  )
  average_failure_probability = round(
    sum(prediction["ml_failure_probability"] for prediction in predictions) / total,
    3,
  )

  return {
    "total_requests": total,
    "counts": counts,
    "average_risk_score": average_risk,
    "highest_risk_score": max(prediction["overall_risk_score"] for prediction in predictions),
    "average_ml_failure_probability": average_failure_probability,
    "historical_proxy": _build_proxy_summary(predictions),
    "model_version": model_summary.get("model_version"),
  }


def _extract_training_dataset(
  normalized_rows: list[dict[str, Any]],
  target_column: str,
) -> tuple[list[dict[str, Any]], list[int]]:
  features: list[dict[str, Any]] = []
  labels: list[int] = []

  for row in normalized_rows:
    target_value = row.get("historical_failure_proxy") if target_column == "failure_within_24h" else as_int(row.get(target_column))
    if target_value not in {0, 1}:
      continue
    features.append(build_feature_vector(row))
    labels.append(int(target_value))

  if not features:
    raise ValueError("Training dataset does not contain any labeled rows.")

  class_balance = Counter(labels)
  if len(class_balance) < 2:
    raise ValueError("Training dataset must include both failure and non-failure rows.")

  return features, labels


def _serialize_metrics(
  truth: list[int],
  predictions: list[int],
  probabilities: list[float],
) -> dict[str, float | None]:
  metrics: dict[str, float | None] = {
    "accuracy": round(float(accuracy_score(truth, predictions)), 4),
    "precision": round(float(precision_score(truth, predictions, zero_division=0)), 4),
    "recall": round(float(recall_score(truth, predictions, zero_division=0)), 4),
    "f1": round(float(f1_score(truth, predictions, zero_division=0)), 4),
  }

  try:
    metrics["roc_auc"] = round(float(roc_auc_score(truth, probabilities)), 4)
  except ValueError:
    metrics["roc_auc"] = None

  return metrics


def _bundle_summary(bundle: dict[str, Any]) -> dict[str, Any]:
  return {
    "trained": True,
    "model_version": bundle["model_version"],
    "trained_at": bundle["trained_at"],
    "training_source": bundle["training_source"],
    "sample_count": bundle["sample_count"],
    "feature_count": bundle["feature_count"],
    "metrics": bundle["metrics"],
    "class_balance": bundle["class_balance"],
    "feedback_rows": count_feedback_rows(),
  }


def load_model_bundle() -> dict[str, Any] | None:
  if not MODEL_PATH.exists():
    return None
  return load(MODEL_PATH)


def train_model(
  csv_text: str | None = None,
  source_name: str | None = None,
  target_column: str = "failure_within_24h",
) -> dict[str, Any]:
  raw_rows = parse_csv_text(csv_text) if csv_text else read_csv_file(str(DATASET_PATH))
  normalized_rows = normalize_rows(raw_rows)
  features, labels = _extract_training_dataset(normalized_rows, target_column)

  class_balance = Counter(labels)
  use_holdout = len(labels) >= 50 and min(class_balance.values()) >= 2

  if use_holdout:
    train_features, test_features, train_labels, test_labels = train_test_split(
      features,
      labels,
      test_size=0.2,
      random_state=42,
      stratify=labels,
    )
  else:
    train_features = features
    test_features = features
    train_labels = labels
    test_labels = labels

  vectorizer = DictVectorizer(sparse=False)
  train_matrix = vectorizer.fit_transform(train_features)
  model = RandomForestClassifier(
    n_estimators=220,
    max_depth=10,
    min_samples_leaf=2,
    class_weight="balanced_subsample",
    random_state=42,
  )
  model.fit(train_matrix, train_labels)

  test_matrix = vectorizer.transform(test_features)
  predicted_labels = model.predict(test_matrix).tolist()
  positive_class_index = list(model.classes_).index(1)
  probabilities = model.predict_proba(test_matrix)[:, positive_class_index].tolist()

  trained_at = datetime.now(timezone.utc).isoformat()
  bundle = {
    "model_version": datetime.now(timezone.utc).strftime("%Y.%m.%d.%H%M%S"),
    "trained_at": trained_at,
    "training_source": source_name or DATASET_PATH.name,
    "sample_count": len(labels),
    "feature_count": len(vectorizer.get_feature_names_out()),
    "metrics": _serialize_metrics(test_labels, predicted_labels, probabilities),
    "class_balance": {
      "negative": int(class_balance[0]),
      "positive": int(class_balance[1]),
    },
    "target_column": target_column,
    "vectorizer": vectorizer,
    "model": model,
  }
  dump(bundle, MODEL_PATH)
  return _bundle_summary(bundle)


def ensure_model_ready() -> dict[str, Any]:
  bundle = load_model_bundle()
  if bundle is None:
    return train_model()
  return _bundle_summary(bundle)


def get_model_summary() -> dict[str, Any]:
  bundle = load_model_bundle()
  if bundle is None:
    return {
      "trained": False,
      "model_version": None,
      "trained_at": None,
      "training_source": None,
      "sample_count": 0,
      "feature_count": 0,
      "metrics": {},
      "class_balance": {"negative": 0, "positive": 0},
      "feedback_rows": count_feedback_rows(),
    }
  return _bundle_summary(bundle)


def predict_batch(
  csv_text: str,
  context: dict[str, Any] | OperatorContext | None,
  source_name: str = "operator-upload.csv",
  persist_history: bool = True,
) -> dict[str, Any]:
  bundle = load_model_bundle()
  if bundle is None:
    train_model()
    bundle = load_model_bundle()

  if bundle is None:
    raise ValueError("Model is not available for prediction.")

  raw_rows = parse_csv_text(csv_text)
  normalized_rows = normalize_rows(raw_rows, context)
  if not normalized_rows:
    raise ValueError("Operator CSV does not contain any rows to score.")

  vectorizer: DictVectorizer = bundle["vectorizer"]
  model: RandomForestClassifier = bundle["model"]
  feature_matrix = vectorizer.transform([build_feature_vector(row) for row in normalized_rows])
  positive_class_index = list(model.classes_).index(1)
  probabilities = model.predict_proba(feature_matrix)[:, positive_class_index].tolist()

  config = load_config()
  predictions = [
    _score_request(row, probability, config)
    for row, probability in zip(normalized_rows, probabilities, strict=True)
  ]

  if persist_history:
    record_predictions(
      predictions,
      source_name,
      bundle["model_version"],
      config["metadata"]["version"],
    )

  model_summary = _bundle_summary(bundle)
  return {
    "evaluated_at": datetime.now(timezone.utc).isoformat(),
    "rows": predictions,
    "summary": _summarize_predictions(predictions, model_summary),
    "model_summary": model_summary,
    "sop_version": config["metadata"]["version"],
  }
