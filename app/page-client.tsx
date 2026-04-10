"use client";

import { startTransition, useDeferredValue, useEffect, useState } from "react";

import {
  API_BASE_URL,
  fetchConfig,
  fetchHistory,
  fetchHistoryItem,
  fetchModelSummary,
  predictBatch,
  saveConfig,
  saveDecision,
  trainModel,
} from "@/lib/api";
import { unparseCsv } from "@/lib/csv";
import type {
  FinalDecision,
  HistoryDetail,
  HistoryItem,
  ModelSummary,
  OperatorContext,
  PredictResponse,
  PredictionDisposition,
  PredictionRow,
  QaDecisionPayload,
  ReviewerRole,
  SopConfig,
} from "@/lib/types";
import {
  buildHistoryExportRows,
  buildPredictionExportRows,
  DEFAULT_OPERATOR_CONTEXT,
  FINAL_DECISION_OPTIONS,
  getPillClass,
  PREDICTION_ORDER,
  predictionToDefaultDecision,
} from "@/lib/workbench";

type TabKey = "workbench" | "review" | "history" | "policy";
type FilterValue = "all" | PredictionDisposition;

function downloadCsv(filename: string, csvText: string) {
  const blob = new Blob([csvText], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function formatDate(value: string | undefined) {
  if (!value) return "—";
  return new Date(value).toLocaleString();
}

function formatNumber(value: number | null | undefined, digits = 2) {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return value.toFixed(digits);
}

function formatRatio(value: number | null | undefined) {
  if (value === null || value === undefined) return "—";
  return `${Math.round(value * 100)}%`;
}

export function ManufacturingQaWorkbench() {
  const [activeTab, setActiveTab] = useState<TabKey>("workbench");
  const [operatorFile, setOperatorFile] = useState<File | null>(null);
  const [trainingFile, setTrainingFile] = useState<File | null>(null);
  const [context, setContext] = useState<OperatorContext>(DEFAULT_OPERATOR_CONTEXT);
  const [filter, setFilter] = useState<FilterValue>("all");
  const [evaluation, setEvaluation] = useState<PredictResponse | null>(null);
  const [modelSummary, setModelSummary] = useState<ModelSummary | null>(null);
  const [config, setConfig] = useState<SopConfig | null>(null);
  const [configEditor, setConfigEditor] = useState("");
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);
  const [historyDetail, setHistoryDetail] = useState<HistoryDetail | null>(null);
  const [selectedHistoryId, setSelectedHistoryId] = useState("");
  const [reviewerRole, setReviewerRole] = useState<ReviewerRole>("QA Reviewer");
  const [finalDecision, setFinalDecision] = useState<FinalDecision>("Approve");
  const [decisionReason, setDecisionReason] = useState("");
  const [conditionsOrControls, setConditionsOrControls] = useState("");
  const [statusMessage, setStatusMessage] = useState(
    "Booting the Python ML backend and loading SOP configuration.",
  );
  const [isPredicting, setIsPredicting] = useState(false);
  const [isTraining, setIsTraining] = useState(false);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [isSavingDecision, setIsSavingDecision] = useState(false);
  const [isLoadingHistoryDetail, setIsLoadingHistoryDetail] = useState(false);

  const deferredEvaluation = useDeferredValue(evaluation);
  const rows = deferredEvaluation?.rows ?? [];
  const filteredRows = rows.filter((row) =>
    filter === "all" ? true : row.predicted_disposition === filter,
  );
  const rankedRows = [...filteredRows].sort(
    (left, right) => right.overall_risk_score - left.overall_risk_score,
  );
  const selectedRow =
    rows.find((row) => row.history_id === selectedHistoryId) ?? rankedRows[0] ?? null;
  const activePrediction = selectedRow ?? historyDetail?.prediction_payload ?? null;

  function primeReviewForm(
    prediction: PredictionRow,
    qaDecision: QaDecisionPayload | null = null,
  ) {
    if (qaDecision) {
      setReviewerRole(qaDecision.reviewer_role);
      setFinalDecision(qaDecision.final_decision);
      setDecisionReason(qaDecision.decision_reason);
      setConditionsOrControls(qaDecision.conditions_or_controls);
      return;
    }

    setReviewerRole("QA Reviewer");
    setFinalDecision(predictionToDefaultDecision(prediction.predicted_disposition));
    setDecisionReason(prediction.trigger_reasons.join("\n"));
    setConditionsOrControls(prediction.recommended_controls.join("\n"));
  }

  async function refreshHistory() {
    const response = await fetchHistory(80);
    setHistoryItems(response.items);
  }

  useEffect(() => {
    let cancelled = false;

    async function loadInitialState() {
      try {
        const [configResponse, modelResponse, historyResponse] = await Promise.all([
          fetchConfig(),
          fetchModelSummary(),
          fetchHistory(80),
        ]);

        if (cancelled) return;

        setConfig(configResponse.config);
        setConfigEditor(JSON.stringify(configResponse.config, null, 2));
        setModelSummary(modelResponse.model_summary);
        setHistoryItems(historyResponse.items);
        setStatusMessage(
          `Backend ready at ${API_BASE_URL}. Current model version: ${modelResponse.model_summary.model_version ?? "not trained yet"}.`,
        );
      } catch (error) {
        if (cancelled) return;
        setStatusMessage(
          error instanceof Error
            ? error.message
            : "Failed to load the fullstack approval workbench.",
        );
      }
    }

    loadInitialState();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedRow) return;
    setSelectedHistoryId(selectedRow.history_id);
    primeReviewForm(selectedRow);
  }, [selectedRow]);

  async function handlePredict() {
    if (!operatorFile) {
      setStatusMessage("Choose an operator CSV before running prediction.");
      return;
    }

    setIsPredicting(true);
    setStatusMessage("Scoring operator requests with the Python approval model.");

    try {
      const csvText = await operatorFile.text();
      const data = await predictBatch({
        csv_text: csvText,
        source_name: operatorFile.name,
        context,
        persist_history: true,
      });

      startTransition(() => {
        setEvaluation(data);
        setHistoryDetail(null);
        setSelectedHistoryId(data.rows[0]?.history_id ?? "");
        setActiveTab("workbench");
      });

      setModelSummary(data.model_summary);
      await refreshHistory();
      setStatusMessage(
        `Scored ${data.summary.total_requests} requests. ${data.summary.counts["Likely Reject"]} were flagged as likely reject.`,
      );
    } catch (error) {
      setStatusMessage(
        error instanceof Error
          ? error.message
          : "Prediction failed for the current operator batch.",
      );
    } finally {
      setIsPredicting(false);
    }
  }

  async function handleTrain() {
    setIsTraining(true);
    setStatusMessage("Training the Python model on maintenance history.");

    try {
      const csvText = trainingFile ? await trainingFile.text() : undefined;
      const response = await trainModel({
        csv_text: csvText,
        source_name: trainingFile?.name ?? "predictive_maintenance_v3.csv",
      });
      setModelSummary(response.model_summary);
      setActiveTab("policy");
      setStatusMessage(
        `Model retrained on ${response.model_summary.sample_count} labeled rows from ${response.model_summary.training_source}.`,
      );
    } catch (error) {
      setStatusMessage(
        error instanceof Error
          ? error.message
          : "Training failed for the selected historical dataset.",
      );
    } finally {
      setIsTraining(false);
    }
  }

  async function handleOpenHistory(historyId: string) {
    setIsLoadingHistoryDetail(true);
    setSelectedHistoryId(historyId);
    setStatusMessage(`Loading history item ${historyId}.`);

    try {
      const response = await fetchHistoryItem(historyId);
      setHistoryDetail(response.item);
      primeReviewForm(response.item.prediction_payload, response.item.qa_decision_payload);
      setActiveTab("history");
      setStatusMessage(`Loaded history item ${response.item.request_id}.`);
    } catch (error) {
      setStatusMessage(
        error instanceof Error ? error.message : "Failed to load history detail.",
      );
    } finally {
      setIsLoadingHistoryDetail(false);
    }
  }

  async function handleSaveDecision() {
    if (!activePrediction) {
      setStatusMessage("Select a scored request before saving a QA decision.");
      return;
    }

    setIsSavingDecision(true);
    setStatusMessage(`Saving ${reviewerRole} decision for ${activePrediction.request_id}.`);

    try {
      const response = await saveDecision({
        history_id: activePrediction.history_id,
        reviewer_role: reviewerRole,
        final_decision: finalDecision,
        decision_reason: decisionReason.trim(),
        conditions_or_controls: conditionsOrControls.trim(),
      });

      setHistoryDetail(response.item);
      await refreshHistory();
      setActiveTab("review");
      setStatusMessage(
        `Stored ${finalDecision} for ${response.item.request_id} from ${reviewerRole}.`,
      );
    } catch (error) {
      setStatusMessage(
        error instanceof Error ? error.message : "Failed to store the QA decision.",
      );
    } finally {
      setIsSavingDecision(false);
    }
  }

  async function handleSaveConfig() {
    setIsSavingConfig(true);
    setStatusMessage("Saving SOP JSON to the Python backend.");

    try {
      const nextConfig = JSON.parse(configEditor) as SopConfig;
      const response = await saveConfig(nextConfig);
      setConfig(response.config);
      setConfigEditor(JSON.stringify(response.config, null, 2));
      setStatusMessage(`Saved SOP config version ${response.config.metadata.version}.`);
    } catch (error) {
      setStatusMessage(
        error instanceof Error
          ? error.message
          : "Failed to save the SOP configuration JSON.",
      );
    } finally {
      setIsSavingConfig(false);
    }
  }

  return (
    <main className="shell">
      <section className="hero">
        <span className="hero-topline">React frontend | Python ML backend</span>
        <div className="hero-layout">
          <div className="stack">
            <h1>Manufacturing QA Approval Workbench</h1>
            <p>
              A fullstack review flow for operator telemetry intake, ML-backed
              approval prediction, SOP JSON policy control, and QA or QR final
              disposition logging. The browser handles the review experience while
              FastAPI, scikit-learn, and SQLite handle training, scoring, and audit
              history.
            </p>
          </div>
          <aside className="hero-card">
            <h2>What runs in this branch</h2>
            <ol>
              <li>Operators upload telemetry CSV for a production request.</li>
              <li>Python trains on historical maintenance failures.</li>
              <li>The SOP JSON adds rule thresholds and route controls.</li>
              <li>QA and QR decisions are persisted with full request history.</li>
            </ol>
          </aside>
        </div>
      </section>

      <section className="layout-grid">
        <div className="panel panel-strong">
          <header className="panel-header">
            <h2 className="panel-title">Control Tower</h2>
            <p className="panel-copy">
              Upload operator input, refresh the machine-learning model, and define
              the batch context that will be stored with each prediction.
            </p>
          </header>

          <div className="panel-body stack">
            <div className="subpanel stack">
              <div className="field">
                <label htmlFor="operator-file">Operator Request CSV</label>
                <input
                  id="operator-file"
                  className="input"
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(event) => setOperatorFile(event.target.files?.[0] ?? null)}
                />
                <p className="micro-copy">
                  Use the operator batch file for live scoring and approval review.
                </p>
              </div>

              <div className="field">
                <label htmlFor="training-file">Historical Training CSV</label>
                <input
                  id="training-file"
                  className="input"
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(event) => setTrainingFile(event.target.files?.[0] ?? null)}
                />
                <p className="micro-copy">
                  Optional. If omitted, the backend retrains using the bundled
                  `predictive_maintenance_v3.csv` dataset.
                </p>
              </div>
            </div>

            <div className="field-grid">
              <div className="field">
                <label htmlFor="plant">Plant</label>
                <input
                  id="plant"
                  className="input"
                  value={context.plant}
                  onChange={(event) =>
                    setContext((current) => ({ ...current, plant: event.target.value }))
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
                    setContext((current) => ({ ...current, line: event.target.value }))
                  }
                />
              </div>

              <div className="field">
                <label htmlFor="batch-id">Batch ID</label>
                <input
                  id="batch-id"
                  className="input"
                  value={context.batch_id}
                  onChange={(event) =>
                    setContext((current) => ({
                      ...current,
                      batch_id: event.target.value,
                    }))
                  }
                />
              </div>

              <div className="field">
                <label htmlFor="product-family">Product Family</label>
                <input
                  id="product-family"
                  className="input"
                  value={context.product_family}
                  onChange={(event) =>
                    setContext((current) => ({
                      ...current,
                      product_family: event.target.value,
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
                  min={0}
                  step={0.5}
                  value={context.requested_duration_hours}
                  onChange={(event) =>
                    setContext((current) => ({
                      ...current,
                      requested_duration_hours: Number(event.target.value) || 0,
                    }))
                  }
                />
              </div>

              <div className="field">
                <label htmlFor="requested-action">Requested Action</label>
                <select
                  id="requested-action"
                  className="select"
                  value={context.requested_action}
                  onChange={(event) =>
                    setContext((current) => ({
                      ...current,
                      requested_action: event.target.value as OperatorContext["requested_action"],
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

            <div className="evidence-toggle">
              <div className="toggle-copy">
                <strong>Evidence Package Attached</strong>
                <span className="micro-copy">
                  Toggle whether the operator submitted screenshots, batch notes, or
                  containment evidence.
                </span>
              </div>
              <input
                type="checkbox"
                checked={context.evidence_attached}
                onChange={(event) =>
                  setContext((current) => ({
                    ...current,
                    evidence_attached: event.target.checked,
                  }))
                }
              />
            </div>

            <div className="field">
              <label htmlFor="justification">Operator Justification</label>
              <textarea
                id="justification"
                className="textarea"
                value={context.operator_justification}
                onChange={(event) =>
                  setContext((current) => ({
                    ...current,
                    operator_justification: event.target.value,
                  }))
                }
              />
            </div>

            <div className="button-row">
              <button className="button" disabled={isPredicting} onClick={handlePredict}>
                {isPredicting ? "Scoring..." : "Run Prediction"}
              </button>
              <button className="button secondary" disabled={isTraining} onClick={handleTrain}>
                {isTraining ? "Training..." : "Retrain Model"}
              </button>
              <button
                className="button ghost"
                disabled={rows.length === 0}
                onClick={() =>
                  downloadCsv(
                    "prediction-results.csv",
                    unparseCsv(buildPredictionExportRows(rows)),
                  )
                }
              >
                Export Predictions
              </button>
            </div>

            <div className="status">
              <strong>Status</strong>
              <span>{statusMessage}</span>
            </div>

            <p className="micro-copy">
              Frontend calls: <code>{API_BASE_URL}</code>
            </p>
          </div>
        </div>

        <div className="right-stack">
          <div className="stat-grid">
            <article className="stat-card">
              <span className="stat-label">Latest Batch</span>
              <div className="stat-value">
                {evaluation?.summary.total_requests ?? historyItems.length ?? 0}
              </div>
            </article>
            <article className="stat-card">
              <span className="stat-label">Average Risk</span>
              <div className="stat-value">
                {evaluation ? Math.round(evaluation.summary.average_risk_score) : "—"}
              </div>
            </article>
            <article className="stat-card">
              <span className="stat-label">Training Rows</span>
              <div className="stat-value">{modelSummary?.sample_count ?? 0}</div>
            </article>
            <article className="stat-card">
              <span className="stat-label">QA Feedback</span>
              <div className="stat-value">{modelSummary?.feedback_rows ?? 0}</div>
            </article>
          </div>

          <div className="panel">
            <header className="panel-header">
              <div className="tabs">
                {[
                  ["workbench", "Workbench"],
                  ["review", "Review"],
                  ["history", "History"],
                  ["policy", "Policy"],
                ].map(([value, label]) => (
                  <button
                    key={value}
                    className={`tab-button ${activeTab === value ? "active" : ""}`}
                    onClick={() => setActiveTab(value as TabKey)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <h2 className="panel-title">Approval Operations</h2>
            </header>

            <div className="panel-body">
              {activeTab === "workbench" ? (
                <div className="stack">
                  {evaluation ? (
                    <>
                      <div className="summary-grid">
                        <div className="subpanel bar-stack">
                          {PREDICTION_ORDER.map((disposition) => {
                            const count = evaluation.summary.counts[disposition] ?? 0;
                            const ratio =
                              evaluation.summary.total_requests > 0
                                ? (count / evaluation.summary.total_requests) * 100
                                : 0;

                            return (
                              <div key={disposition} className="bar-row">
                                <div className="bar-head">
                                  <span>{disposition}</span>
                                  <strong>{count}</strong>
                                </div>
                                <div className="progress">
                                  <span style={{ width: `${ratio}%` }} />
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        <div className="subpanel mini-grid">
                          <div className="mini-row">
                            <span>Model version</span>
                            <strong>{evaluation.model_summary.model_version ?? "—"}</strong>
                          </div>
                          <div className="mini-row">
                            <span>Average failure probability</span>
                            <strong>{formatRatio(evaluation.summary.average_ml_failure_probability)}</strong>
                          </div>
                          <div className="mini-row">
                            <span>Proxy attention capture</span>
                            <strong>
                              {formatRatio(evaluation.summary.historical_proxy.attention_capture_rate)}
                            </strong>
                          </div>
                          <div className="mini-row">
                            <span>SOP version</span>
                            <strong>{evaluation.sop_version}</strong>
                          </div>
                        </div>
                      </div>

                      <div className="table-controls">
                        <div className="field">
                          <label htmlFor="prediction-filter">Prediction Filter</label>
                          <select
                            id="prediction-filter"
                            className="select"
                            value={filter}
                            onChange={(event) =>
                              setFilter(event.target.value as FilterValue)
                            }
                          >
                            <option value="all">All requests</option>
                            {PREDICTION_ORDER.map((value) => (
                              <option key={value} value={value}>
                                {value}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="button-row">
                          <button className="button secondary" onClick={() => setActiveTab("review")}>
                            Open Review Form
                          </button>
                          <button
                            className="button ghost"
                            onClick={() =>
                              downloadCsv(
                                "history-export.csv",
                                unparseCsv(buildHistoryExportRows(historyItems)),
                              )
                            }
                          >
                            Export History
                          </button>
                        </div>
                      </div>

                      <div className="table-wrap">
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>Request</th>
                              <th>Prediction</th>
                              <th>ML Failure</th>
                              <th>Risk</th>
                              <th>Approvers</th>
                              <th />
                            </tr>
                          </thead>
                          <tbody>
                            {rankedRows.map((row) => (
                              <tr key={row.history_id}>
                                <td>
                                  <strong>{row.request_id}</strong>
                                  <span className="machine-meta">
                                    {row.machine_id} • {row.machine_type} • {row.operating_mode}
                                  </span>
                                </td>
                                <td>
                                  <span className={getPillClass(row.predicted_disposition)}>
                                    {row.predicted_disposition}
                                  </span>
                                </td>
                                <td>{formatRatio(row.ml_failure_probability)}</td>
                                <td>{row.overall_risk_score}</td>
                                <td>{row.required_approvers.join(", ")}</td>
                                <td>
                                  <button
                                    className="button ghost"
                                    onClick={() => {
                                      setSelectedHistoryId(row.history_id);
                                      setHistoryDetail(null);
                                    }}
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
                            <article className="detail-card">
                              <span>Deviation type</span>
                              <strong>{selectedRow.derived_deviation_type}</strong>
                            </article>
                            <article className="detail-card">
                              <span>Approval likelihood</span>
                              <strong>{selectedRow.approval_likelihood_pct}%</strong>
                            </article>
                            <article className="detail-card">
                              <span>RUL</span>
                              <strong>{formatNumber(selectedRow.rul_hours)} h</strong>
                            </article>
                            <article className="detail-card">
                              <span>Hours since maintenance</span>
                              <strong>
                                {formatNumber(selectedRow.hours_since_maintenance)} h
                              </strong>
                            </article>
                            <article className="detail-card">
                              <span>Confidence</span>
                              <strong>{selectedRow.prediction_confidence_pct}%</strong>
                            </article>
                          </div>

                          <div className="split-grid">
                            <div className="stack">
                              <h3 className="section-heading">Trigger Reasons</h3>
                              <div className="reason-list">
                                {selectedRow.trigger_reasons.map((reason) => (
                                  <div key={reason} className="reason-item">
                                    {reason}
                                  </div>
                                ))}
                              </div>
                            </div>

                            <div className="stack">
                              <h3 className="section-heading">Recommended Controls</h3>
                              <div className="control-list">
                                {selectedRow.recommended_controls.map((control) => (
                                  <div key={control} className="control-item">
                                    {control}
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <div className="empty-state">
                      Run prediction on an operator CSV to populate the live workbench.
                    </div>
                  )}
                </div>
              ) : null}

              {activeTab === "review" ? (
                <div className="review-grid">
                  <div className="stack">
                    <h3 className="section-heading">Current Request</h3>
                    {activePrediction ? (
                      <>
                        <div className="subpanel stack-sm">
                          <span className={getPillClass(activePrediction.predicted_disposition)}>
                            {activePrediction.predicted_disposition}
                          </span>
                          <strong>{activePrediction.request_id}</strong>
                          <span className="micro-copy">
                            {activePrediction.machine_id} • {activePrediction.machine_type} •{" "}
                            {formatDate(activePrediction.timestamp)}
                          </span>
                          <p className="panel-copy">{activePrediction.qa_recommendation}</p>
                        </div>

                        <div className="chip-row">
                          {activePrediction.required_approvers.map((approver) => (
                            <span key={approver} className="info-chip">
                              {approver}
                            </span>
                          ))}
                        </div>

                        <pre className="code-block">
                          {JSON.stringify(activePrediction.input_payload, null, 2)}
                        </pre>
                      </>
                    ) : (
                      <div className="empty-state">
                        Select a prediction or open a history item to review it.
                      </div>
                    )}
                  </div>

                  <div className="stack">
                    <div className="field">
                      <label htmlFor="reviewer-role">Reviewer Role</label>
                      <select
                        id="reviewer-role"
                        className="select"
                        value={reviewerRole}
                        onChange={(event) =>
                          setReviewerRole(event.target.value as ReviewerRole)
                        }
                      >
                        <option value="QA Reviewer">QA Reviewer</option>
                        <option value="QR Reviewer">QR Reviewer</option>
                      </select>
                    </div>

                    <div className="field">
                      <label htmlFor="final-decision">Final Decision</label>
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

                    <div className="field">
                      <label htmlFor="decision-reason">Decision Reason</label>
                      <textarea
                        id="decision-reason"
                        className="textarea"
                        value={decisionReason}
                        onChange={(event) => setDecisionReason(event.target.value)}
                      />
                    </div>

                    <div className="field">
                      <label htmlFor="conditions">Conditions or Controls</label>
                      <textarea
                        id="conditions"
                        className="textarea"
                        value={conditionsOrControls}
                        onChange={(event) => setConditionsOrControls(event.target.value)}
                      />
                    </div>

                    <div className="button-row">
                      <button
                        className="button"
                        disabled={isSavingDecision || !activePrediction}
                        onClick={handleSaveDecision}
                      >
                        {isSavingDecision ? "Saving..." : "Store QA Decision"}
                      </button>
                      <button
                        className="button ghost"
                        disabled={!activePrediction}
                        onClick={() => activePrediction && handleOpenHistory(activePrediction.history_id)}
                      >
                        Open Stored Record
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}

              {activeTab === "history" ? (
                <div className="stack">
                  <div className="table-controls">
                    <div className="field">
                      <label>Persisted Requests</label>
                      <p className="micro-copy">
                        Inputs, predictions, and QA decisions stored in SQLite.
                      </p>
                    </div>
                    <div className="button-row">
                      <button className="button secondary" onClick={refreshHistory}>
                        Refresh History
                      </button>
                      <button
                        className="button ghost"
                        onClick={() =>
                          downloadCsv(
                            "qa-history.csv",
                            unparseCsv(buildHistoryExportRows(historyItems)),
                          )
                        }
                      >
                        Export QA History
                      </button>
                    </div>
                  </div>

                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Request</th>
                          <th>Prediction</th>
                          <th>Final decision</th>
                          <th>Risk</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {historyItems.map((item) => (
                          <tr key={item.history_id}>
                            <td>
                              <strong>{item.request_id}</strong>
                              <span className="machine-meta">
                                {item.machine_id} • {formatDate(item.created_at)}
                              </span>
                            </td>
                            <td>
                              <span className={getPillClass(item.predicted_disposition)}>
                                {item.predicted_disposition}
                              </span>
                            </td>
                            <td>
                              {item.qa_decision_payload ? (
                                <span className={getPillClass(item.qa_decision_payload.final_decision)}>
                                  {item.qa_decision_payload.final_decision}
                                </span>
                              ) : (
                                <span className="pill outline">Pending review</span>
                              )}
                            </td>
                            <td>{item.overall_risk_score}</td>
                            <td>
                              <button
                                className="button ghost"
                                disabled={isLoadingHistoryDetail}
                                onClick={() => handleOpenHistory(item.history_id)}
                              >
                                {isLoadingHistoryDetail && selectedHistoryId === item.history_id
                                  ? "Loading..."
                                  : "Open"}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {historyDetail ? (
                    <div className="split-grid">
                      <div className="stack">
                        <h3 className="section-heading">Stored Input</h3>
                        <pre className="code-block">
                          {JSON.stringify(historyDetail.input_payload, null, 2)}
                        </pre>
                      </div>

                      <div className="stack">
                        <h3 className="section-heading">Stored Prediction</h3>
                        <pre className="code-block">
                          {JSON.stringify(historyDetail.prediction_payload, null, 2)}
                        </pre>
                      </div>

                      <div className="stack">
                        <h3 className="section-heading">QA Decision</h3>
                        <pre className="code-block">
                          {JSON.stringify(historyDetail.qa_decision_payload, null, 2)}
                        </pre>
                      </div>
                    </div>
                  ) : (
                    <div className="empty-state">
                      Open any row from the persisted history table to inspect the full
                      request payload, model prediction, and QA decision record.
                    </div>
                  )}
                </div>
              ) : null}

              {activeTab === "policy" ? (
                <div className="stack">
                  <div className="summary-grid">
                    <div className="subpanel mini-grid">
                      <div className="mini-row">
                        <span>Model version</span>
                        <strong>{modelSummary?.model_version ?? "—"}</strong>
                      </div>
                      <div className="mini-row">
                        <span>Training source</span>
                        <strong>{modelSummary?.training_source ?? "—"}</strong>
                      </div>
                      <div className="mini-row">
                        <span>Accuracy</span>
                        <strong>{formatRatio(modelSummary?.metrics.accuracy ?? null)}</strong>
                      </div>
                      <div className="mini-row">
                        <span>ROC AUC</span>
                        <strong>{formatRatio(modelSummary?.metrics.roc_auc ?? null)}</strong>
                      </div>
                    </div>

                    <div className="subpanel mini-grid">
                      <div className="mini-row">
                        <span>SOP version</span>
                        <strong>{config?.metadata.version ?? "—"}</strong>
                      </div>
                      <div className="mini-row">
                        <span>Updated</span>
                        <strong>{formatDate(config?.metadata.updated_at)}</strong>
                      </div>
                      <div className="mini-row">
                        <span>Negative / positive rows</span>
                        <strong>
                          {modelSummary?.class_balance.negative ?? 0} /{" "}
                          {modelSummary?.class_balance.positive ?? 0}
                        </strong>
                      </div>
                      <div className="mini-row">
                        <span>Feedback rows</span>
                        <strong>{modelSummary?.feedback_rows ?? 0}</strong>
                      </div>
                    </div>
                  </div>

                  <div className="field">
                    <label htmlFor="config-editor">SOP JSON Editor</label>
                    <textarea
                      id="config-editor"
                      className="textarea code-input"
                      value={configEditor}
                      onChange={(event) => setConfigEditor(event.target.value)}
                    />
                  </div>

                  <div className="button-row">
                    <button className="button" disabled={isSavingConfig} onClick={handleSaveConfig}>
                      {isSavingConfig ? "Saving..." : "Save SOP JSON"}
                    </button>
                  </div>

                  {config ? (
                    <>
                      <div className="metric-grid">
                        {Object.entries(config.metrics).map(([key, metric]) => (
                          <article key={key} className="metric-card">
                            <span className="stat-label">{metric.label}</span>
                            <h3>{key}</h3>
                            <p className="micro-copy">
                              Warn: {metric.warning_min ?? "—"} / {metric.warning_max ?? "—"}{" "}
                              • Reject: {metric.reject_min ?? "—"} / {metric.reject_max ?? "—"}{" "}
                              {metric.units}
                            </p>
                            <p className="micro-copy">
                              Risk mix: Q {metric.risk.quality} • S {metric.risk.safety} • D{" "}
                              {metric.risk.delivery}
                            </p>
                          </article>
                        ))}
                      </div>

                      <div className="route-grid">
                        {Object.entries(config.routing).map(([routeKey, approvers]) => (
                          <article key={routeKey} className="route-card">
                            <h3>{routeKey}</h3>
                            <p className="micro-copy">{approvers.join(" → ")}</p>
                          </article>
                        ))}
                      </div>
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
