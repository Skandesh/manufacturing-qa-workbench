# Manufacturing QA Workbench

Deterministic manufacturing deviation screening and QA/QR approval review built with Next.js.

This repository is a clean standalone version of the manufacturing approval flow, extracted from a larger application so it can be shared, reviewed, and deployed independently.

## What it does

- accepts operator telemetry as CSV input
- applies a rule-based SOP and safety screening
- predicts one of:
  - `Likely Approve`
  - `Proceed with Conditions`
  - `Likely Reject`
- lets QA or QR record the final decision
- exports both screening results and review decisions as CSV

## Important design choice

This app is intentionally **not** built with Streamlit or Gradio.

It uses:

- **Next.js App Router**
- **React**
- **TypeScript**
- **Papaparse** for CSV parsing
- **Vitest** for rule-engine tests

## Why this is explainable

The screening engine is fully deterministic and document-based.

It checks:

- vibration
- motor temperature
- current draw
- pressure level
- hours since maintenance
- remaining useful life
- evidence completeness
- operator justification completeness

Every result includes:

- risk scores
- predicted disposition
- required approvers
- rule trace
- recommended controls

## Project structure

```text
app/
  api/evaluate/route.ts      # API route for CSV evaluation
  page.tsx                   # App entry
  page-client.tsx            # Main workbench UI
lib/
  approval-engine.ts         # Deterministic SOP screening engine
  approval-engine.test.ts    # Unit tests
  csv.ts                     # CSV parse / export helpers
docs/
  APPROACH.md                # Short design explanation
```

## Quick start

```bash
npm install
npm run dev
```

Open:

[http://localhost:3000](http://localhost:3000)

## Test and lint

```bash
npm run lint
npm run test
```

## Example input columns

The workbench expects CSV fields similar to:

```text
timestamp,machine_id,machine_type,vibration_rms,temperature_motor,current_phase_avg,pressure_level,rpm,operating_mode,hours_since_maintenance,ambient_temp,rul_hours,failure_within_24h,failure_type,estimated_repair_cost
```

## API usage

POST `/api/evaluate`

Example payload:

```json
{
  "csvText": "timestamp,machine_id,machine_type,...",
  "context": {
    "plant": "Plant-01",
    "line": "Line-A",
    "batchId": "BATCH-101",
    "productFamily": "Valve",
    "requestedDurationHours": 4,
    "evidenceAttached": true,
    "operatorJustification": "Operator requests limited continuation while maintenance team prepares intervention.",
    "requestedAction": "continue_batch"
  },
  "includeRows": true
}
```

## Notes

- `failure_within_24h` is used only for validation metrics, not as a prediction feature.
- QA and QR can override the predicted outcome and record the final decision.
- This is a proxy SOP implementation and should be reviewed by real plant SMEs before production use.
