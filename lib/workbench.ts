import type {
  FinalDecision,
  HistoryItem,
  OperatorContext,
  PredictionDisposition,
  PredictionRow,
} from "./types";

export const DEFAULT_OPERATOR_CONTEXT: OperatorContext = {
  plant: "Plant-01",
  line: "Line-A",
  batch_id: "BATCH-DEMO",
  product_family: "General",
  requested_duration_hours: 4,
  evidence_attached: true,
  operator_justification:
    "Operator requests a limited batch continuation while QA reviews the current machine condition and containment package.",
  requested_action: "continue_batch",
};

export const PREDICTION_ORDER: PredictionDisposition[] = [
  "Likely Approve",
  "Proceed with Conditions",
  "Likely Reject",
];

export const FINAL_DECISION_OPTIONS: FinalDecision[] = [
  "Approve",
  "Approve with conditions",
  "Reject",
  "Send back for clarification",
];

export function getPillClass(value: string) {
  if (value === "Likely Reject" || value === "Reject") {
    return "pill reject";
  }

  if (
    value === "Proceed with Conditions" ||
    value === "Approve with conditions" ||
    value === "Send back for clarification"
  ) {
    return "pill review";
  }

  return "pill approve";
}

export function buildPredictionExportRows(rows: PredictionRow[]) {
  return rows.map((row) => ({
    request_id: row.request_id,
    machine_id: row.machine_id,
    machine_type: row.machine_type,
    predicted_disposition: row.predicted_disposition,
    overall_risk_score: row.overall_risk_score,
    approval_likelihood_pct: row.approval_likelihood_pct,
    ml_failure_probability: row.ml_failure_probability,
    derived_deviation_type: row.derived_deviation_type,
    required_approvers: row.required_approvers.join(" | "),
    trigger_reasons: row.trigger_reasons.join(" | "),
    recommended_controls: row.recommended_controls.join(" | "),
  }));
}

export function buildHistoryExportRows(rows: HistoryItem[]) {
  return rows.map((row) => ({
    history_id: row.history_id,
    created_at: row.created_at,
    request_id: row.request_id,
    source_name: row.source_name,
    predicted_disposition: row.predicted_disposition,
    overall_risk_score: row.overall_risk_score,
    approval_likelihood_pct: row.approval_likelihood_pct,
    final_decision: row.qa_decision_payload?.final_decision ?? "",
    reviewer_role: row.qa_decision_payload?.reviewer_role ?? "",
    decision_reason: row.qa_decision_payload?.decision_reason ?? "",
    conditions_or_controls: row.qa_decision_payload?.conditions_or_controls ?? "",
  }));
}

export function predictionToDefaultDecision(
  prediction: PredictionDisposition,
): FinalDecision {
  if (prediction === "Likely Reject") {
    return "Reject";
  }
  if (prediction === "Proceed with Conditions") {
    return "Approve with conditions";
  }
  return "Approve";
}
