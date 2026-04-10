"use client";

import { startTransition, useDeferredValue, useEffect, useState } from "react";

import {
  APPROVER_ROUTE_MATRIX,
  DEFAULT_OPERATOR_CONTEXT,
  FINAL_DECISION_OPTIONS,
  PREDICTION_ORDER,
  RULEBOOK_ROWS,
  type EvaluationRun,
  type FinalDecision,
  type OperatorContext,
} from "@/lib/approval-engine";
import { unparseCsv } from "@/lib/csv";

type TabKey = "workbench" | "review" | "plan" | "docs";
type FilterValue = "all" | "Likely Approve" | "Proceed with Conditions" | "Likely Reject";

interface EvaluateApiResponse extends EvaluationRun {
  evaluatedAt: string;
}

interface ReviewLogEntry {
  requestId: string;
  reviewerRole: "QA Reviewer" | "QR Reviewer";
  finalDecision: FinalDecision;
  decisionReason: string;
  conditionsOrControls: string;
  predictedDisposition: string;
  overallRiskScore: number;
}

function getPillClass(value: string) {
  if (value === "Likely Reject" || value === "Reject") return "pill reject";
  if (value === "Proceed with Conditions" || value === "Approve with conditions") {
    return "pill review";
  }
  return "pill approve";
}

