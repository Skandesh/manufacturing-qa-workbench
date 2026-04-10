export type PredictionDisposition =
  | "Likely Approve"
  | "Proceed with Conditions"
  | "Likely Reject";

export type FinalDecision =
  | "Approve"
  | "Approve with conditions"
  | "Reject"
  | "Send back for clarification";

export type ReviewerRole = "QA Reviewer" | "QR Reviewer";

export type RequestedAction =
  | "continue_batch"
  | "temporary_override"
  | "maintenance_deferral"
  | "hold_release";

export interface OperatorContext {
  plant: string;
  line: string;
  batch_id: string;
  product_family: string;
  requested_duration_hours: number;
  evidence_attached: boolean;
  operator_justification: string;
  requested_action: RequestedAction;
}

export interface QaDecisionPayload {
  reviewer_role: ReviewerRole;
  final_decision: FinalDecision;
  decision_reason: string;
  conditions_or_controls: string;
  reviewed_at?: string;
}

export interface PredictionRow extends OperatorContext {
  history_id: string;
  created_at: string;
  request_id: string;
  timestamp: string;
  machine_id: string;
  machine_type: string;
  vibration_rms: number | null;
  temperature_motor: number | null;
  current_phase_avg: number | null;
  pressure_level: number | null;
  rpm: number | null;
  operating_mode: string;
  hours_since_maintenance: number | null;
  ambient_temp: number | null;
  rul_hours: number | null;
  estimated_repair_cost: number | null;
  historical_failure_proxy: number | null;
  failure_type: string;
  predicted_disposition: PredictionDisposition;
  overall_risk_score: number;
  quality_risk_score: number;
  safety_risk_score: number;
  delivery_risk_score: number;
  sop_risk_score: number;
  ml_failure_probability: number;
  approval_likelihood_pct: number;
  prediction_confidence_pct: number;
  derived_deviation_type: string;
  required_approvers: string[];
  trigger_reasons: string[];
  recommended_controls: string[];
  qa_recommendation: string;
  input_payload: Record<string, unknown>;
}

export interface HistoricalProxySummary {
  available: boolean;
  failure_rows: number;
  reject_capture_rate: number | null;
  attention_capture_rate: number | null;
}

export interface PredictionSummary {
  total_requests: number;
  counts: Record<PredictionDisposition, number>;
  average_risk_score: number;
  highest_risk_score: number;
  average_ml_failure_probability: number;
  historical_proxy: HistoricalProxySummary;
  model_version: string | null;
}

export interface ModelSummary {
  trained: boolean;
  model_version: string | null;
  trained_at: string | null;
  training_source: string | null;
  sample_count: number;
  feature_count: number;
  metrics: Record<string, number | null>;
  class_balance: {
    negative: number;
    positive: number;
  };
  feedback_rows: number;
}

export interface PredictResponse {
  evaluated_at: string;
  rows: PredictionRow[];
  summary: PredictionSummary;
  model_summary: ModelSummary;
  sop_version: string;
}

export interface HistoryItem {
  history_id: string;
  created_at: string;
  request_id: string;
  source_name: string;
  plant: string;
  line: string;
  batch_id: string;
  machine_id: string;
  machine_type: string;
  requested_action: RequestedAction;
  predicted_disposition: PredictionDisposition;
  overall_risk_score: number;
  approval_likelihood_pct: number;
  ml_failure_probability: number;
  model_version: string;
  sop_version: string;
  qa_decision_payload: QaDecisionPayload | null;
}

export interface HistoryDetail extends HistoryItem {
  input_payload: Record<string, unknown>;
  prediction_payload: PredictionRow;
}

export interface SopMetricConfig {
  label: string;
  units: string;
  warning_min?: number;
  warning_max?: number;
  reject_min?: number;
  reject_max?: number;
  risk: {
    quality: number;
    safety: number;
    delivery: number;
  };
  controls: string[];
}

export interface SopContextRule {
  extra_risk: {
    quality: number;
    safety: number;
    delivery: number;
  };
  approvers: string[];
  controls?: string[];
}

export interface SopConfig {
  metadata: {
    version: string;
    title: string;
    owner: string;
    updated_at: string;
  };
  approval_policy: {
    approve_max_risk: number;
    review_min_risk: number;
    reject_min_risk: number;
    review_failure_probability: number;
    reject_failure_probability: number;
    justification_min_length: number;
  };
  weights: {
    quality: number;
    safety: number;
    delivery: number;
    sop_risk: number;
    ml_failure: number;
  };
  metrics: Record<string, SopMetricConfig>;
  context_rules: Record<string, SopContextRule>;
  routing: Record<string, string[]>;
}
