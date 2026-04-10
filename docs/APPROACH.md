# Manufacturing QA Workbench Approach

## Goal

Predict whether an operator request is likely to be approved by QA and QR before the request moves forward in the deviation workflow.

## Why the approach is deterministic

The prediction engine uses:

- proxy SOP thresholds
- maintenance and remaining useful life rules
- process drift rules for vibration, temperature, current, and pressure
- evidence and justification completeness checks
- approval routing rules for Production, QA, QR, Engineering, and EHS

It does not use any LLM or probabilistic model at runtime.

## Role of historical labels

If the uploaded CSV contains `failure_within_24h`, the system uses it only as a validation metric to show how often risky historical rows would have been routed to controlled review. It is not used as an input to the prediction itself.

## Outputs

Each request produces:

- predicted disposition
- quality, safety, and delivery risk scores
- approval likelihood
- required approvers
- rule trace
- required controls