function downloadCsv(filename: string, csvText: string) {
  const blob = new Blob([csvText], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function ManufacturingQaWorkbench() {
  const [activeTab, setActiveTab] = useState<TabKey>("workbench");
  const [file, setFile] = useState<File | null>(null);
  const [context, setContext] = useState<OperatorContext>(DEFAULT_OPERATOR_CONTEXT);
  const [reviewerRole, setReviewerRole] = useState<"QA Reviewer" | "QR Reviewer">(
    "QA Reviewer",
  );
  const [filter, setFilter] = useState<FilterValue>("all");
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [evaluation, setEvaluation] = useState<EvaluateApiResponse | null>(null);
  const [selectedRequestId, setSelectedRequestId] = useState("");
  const [finalDecision, setFinalDecision] = useState<FinalDecision>("Approve");
  const [decisionReason, setDecisionReason] = useState("");
  const [conditionsOrControls, setConditionsOrControls] = useState("");
  const [reviewLog, setReviewLog] = useState<ReviewLogEntry[]>([]);
  const [statusMessage, setStatusMessage] = useState(
    "Upload the operator CSV and run the SOP screening.",
  );

  const deferredEvaluation = useDeferredValue(evaluation);
  const rows = deferredEvaluation?.rows ?? [];
  const filteredRows = rows.filter((row) =>
    filter === "all" ? true : row.predictedDisposition === filter,
  );
  const rankedRows = [...filteredRows].sort(
    (left, right) => right.overallRiskScore - left.overallRiskScore,
  );
  const selectedRow =
    rows.find((row) => row.requestId === selectedRequestId) ?? rankedRows[0] ?? null;

  useEffect(() => {
    if (!selectedRow) return;
    setSelectedRequestId(selectedRow.requestId);
    setFinalDecision(
      selectedRow.predictedDisposition === "Likely Reject"
        ? "Reject"
        : selectedRow.predictedDisposition === "Proceed with Conditions"
          ? "Approve with conditions"
          : "Approve",
    );
    setDecisionReason(selectedRow.triggerReasons.join("\n"));
    setConditionsOrControls(selectedRow.recommendedControls.join("\n"));
  }, [selectedRow]);

  async function handleEvaluate() {
    if (!file) {
      setStatusMessage("Choose a CSV file before running the screening.");
      return;
    }

    setIsEvaluating(true);
    setStatusMessage("Running deterministic SOP screening...");

    try {
      const csvText = await file.text();
      const response = await fetch("/api/evaluate", {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          csvText,
          context,
          includeRows: true,
        }),
      });

      const data = (await response.json()) as
        | EvaluateApiResponse
        | { error: string };

      if (!response.ok || "error" in data) {
        throw new Error("error" in data ? data.error : "Failed to evaluate CSV.");
      }

      startTransition(() => {
        setEvaluation(data);
        setSelectedRequestId(data.rows[0]?.requestId ?? "");
        setActiveTab("workbench");
      });

      setStatusMessage(
        `Screened ${data.summary.totalRequests} requests at ${new Date(data.evaluatedAt).toLocaleTimeString()}.`,
      );
    } catch (error) {
      setStatusMessage(
        error instanceof Error ? error.message : "Failed to evaluate the CSV.",
      );
    } finally {
      setIsEvaluating(false);
    }
  }

  function handleCaptureDecision() {
    if (!selectedRow) {
      setStatusMessage("Inspect a request before recording a QA or QR decision.");
      return;
    }

    setReviewLog((current) => [
      {
        requestId: selectedRow.requestId,
        reviewerRole,
        finalDecision,
        decisionReason: decisionReason.trim(),
        conditionsOrControls: conditionsOrControls.trim(),
        predictedDisposition: selectedRow.predictedDisposition,
        overallRiskScore: selectedRow.overallRiskScore,
      },
      ...current,
    ]);

    setStatusMessage(
      `Recorded ${reviewerRole} decision for ${selectedRow.requestId}.`,
    );
    setActiveTab("review");
  }

  return (
    <main className="shell">
      <section className="hero">
        <span className="hero-topline">Rule-based approval agent | No LLM</span>
        <div className="hero-layout">
          <div className="stack">
            <h1>Manufacturing QA Approval Workbench</h1>
            <p>
              A standalone Next.js workbench for operator telemetry intake, SOP
              screening, QA prediction, and QR-controlled final release decisions.
              The decision path is deterministic and based only on proxy SOP and
              safety rules.
            </p>
          </div>
          <aside className="hero-card">
            <h2>What this repo shows</h2>
            <ol>
              <li>Operator uploads a CSV request from the shop floor.</li>
              <li>The screening agent checks process and maintenance thresholds.</li>
              <li>QA sees predicted approve, condition, or reject status.</li>
              <li>QR can approve, reject, or send back with an audit trail.</li>
            </ol>
          </aside>
        </div>
      </section>

      <section className="layout-grid">
        <div className="panel panel-strong">
          <header className="panel-header">
            <h2 className="panel-title">Operator Intake</h2>
            <p className="panel-copy">
              Treat each CSV row as an operator continuation or deviation request.
              The additional fields below simulate the batch context required by QA.
            </p>
          </header>
          <div className="panel-body stack">
            <div className="field">
              <label htmlFor="csv-file">Operator CSV</label>
              <input
                id="csv-file"
                className="input"
                type="file"
                accept=".csv,text/csv"
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              />
              <p className="micro-copy">
                Expected fields include machine telemetry such as vibration,
                temperature, pressure, maintenance age, and RUL.
              </p>
            </div>

            <div className="field-grid">
              <div className="field">
                <label htmlFor="plant">Plant</label>
                <input
                  id="plant"
                  className="input"
                  value={context.plant}
                  onChange={(event) =>
                    setContext((current) => ({
                      ...current,
                      plant: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="line">Line</label>
                <input
                  id="line"
                  className="input"
                  value={context.line}
                  onChange={(event) =>
                    setContext((current) => ({
                      ...current,
                      line: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="batch-id">Batch ID</label>
                <input
                  id="batch-id"
                  className="input"
                  value={context.batchId}
                  onChange={(event) =>
                    setContext((current) => ({
                      ...current,
                      batchId: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="product-family">Product Family</label>
                <input
                  id="product-family"
                  className="input"
                  value={context.productFamily}
                  onChange={(event) =>
                    setContext((current) => ({
                      ...current,
                      productFamily: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="duration">Requested Duration (hours)</label>
                <input
                  id="duration"
                  className="input"
                  type="number"
                  min={1}
                  max={24}
                  value={context.requestedDurationHours}
                  onChange={(event) =>
                    setContext((current) => ({
                      ...current,
                      requestedDurationHours:
                        Number(event.target.value) ||
                        DEFAULT_OPERATOR_CONTEXT.requestedDurationHours,
                    }))
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="requested-action">Requested Action</label>
                <select
                  id="requested-action"
                  className="select"
                  value={context.requestedAction}
                  onChange={(event) =>
                    setContext((current) => ({
                      ...current,
                      requestedAction: event.target.value as OperatorContext["requestedAction"],
                    }))
                  }
                >
                  <option value="continue_batch">Continue batch</option>
                  <option value="temporary_override">Temporary override</option>
                  <option value="maintenance_deferral">Maintenance deferral</option>
                  <option value="hold_release">Hold release</option>
                </select>
              </div>
            </div>

            <div className="field">
              <label htmlFor="operator-justification">Operator Justification</label>
              <textarea
                id="operator-justification"
                className="textarea"
                value={context.operatorJustification}
                onChange={(event) =>
                  setContext((current) => ({
                    ...current,
                    operatorJustification: event.target.value,
                  }))
                }
              />
            </div>

            <div className="evidence-toggle">
              <div className="toggle-copy">
                <strong>Supporting evidence attached</strong>
                <p className="micro-copy">
                  Missing evidence forces review before approval.
                </p>
              </div>
              <button
                className={`button ${context.evidenceAttached ? "" : "ghost"}`}
                type="button"
                onClick={() =>
                  setContext((current) => ({
                    ...current,
                    evidenceAttached: !current.evidenceAttached,
                  }))
                }
              >
                {context.evidenceAttached ? "Attached" : "Missing"}
              </button>
            </div>

            <div className="button-row">
              <button className="button" onClick={handleEvaluate} disabled={!file || isEvaluating}>
                {isEvaluating ? "Running screening..." : "Run SOP Screening"}
              </button>
              <button
                className="button secondary"
                type="button"
                onClick={() => setActiveTab("docs")}
              >
                View SOP bands
              </button>
            </div>

            <div className="status">
              <strong>Status</strong>
              <span>{statusMessage}</span>
            </div>
          </div>
        </div>

        <div className="right-stack">
          {evaluation ? (
            <>
              <div className="stat-grid">
                <div className="stat-card">
                  <div className="stat-label">Likely approve</div>
                  <div className="stat-value">
                    {evaluation.summary.counts["Likely Approve"]}
                  </div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">Proceed with conditions</div>
                  <div className="stat-value">
                    {evaluation.summary.counts["Proceed with Conditions"]}
                  </div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">Likely reject</div>
                  <div className="stat-value">
                    {evaluation.summary.counts["Likely Reject"]}
                  </div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">Average risk score</div>
                  <div className="stat-value">{evaluation.summary.averageRiskScore}</div>
                </div>
              </div>

              <div className="summary-grid">
                <div className="panel">
                  <header className="panel-header">
                    <h2 className="panel-title">Screening Summary</h2>
                    <p className="panel-copy">
                      Counts below come from the deterministic rule engine. The bars
                      show the distribution of likely outcomes across the uploaded
                      operator requests.
                    </p>
                  </header>
                  <div className="panel-body bar-stack">
                    {PREDICTION_ORDER.map((prediction) => {
                      const count = evaluation.summary.counts[prediction];
                      const percentage = evaluation.summary.totalRequests
                        ? (count / evaluation.summary.totalRequests) * 100
                        : 0;

                      return (
                        <div className="bar-row" key={prediction}>
                          <div className="bar-head">
                            <span>{prediction}</span>
                            <span>{count} requests</span>
                          </div>
                          <div className="progress">
                            <span style={{ width: `${percentage}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="panel">
                  <header className="panel-header">
                    <h2 className="panel-title">Historical Proxy Validation</h2>
                    <p className="panel-copy">
                      `failure_within_24h` is validation only. It is never used as a
                      prediction feature.
                    </p>
                  </header>
                  <div className="panel-body mini-grid">
                    <div className="mini-row">
                      <span>Historical proxy labels present</span>
                      <span>
                        {evaluation.summary.historicalProxy.available ? "Yes" : "No"}
                      </span>
                    </div>
                    <div className="mini-row">
                      <span>Failure rows</span>
                      <span>{evaluation.summary.historicalProxy.failureRows}</span>
                    </div>
                    <div className="mini-row">
                      <span>Reject capture</span>
                      <span>
                        {evaluation.summary.historicalProxy.rejectCaptureRate ?? "-"}%
                      </span>
                    </div>
                    <div className="mini-row">
                      <span>Attention capture</span>
                      <span>
                        {evaluation.summary.historicalProxy.attentionCaptureRate ?? "-"}%
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="panel">
                <div className="panel-body">
                  <div className="tabs">
                    {[
                      { key: "workbench", label: "Workbench" },
                      { key: "review", label: "QA / QR Review" },
                      { key: "plan", label: "Implementation Plan" },
                      { key: "docs", label: "SOP & Policy" },
                    ].map((tab) => (
                      <button
                        key={tab.key}
                        className={`tab-button ${activeTab === tab.key ? "active" : ""}`}
                        onClick={() => setActiveTab(tab.key as TabKey)}
                        type="button"
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {activeTab === "workbench" ? (
                    <div className="stack">
                      <div className="table-controls">
                        <div>
                          <h2 className="panel-title">Request Queue</h2>
                          <p className="panel-copy">
                            Sorted by highest risk first. The queue shows the first 100
                            rows for quick review.
                          </p>
                        </div>
                        <div className="field" style={{ minWidth: 220 }}>
                          <label htmlFor="prediction-filter">Filter queue</label>
                          <select
                            id="prediction-filter"
                            className="select"
                            value={filter}
                            onChange={(event) =>
                              setFilter(event.target.value as FilterValue)
                            }
                          >
                            <option value="all">All predictions</option>
                            {PREDICTION_ORDER.map((prediction) => (
                              <option key={prediction} value={prediction}>
                                {prediction}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="table-wrap">
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>Request</th>
                              <th>Machine</th>
                              <th>Mode</th>
                              <th>Prediction</th>
                              <th>Risk</th>
                              <th>Deviation</th>
                              <th />
                            </tr>
                          </thead>
                          <tbody>
                            {rankedRows.slice(0, 100).map((row) => (
                              <tr key={row.requestId}>
                                <td>{row.requestId}</td>
                                <td>
                                  {row.machineType}
                                  <span className="machine-meta">
                                    Machine {row.machineId || "-"}
                                  </span>
                                </td>
                                <td>{row.operatingMode || "-"}</td>
                                <td>
                                  <span className={getPillClass(row.predictedDisposition)}>
                                    {row.predictedDisposition}
                                  </span>
                                </td>
                                <td>{row.overallRiskScore}</td>
                                <td>{row.derivedDeviationType}</td>
                                <td>
                                  <button
                                    className="button ghost"
                                    type="button"
                                    onClick={() => setSelectedRequestId(row.requestId)}
                                  >
                                    Inspect
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {selectedRow ? (
                        <div className="stack">
                          <div className="detail-grid">
                            <div className="detail-card">
                              <span>Prediction</span>
                              <strong>{selectedRow.predictedDisposition}</strong>
                            </div>
                            <div className="detail-card">
                              <span>Approval likelihood</span>
                              <strong>{selectedRow.approvalLikelihoodPct}%</strong>
                            </div>
                            <div className="detail-card">
                              <span>Quality risk</span>
                              <strong>{selectedRow.qualityRiskScore}</strong>
                            </div>
                            <div className="detail-card">
                              <span>Safety risk</span>
                              <strong>{selectedRow.safetyRiskScore}</strong>
                            </div>
                            <div className="detail-card">
                              <span>Delivery risk</span>
                              <strong>{selectedRow.deliveryRiskScore}</strong>
                            </div>
                          </div>

                          <div className="split-grid">
                            <div className="stack">
                              <div>
                                <h3 className="section-heading">Derived deviation type</h3>
                                <div className="reason-item">{selectedRow.derivedDeviationType}</div>
                              </div>
                              <div>
                                <h3 className="section-heading">Required approvers</h3>
                                <div className="chip-row">
                                  {selectedRow.requiredApprovers.map((approver) => (
                                    <span className="info-chip" key={approver}>
                                      {approver}
                                    </span>
                                  ))}
                                </div>
                              </div>
                              <div>
                                <h3 className="section-heading">QA recommendation</h3>
                                <div className="reason-item">{selectedRow.qaRecommendation}</div>
                              </div>
                            </div>
                            <div className="stack">
                              <div>
                                <h3 className="section-heading">Rule trace</h3>
                                <div className="reason-list">
                                  {selectedRow.triggerReasons.map((reason) => (
                                    <div className="reason-item" key={reason}>
                                      {reason}
                                    </div>
                                  ))}
                                </div>
                              </div>
                              <div>
                                <h3 className="section-heading">Required controls</h3>
                                <div className="control-list">
                                  {selectedRow.recommendedControls.map((control) => (
                                    <div className="control-item" key={control}>
                                      {control}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="empty-state">
                          No request is selected yet. Upload a CSV and run screening to
                          populate the review queue.
                        </div>
                      )}
                    </div>
                  ) : null}

                  {activeTab === "review" ? (
                    <div className="review-grid">
                      <div className="stack">
                        <div>
                          <h2 className="panel-title">Final QA / QR Decision</h2>
                          <p className="panel-copy">
                            Human reviewers can approve, conditionally approve, reject,
                            or send back the request regardless of the predicted outcome.
                          </p>
                        </div>

                        {selectedRow ? (
                          <>
                            <div className="field-grid">
                              <div className="field">
                                <label htmlFor="reviewer-role">Reviewer role</label>
                                <select
                                  id="reviewer-role"
                                  className="select"
                                  value={reviewerRole}
                                  onChange={(event) =>
                                    setReviewerRole(
                                      event.target.value as "QA Reviewer" | "QR Reviewer",
                                    )
                                  }
                                >
                                  <option value="QA Reviewer">QA Reviewer</option>
                                  <option value="QR Reviewer">QR Reviewer</option>
                                </select>
                              </div>
                              <div className="field">
                                <label htmlFor="final-decision">Final decision</label>
                                <select
                                  id="final-decision"
                                  className="select"
                                  value={finalDecision}
                                  onChange={(event) =>
                                    setFinalDecision(event.target.value as FinalDecision)
                                  }
                                >
                                  {FINAL_DECISION_OPTIONS.map((option) => (
                                    <option key={option} value={option}>
                                      {option}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>

                            <div className="status">
                              <span className={getPillClass(selectedRow.predictedDisposition)}>
                                {selectedRow.predictedDisposition}
                              </span>
                              <span>
                                Request {selectedRow.requestId} | Risk{" "}
                                {selectedRow.overallRiskScore}
                              </span>
                            </div>

                            <div className="field">
                              <label htmlFor="decision-reason">Decision reason</label>
                              <textarea
                                id="decision-reason"
                                className="textarea"
                                value={decisionReason}
                                onChange={(event) => setDecisionReason(event.target.value)}
                              />
                            </div>

                            <div className="field">
                              <label htmlFor="conditions">Conditions / controls</label>
                              <textarea
                                id="conditions"
                                className="textarea"
                                value={conditionsOrControls}
                                onChange={(event) =>
                                  setConditionsOrControls(event.target.value)
                                }
                              />
                            </div>

                            <div className="button-row">
                              <button className="button" type="button" onClick={handleCaptureDecision}>
                                Record QA / QR Decision
                              </button>
                              <button
                                className="button secondary"
                                type="button"
                                disabled={reviewLog.length === 0}
                                onClick={() =>
                                  downloadCsv(
                                    "qa-review-log.csv",
                                    unparseCsv(reviewLog),
                                  )
                                }
                              >
                                Download review log
                              </button>
                            </div>
                          </>
                        ) : (
                          <div className="empty-state">
                            Inspect a request from the workbench tab to enable final
                            reviewer actions.
                          </div>
                        )}
                      </div>

                      <div className="stack">
                        <div>
                          <h2 className="panel-title">Session Audit Log</h2>
                          <p className="panel-copy">
                            This captures final reviewer decisions for the current
                            browser session.
                          </p>
                        </div>

                        <div className="button-row">
                          <button
                            className="button secondary"
                            type="button"
                            disabled={rows.length === 0}
                            onClick={() =>
                              downloadCsv(
                                "screening-results.csv",
                                unparseCsv(
                                  rows.map((row) => ({
                                    requestId: row.requestId,
                                    machineId: row.machineId,
                                    machineType: row.machineType,
                                    predictedDisposition: row.predictedDisposition,
                                    overallRiskScore: row.overallRiskScore,
                                    derivedDeviationType: row.derivedDeviationType,
                                    requiredApprovers: row.requiredApprovers.join(" | "),
                                    triggerReasons: row.triggerReasons.join(" | "),
                                    recommendedControls:
                                      row.recommendedControls.join(" | "),
                                  })),
                                ),
                              )
                            }
                          >
                            Download screening results
                          </button>
                        </div>

                        {reviewLog.length === 0 ? (
                          <div className="empty-state">
                            No reviewer actions have been captured yet.
                          </div>
                        ) : (
                          <div className="review-log">
                            {reviewLog.map((entry, index) => (
                              <div className="log-entry" key={`${entry.requestId}-${index}`}>
                                <div className="button-row" style={{ justifyContent: "space-between" }}>
                                  <strong>{entry.requestId}</strong>
                                  <span className={getPillClass(entry.finalDecision)}>
                                    {entry.finalDecision}
                                  </span>
                                </div>
                                <p className="micro-copy">
                                  {entry.reviewerRole} | Predicted {entry.predictedDisposition} | Risk{" "}
                                  {entry.overallRiskScore}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : null}

                  {activeTab === "plan" ? (
                    <div className="plan-grid">
                      {[
                        {
                          title: "1. Intake",
                          body:
                            "Operator uploads a telemetry CSV and adds batch context such as plant, line, duration, and justification.",
                        },
                        {
                          title: "2. Screening agent",
                          body:
                            "A deterministic TypeScript engine evaluates each row against SOP bands for quality, safety, and delivery exposure.",
                        },
                        {
                          title: "3. Human-in-loop review",
                          body:
                            "QA inspects the prediction, rule trace, and controls while QR keeps final authority to proceed or reject.",
                        },
                        {
                          title: "4. Auditability",
                          body:
                            "The workbench exports both screening results and final review decisions as CSV artifacts.",
                        },
                      ].map((step) => (
                        <div className="plan-card" key={step.title}>
                          <h3 className="section-heading">{step.title}</h3>
                          <p className="micro-copy">{step.body}</p>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {activeTab === "docs" ? (
                    <div className="doc-grid">
                      <div className="doc-card">
                        <h3 className="section-heading">Proxy SOP thresholds</h3>
                        <div className="reason-list">
                          {RULEBOOK_ROWS.map((rule) => (
                            <div className="reason-item" key={rule.metric}>
                              <strong>{rule.metric}</strong>
                              <p className="micro-copy">
                                Caution: {rule.cautionBand}
                                <br />
                                Reject / hold: {rule.rejectBand}
                                <br />
                                {rule.operationalMeaning}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                      <div className="doc-card">
                        <h3 className="section-heading">Approval routing</h3>
                        <div className="reason-list">
                          {APPROVER_ROUTE_MATRIX.map((route) => (
                            <div className="reason-item" key={route.deviationType}>
                              <strong>{route.deviationType}</strong>
                              <p className="micro-copy">
                                Route: {route.approvalRoute}
                                <br />
                                Trigger: {route.trigger}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            </>
          ) : (
            <div className="panel">
              <header className="panel-header">
                <h2 className="panel-title">Awaiting Input</h2>
                <p className="panel-copy">
                  Once you upload the operator CSV and run screening, this area will
                  show the approval summary, request queue, reviewer workspace, and
                  SOP documentation.
                </p>
              </header>
              <div className="panel-body">
                <div className="empty-state">
                  Recommended first step: upload
                  <code> predictive_maintenance_v3.csv </code>
                  and keep the default context values to see the end-to-end flow.
                </div>
              </div>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
