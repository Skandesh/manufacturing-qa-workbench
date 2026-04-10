from __future__ import annotations

import importlib
import itertools
import os
import shutil
import tempfile
import unittest
from pathlib import Path


class BackendWorkflowTests(unittest.TestCase):
  def setUp(self) -> None:
    self.tempdir = tempfile.TemporaryDirectory()
    temp_root = Path(self.tempdir.name)
    repo_root = Path(__file__).resolve().parents[2]

    self.config_path = temp_root / "sop_metrics.json"
    self.dataset_path = temp_root / "predictive_maintenance_v3.csv"
    self.model_path = temp_root / "approval_model.joblib"
    self.db_path = temp_root / "history.db"

    shutil.copyfile(repo_root / "backend/config/sop_metrics.json", self.config_path)
    shutil.copyfile(repo_root / "backend/data/predictive_maintenance_v3.csv", self.dataset_path)

    os.environ["MANUFACTURING_QA_CONFIG_PATH"] = str(self.config_path)
    os.environ["MANUFACTURING_QA_DATASET_PATH"] = str(self.dataset_path)
    os.environ["MANUFACTURING_QA_MODEL_PATH"] = str(self.model_path)
    os.environ["MANUFACTURING_QA_DB_PATH"] = str(self.db_path)

    from backend.app import config_loader, database, ml

    self.config_loader = importlib.reload(config_loader)
    self.database = importlib.reload(database)
    self.ml = importlib.reload(ml)

    self.database.initialize_database()
    self.ml.train_model(source_name="seed-training.csv")

  def tearDown(self) -> None:
    for env_name in [
      "MANUFACTURING_QA_CONFIG_PATH",
      "MANUFACTURING_QA_DATASET_PATH",
      "MANUFACTURING_QA_MODEL_PATH",
      "MANUFACTURING_QA_DB_PATH",
    ]:
      os.environ.pop(env_name, None)
    self.tempdir.cleanup()

  def _sample_csv(self, row_count: int = 6) -> str:
    with self.dataset_path.open("r", encoding="utf-8") as handle:
      lines = handle.readlines()
    header = lines[:1]
    rows = list(itertools.islice(lines[1:], row_count))
    return "".join(header + rows)

  def test_prediction_persists_history(self) -> None:
    result = self.ml.predict_batch(
      csv_text=self._sample_csv(),
      context=self.ml.DEFAULT_OPERATOR_CONTEXT,
      source_name="operator-sample.csv",
      persist_history=True,
    )

    self.assertEqual(result["summary"]["total_requests"], 6)
    self.assertEqual(len(result["rows"]), 6)
    self.assertTrue(result["rows"][0]["history_id"])
    self.assertTrue(result["rows"][0]["required_approvers"])

    history_items = self.database.list_history(limit=10)
    self.assertEqual(len(history_items), 6)

  def test_qa_decision_is_saved_in_history(self) -> None:
    result = self.ml.predict_batch(
      csv_text=self._sample_csv(row_count=4),
      context=self.ml.DEFAULT_OPERATOR_CONTEXT,
      source_name="decision-sample.csv",
      persist_history=True,
    )
    history_id = result["rows"][0]["history_id"]

    updated = self.database.update_decision(
      history_id,
      {
        "reviewer_role": "QA Reviewer",
        "final_decision": "Approve with conditions",
        "decision_reason": "QA accepted the batch with additional sampling.",
        "conditions_or_controls": "Increase vibration review frequency.",
      },
    )

    self.assertIsNotNone(updated)
    assert updated is not None
    self.assertEqual(updated["qa_decision_payload"]["final_decision"], "Approve with conditions")
    self.assertEqual(updated["prediction_payload"]["history_id"], history_id)
