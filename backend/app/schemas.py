from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

PredictionDisposition = Literal[
  "Likely Approve",
  "Proceed with Conditions",
  "Likely Reject",
]
FinalDecision = Literal[
  "Approve",
  "Approve with conditions",
  "Reject",
  "Send back for clarification",
]
ReviewerRole = Literal["QA Reviewer", "QR Reviewer"]


class OperatorContext(BaseModel):
  plant: str = "Plant-01"
  line: str = "Line-A"
  batch_id: str = "BATCH-DEMO"
  product_family: str = "General"
  requested_duration_hours: float = 4
  evidence_attached: bool = True
  operator_justification: str = Field(
    default=(
      "Operator requests continued batch processing under increased monitoring "
      "until QA or QR issues the final disposition."
    )
  )
  requested_action: Literal[
    "continue_batch",
    "temporary_override",
    "maintenance_deferral",
    "hold_release",
  ] = "continue_batch"


class EvaluateRequest(BaseModel):
  csv_text: str = Field(min_length=1)
  source_name: str = "operator-upload.csv"
  context: OperatorContext = Field(default_factory=OperatorContext)
  persist_history: bool = True


class TrainRequest(BaseModel):
  csv_text: str | None = None
  source_name: str | None = None
  target_column: str = "failure_within_24h"


class QaDecisionRequest(BaseModel):
  reviewer_role: ReviewerRole
  final_decision: FinalDecision
  decision_reason: str = ""
  conditions_or_controls: str = ""


class ConfigUpdateRequest(BaseModel):
  config: dict[str, Any]
