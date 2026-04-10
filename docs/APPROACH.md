# Manufacturing QA Workbench Approach

## Objective

Predict whether an operator continuation request is likely to be approved or rejected before QA and QR issue the final disposition.

## System flow

```mermaid
flowchart LR
    A["Operator CSV"] --> B["React Intake UI"]
    B --> C["FastAPI /predict"]
    D["Historical CSV"] --> E["FastAPI /train"]
    E --> F["scikit-learn model"]
    C --> F
    G["SOP JSON"] --> C
    C --> H["Prediction + approver route"]
    H --> I["SQLite history"]
    J["QA / QR review"] --> K["/history/{id}/decision"]
    K --> I
    I --> L["History and audit views"]
```

## Decision strategy

The backend uses two layers together:

1. **Machine learning layer**
   - trains on historical `failure_within_24h`
   - generates a failure probability for each uploaded operator row
   - uses only live telemetry and machine context as features

2. **SOP policy layer**
   - reads `backend/config/sop_metrics.json`
   - applies threshold bands for vibration, temperature, current, pressure, maintenance age, and RUL
   - adds evidence, justification, and requested-action rules
   - determines required approvers and recommended controls

The final disposition combines both:

- SOP risk score
- ML failure probability
- routing severity
- contextual controls and evidence completeness

## Stored history

Each scored request is persisted with:

- original operator input payload
- prediction payload
- model version
- SOP version
- reviewer role
- final QA or QR decision
- decision reason and control notes

## Why this is maintainable

- React owns presentation and workflow state.
- FastAPI owns training, scoring, config, and persistence.
- SOP thresholds live in JSON instead of hard-coded UI logic.
- Tests cover both frontend helpers and backend prediction plus history flows.
