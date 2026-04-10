# Manufacturing QA Workbench

Fullstack manufacturing approval system with:

- React and Next.js for the review UI
- FastAPI and scikit-learn for training and prediction
- a JSON SOP file for plant thresholds, routes, and control logic
- SQLite history for operator inputs, predictions, and QA decisions

This repository is intentionally not built with Streamlit or Gradio.

## What the app does

1. Operator uploads a maintenance or telemetry CSV.
2. Python trains on historical `failure_within_24h` labels.
3. The backend combines ML failure probability with SOP JSON rules.
4. The UI predicts:
   - `Likely Approve`
   - `Proceed with Conditions`
   - `Likely Reject`
5. QA or QR records the final decision and supporting rationale.
6. Every request is stored with input payload, prediction payload, and final decision.

## Stack

- Next.js 16
- React 19
- TypeScript
- FastAPI
- scikit-learn
- SQLite
- Papaparse
- Vitest
- Python `unittest`

## Key folders

```text
app/
  page.tsx
  page-client.tsx
  globals.css
backend/
  app/
    main.py
    ml.py
    database.py
    schemas.py
    config_loader.py
  config/
    sop_metrics.json
  data/
    predictive_maintenance_v3.csv
  tests/
    test_backend.py
lib/
  api.ts
  csv.ts
  types.ts
  workbench.ts
docs/
  APPROACH.md
```

## Run locally

```bash
npm install
npm run dev
```

`npm run dev` starts both layers and auto-creates `backend/.venv` if needed.

Default local URLs:

- Frontend: [http://localhost:3000](http://localhost:3000)
- Backend: [http://localhost:8000](http://localhost:8000)

If those ports are busy, override them:

```bash
FRONTEND_PORT=3100 BACKEND_PORT=8001 NEXT_PUBLIC_API_BASE_URL=http://localhost:8001 npm run dev
```

## Quality checks

```bash
npm run lint
npm run typecheck
npm run test
npm run build
```

## Backend API

- `GET /health`
- `GET /config`
- `PUT /config`
- `GET /model/summary`
- `POST /train`
- `POST /predict`
- `GET /history`
- `GET /history/{history_id}`
- `POST /history/{history_id}/decision`

## Input columns

Expected telemetry columns:

```text
timestamp,machine_id,machine_type,vibration_rms,temperature_motor,current_phase_avg,pressure_level,rpm,operating_mode,hours_since_maintenance,ambient_temp,rul_hours,failure_within_24h,failure_type,estimated_repair_cost
```

## Notes

- `failure_within_24h` is used as the supervised training label.
- `failure_type` is stored for traceability but not used as a live prediction feature.
- SOP routing and thresholds live in `backend/config/sop_metrics.json`.
- QA history is persisted in `backend/storage/history.db`.
