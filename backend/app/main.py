from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

from .config_loader import DATASET_PATH, load_config, save_config
from .database import get_history_detail, initialize_database, list_history, update_decision
from .ml import ensure_model_ready, get_model_summary, predict_batch, train_model
from .schemas import ConfigUpdateRequest, EvaluateRequest, QaDecisionRequest, TrainRequest


@asynccontextmanager
async def lifespan(_: FastAPI):
  initialize_database()
  try:
    ensure_model_ready()
  except Exception as error:  # pragma: no cover - startup fallback only
    print(f"Model warmup failed: {error}")
  yield


app = FastAPI(
  title="Manufacturing QA Approval Backend",
  version="0.1.0",
  lifespan=lifespan,
)

app.add_middleware(
  CORSMiddleware,
  allow_origins=["*"],
  allow_credentials=True,
  allow_methods=["*"],
  allow_headers=["*"],
)


@app.get("/")
def root() -> dict[str, str]:
  return {"service": "manufacturing-qa-backend", "status": "ready"}


@app.get("/health")
def health() -> dict[str, bool | str]:
  return {
    "status": "ok",
    "dataset_available": DATASET_PATH.exists(),
    "model_ready": get_model_summary()["trained"],
  }


@app.get("/config")
def get_config() -> dict[str, object]:
  return {"config": load_config()}


@app.put("/config")
def put_config(payload: ConfigUpdateRequest) -> dict[str, object]:
  try:
    config = save_config(payload.config)
  except ValueError as error:
    raise HTTPException(status_code=400, detail=str(error)) from error

  return {"config": config}


@app.get("/model/summary")
def model_summary() -> dict[str, object]:
  return {"model_summary": get_model_summary()}


@app.post("/train")
def train(payload: TrainRequest) -> dict[str, object]:
  try:
    model_summary = train_model(
      csv_text=payload.csv_text,
      source_name=payload.source_name,
      target_column=payload.target_column,
    )
  except ValueError as error:
    raise HTTPException(status_code=400, detail=str(error)) from error

  return {"model_summary": model_summary}


@app.post("/predict")
def predict(payload: EvaluateRequest) -> dict[str, object]:
  try:
    return predict_batch(
      csv_text=payload.csv_text,
      context=payload.context,
      source_name=payload.source_name,
      persist_history=payload.persist_history,
    )
  except ValueError as error:
    raise HTTPException(status_code=400, detail=str(error)) from error


@app.get("/history")
def history(limit: int = Query(default=50, ge=1, le=250)) -> dict[str, object]:
  return {"items": list_history(limit=limit)}


@app.get("/history/{history_id}")
def history_detail(history_id: str) -> dict[str, object]:
  item = get_history_detail(history_id)
  if item is None:
    raise HTTPException(status_code=404, detail="History item not found.")
  return {"item": item}


@app.post("/history/{history_id}/decision")
def submit_decision(history_id: str, payload: QaDecisionRequest) -> dict[str, object]:
  updated = update_decision(
    history_id,
    {
      "reviewer_role": payload.reviewer_role,
      "final_decision": payload.final_decision,
      "decision_reason": payload.decision_reason,
      "conditions_or_controls": payload.conditions_or_controls,
    },
  )
  if updated is None:
    raise HTTPException(status_code=404, detail="History item not found.")
  return {"item": updated}
