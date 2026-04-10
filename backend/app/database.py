from __future__ import annotations

import json
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from typing import Any

from .config_loader import DATABASE_PATH


def _connect() -> sqlite3.Connection:
  connection = sqlite3.connect(DATABASE_PATH)
  connection.row_factory = sqlite3.Row
  return connection


def initialize_database() -> None:
  with closing(_connect()) as connection:
    with connection:
      connection.executescript(
        """
        CREATE TABLE IF NOT EXISTS prediction_history (
          history_id TEXT PRIMARY KEY,
          created_at TEXT NOT NULL,
          request_id TEXT NOT NULL,
          source_name TEXT NOT NULL,
          plant TEXT,
          line TEXT,
          batch_id TEXT,
          machine_id TEXT,
          machine_type TEXT,
          requested_action TEXT,
          predicted_disposition TEXT NOT NULL,
          overall_risk_score REAL NOT NULL,
          approval_likelihood_pct REAL NOT NULL,
          ml_failure_probability REAL NOT NULL,
          model_version TEXT NOT NULL,
          sop_version TEXT NOT NULL,
          input_payload TEXT NOT NULL,
          prediction_payload TEXT NOT NULL,
          qa_decision_payload TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_prediction_history_created_at
        ON prediction_history (created_at DESC);
        """
      )


def record_predictions(
  predictions: list[dict[str, Any]],
  source_name: str,
  model_version: str,
  sop_version: str,
) -> None:
  payloads = [
    (
      prediction["history_id"],
      prediction["created_at"],
      prediction["request_id"],
      source_name,
      prediction.get("plant"),
      prediction.get("line"),
      prediction.get("batch_id"),
      prediction.get("machine_id"),
      prediction.get("machine_type"),
      prediction.get("requested_action"),
      prediction["predicted_disposition"],
      prediction["overall_risk_score"],
      prediction["approval_likelihood_pct"],
      prediction["ml_failure_probability"],
      model_version,
      sop_version,
      json.dumps(prediction["input_payload"]),
      json.dumps(prediction),
      None,
    )
    for prediction in predictions
  ]

  with closing(_connect()) as connection:
    with connection:
      connection.executemany(
        """
        INSERT OR REPLACE INTO prediction_history (
          history_id,
          created_at,
          request_id,
          source_name,
          plant,
          line,
          batch_id,
          machine_id,
          machine_type,
          requested_action,
          predicted_disposition,
          overall_risk_score,
          approval_likelihood_pct,
          ml_failure_probability,
          model_version,
          sop_version,
          input_payload,
          prediction_payload,
          qa_decision_payload
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        payloads,
      )


def list_history(limit: int = 50) -> list[dict[str, Any]]:
  with closing(_connect()) as connection:
    rows = connection.execute(
      """
      SELECT
        history_id,
        created_at,
        request_id,
        source_name,
        plant,
        line,
        batch_id,
        machine_id,
        machine_type,
        requested_action,
        predicted_disposition,
        overall_risk_score,
        approval_likelihood_pct,
        ml_failure_probability,
        model_version,
        sop_version,
        qa_decision_payload
      FROM prediction_history
      ORDER BY datetime(created_at) DESC
      LIMIT ?
      """,
      (limit,),
    ).fetchall()

  items: list[dict[str, Any]] = []
  for row in rows:
    item = dict(row)
    item["qa_decision_payload"] = (
      json.loads(item["qa_decision_payload"])
      if item["qa_decision_payload"]
      else None
    )
    items.append(item)
  return items


def get_history_detail(history_id: str) -> dict[str, Any] | None:
  with closing(_connect()) as connection:
    row = connection.execute(
      """
      SELECT *
      FROM prediction_history
      WHERE history_id = ?
      """,
      (history_id,),
    ).fetchone()

  if row is None:
    return None

  item = dict(row)
  item["input_payload"] = json.loads(item["input_payload"])
  item["prediction_payload"] = json.loads(item["prediction_payload"])
  item["qa_decision_payload"] = (
    json.loads(item["qa_decision_payload"])
    if item["qa_decision_payload"]
    else None
  )
  return item


def update_decision(history_id: str, decision: dict[str, Any]) -> dict[str, Any] | None:
  current = get_history_detail(history_id)
  if current is None:
    return None

  decision_payload = {
    **decision,
    "reviewed_at": datetime.now(timezone.utc).isoformat(),
  }

  with closing(_connect()) as connection:
    with connection:
      connection.execute(
        """
        UPDATE prediction_history
        SET qa_decision_payload = ?
        WHERE history_id = ?
        """,
        (json.dumps(decision_payload), history_id),
      )

  return get_history_detail(history_id)


def count_feedback_rows() -> int:
  with closing(_connect()) as connection:
    row = connection.execute(
      """
      SELECT COUNT(*) AS count
      FROM prediction_history
      WHERE qa_decision_payload IS NOT NULL
      """
    ).fetchone()

  return int(row["count"]) if row else 0
