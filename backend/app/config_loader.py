from __future__ import annotations

import json
import os
from copy import deepcopy
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

BACKEND_ROOT = Path(__file__).resolve().parents[1]


def _resolve_path(env_name: str, fallback: str) -> Path:
  value = os.environ.get(env_name)
  return Path(value).expanduser().resolve() if value else BACKEND_ROOT / fallback


CONFIG_PATH = _resolve_path("MANUFACTURING_QA_CONFIG_PATH", "config/sop_metrics.json")
DATASET_PATH = _resolve_path(
  "MANUFACTURING_QA_DATASET_PATH",
  "data/predictive_maintenance_v3.csv",
)
MODEL_PATH = _resolve_path("MANUFACTURING_QA_MODEL_PATH", "storage/approval_model.joblib")
DATABASE_PATH = _resolve_path("MANUFACTURING_QA_DB_PATH", "storage/history.db")

MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
DATABASE_PATH.parent.mkdir(parents=True, exist_ok=True)


def validate_config(config: dict[str, Any]) -> None:
  required_sections = ["metadata", "approval_policy", "weights", "metrics", "routing"]
  for section in required_sections:
    if section not in config:
      raise ValueError(f"Missing SOP section: {section}")

  if not isinstance(config["metrics"], dict) or not config["metrics"]:
    raise ValueError("SOP metrics must be a non-empty object.")

  for metric_name, metric_config in config["metrics"].items():
    if "risk" not in metric_config:
      raise ValueError(f"Metric {metric_name} is missing the risk block.")

  approval_policy = config["approval_policy"]
  for key in [
    "approve_max_risk",
    "review_min_risk",
    "reject_min_risk",
    "review_failure_probability",
    "reject_failure_probability",
    "justification_min_length",
  ]:
    if key not in approval_policy:
      raise ValueError(f"approval_policy.{key} is required.")


def load_config() -> dict[str, Any]:
  with CONFIG_PATH.open("r", encoding="utf-8") as handle:
    config = json.load(handle)

  validate_config(config)
  return config


def save_config(config: dict[str, Any]) -> dict[str, Any]:
  next_config = deepcopy(config)
  validate_config(next_config)
  metadata = next_config.setdefault("metadata", {})
  metadata["updated_at"] = datetime.now(timezone.utc).isoformat()

  with CONFIG_PATH.open("w", encoding="utf-8") as handle:
    json.dump(next_config, handle, indent=2)
    handle.write("\n")

  return next_config
