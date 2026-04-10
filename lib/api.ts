import type {
  FinalDecision,
  HistoryDetail,
  HistoryItem,
  ModelSummary,
  OperatorContext,
  PredictResponse,
  ReviewerRole,
  SopConfig,
} from "./types";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });

  const data = (await response.json().catch(() => ({}))) as {
    detail?: string;
    error?: string;
  };

  if (!response.ok) {
    throw new Error(
      data.detail ?? data.error ?? `Backend request failed with ${response.status}.`,
    );
  }

  return data as T;
}

export function fetchConfig() {
  return request<{ config: SopConfig }>("/config");
}

export function saveConfig(config: SopConfig) {
  return request<{ config: SopConfig }>("/config", {
    method: "PUT",
    body: JSON.stringify({ config }),
  });
}

export function fetchModelSummary() {
  return request<{ model_summary: ModelSummary }>("/model/summary");
}

export function trainModel(payload?: {
  csv_text?: string;
  source_name?: string;
  target_column?: string;
}) {
  return request<{ model_summary: ModelSummary }>("/train", {
    method: "POST",
    body: JSON.stringify({
      csv_text: payload?.csv_text,
      source_name: payload?.source_name,
      target_column: payload?.target_column ?? "failure_within_24h",
    }),
  });
}

export function predictBatch(payload: {
  csv_text: string;
  source_name: string;
  context: OperatorContext;
  persist_history?: boolean;
}) {
  return request<PredictResponse>("/predict", {
    method: "POST",
    body: JSON.stringify({
      csv_text: payload.csv_text,
      source_name: payload.source_name,
      context: payload.context,
      persist_history: payload.persist_history ?? true,
    }),
  });
}

export function fetchHistory(limit = 80) {
  return request<{ items: HistoryItem[] }>(`/history?limit=${limit}`);
}

export function fetchHistoryItem(historyId: string) {
  return request<{ item: HistoryDetail }>(`/history/${historyId}`);
}

export function saveDecision(payload: {
  history_id: string;
  reviewer_role: ReviewerRole;
  final_decision: FinalDecision;
  decision_reason: string;
  conditions_or_controls: string;
}) {
  return request<{ item: HistoryDetail }>(
    `/history/${payload.history_id}/decision`,
    {
      method: "POST",
      body: JSON.stringify({
        reviewer_role: payload.reviewer_role,
        final_decision: payload.final_decision,
        decision_reason: payload.decision_reason,
        conditions_or_controls: payload.conditions_or_controls,
      }),
    },
  );
}

export { API_BASE_URL };
