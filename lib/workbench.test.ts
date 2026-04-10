import { describe, expect, it } from "vitest";

import {
  buildHistoryExportRows,
  buildPredictionExportRows,
  getPillClass,
  predictionToDefaultDecision,
} from "./workbench";

describe("workbench helpers", () => {
  it("maps predictions to the right review default", () => {
    expect(predictionToDefaultDecision("Likely Reject")).toBe("Reject");
    expect(predictionToDefaultDecision("Proceed with Conditions")).toBe(
      "Approve with conditions",
    );
    expect(predictionToDefaultDecision("Likely Approve")).toBe("Approve");
  });

  it("formats CSV export rows for prediction and history records", () => {
    const predictionRows = buildPredictionExportRows([
      {
        request_id: "REQ-1",
        machine_id: "M-1",
        machine_type: "CNC",
        predicted_disposition: "Likely Approve",
        overall_risk_score: 22,
        approval_likelihood_pct: 81,
        ml_failure_probability: 0.12,
        derived_deviation_type: "No deviation / within SOP",
        required_approvers: ["Production Supervisor", "QA Reviewer"],
        trigger_reasons: ["All metrics are stable."],
        recommended_controls: ["Continue standard monitoring."],
      },
    ] as never);

    const historyRows = buildHistoryExportRows([
      {
        history_id: "H-1",
        created_at: "2026-04-10T08:00:00Z",
        request_id: "REQ-1",
        source_name: "operator.csv",
        predicted_disposition: "Likely Approve",
        overall_risk_score: 22,
        approval_likelihood_pct: 81,
        qa_decision_payload: {
          reviewer_role: "QA Reviewer",
          final_decision: "Approve",
          decision_reason: "Within SOP.",
          conditions_or_controls: "",
        },
      },
    ] as never);

    expect(predictionRows[0].required_approvers).toContain("QA Reviewer");
    expect(historyRows[0].final_decision).toBe("Approve");
    expect(getPillClass("Reject")).toBe("pill reject");
  });
});
