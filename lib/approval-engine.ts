export type PredictionDisposition =
  | "Likely Approve"
  | "Proceed with Conditions"
  | "Likely Reject";

export type FinalDecision =
  | "Approve"
  | "Approve with conditions"
  | "Reject"
  | "Send back for clarification";

export interface OperatorContext {
  plant: string;
  line: string;
  batchId: string;
  productFamily: string;
  requestedDurationHours: number;
  evidenceAttached: boolean;
  operatorJustification: string;
  requestedAction:
    | "continue_batch"
    | "temporary_override"
    | "maintenance_deferral"
    | "hold_release";
}

export interface MachineRequestRow {
  requestId: string;
  timestamp: string;
  machineId: string;
  machineType: string;
  vibrationRms: number | null;
  temperatureMotor: number | null;
  currentPhaseAvg: number | null;
  pressureLevel: number | null;
  rpm: number | null;
  operatingMode: string;
  hoursSinceMaintenance: number | null;
  ambientTemp: number | null;
  rulHours: number | null;
  estimatedRepairCost: number | null;
  failureWithin24h: number | null;
  failureType: string;
  plant: string;
  line: string;
  batchId: string;
  productFamily: string;
  requestedDurationHours: number;
  evidenceAttached: boolean;
  operatorJustification: string;
  requestedAction: OperatorContext["requestedAction"];
}

export interface EvaluatedMachineRequest extends MachineRequestRow {
  predictedDisposition: PredictionDisposition;
  overallRiskScore: number;
  qualityRiskScore: number;
  safetyRiskScore: number;
  deliveryRiskScore: number;
  approvalLikelihoodPct: number;
  predictionConfidence: number;
  derivedDeviationType: string;
  requiredApprovers: string[];
  triggerReasons: string[];
  recommendedControls: string[];
  qaRecommendation: string;
}

export interface EvaluationSummary {
  totalRequests: number;
  counts: Record<PredictionDisposition, number>;
  averageRiskScore: number;
  highestRiskScore: number;
  historicalProxy: {
    available: boolean;
    failureRows: number;
    rejectCaptureRate: number | null;
    attentionCaptureRate: number | null;
  };
}

export interface EvaluationRun {
  rows: EvaluatedMachineRequest[];
  summary: EvaluationSummary;
}

interface IssueOptions {
  quality?: number;
  safety?: number;
  delivery?: number;
  control?: string;
  approvers?: string[];
  tag?: string;
  stop?: boolean;
  severe?: boolean;
}

export const DEFAULT_OPERATOR_CONTEXT: OperatorContext = {
  plant: "Plant-01",
  line: "Line-A",
  batchId: "BATCH-DEMO",
  productFamily: "General",
  requestedDurationHours: 4,
  evidenceAttached: true,
  operatorJustification:
    "Operator requests continued batch processing for the current machine window under standard monitoring.",
  requestedAction: "continue_batch",
};

export const PREDICTION_ORDER: PredictionDisposition[] = [
  "Likely Approve",
  "Proceed with Conditions",
  "Likely Reject",
];

export const FINAL_DECISION_OPTIONS: FinalDecision[] = [
  "Approve",
  "Approve with conditions",
  "Reject",
  "Send back for clarification",
];

export const RULEBOOK_ROWS = [
  {
    metric: "vibration_rms",
    cautionBand: "> 2.9",
    rejectBand: "> 4.0",
    operationalMeaning: "High vibration increases bearing and alignment risk.",
  },
  {
    metric: "temperature_motor",
    cautionBand: "> 67 C",
    rejectBand: "> 80 C",
    operationalMeaning: "Thermal stress can create safety and quality drift.",
  },
  {
    metric: "current_phase_avg",
    cautionBand: "> 15.5 A",
    rejectBand: "> 20 A",
    operationalMeaning: "Electrical overload needs engineering review.",
  },
  {
    metric: "pressure_level",
    cautionBand: "< 18 or > 125",
    rejectBand: "< 15 or > 140",
    operationalMeaning:
      "Out-of-band pressure suggests calibration or process drift.",
  },
  {
    metric: "hours_since_maintenance",
    cautionBand: "> 415 h",
    rejectBand: "> 480 h when paired with low RUL or other severe drift",
    operationalMeaning: "Deferral risk grows near the upper maintenance band.",
  },
  {
    metric: "rul_hours",
    cautionBand: "< 24 h",
    rejectBand: "< 12 h when paired with maintenance deferral or severe drift",
    operationalMeaning:
      "Low remaining useful life should block routine continuation.",
  },
];

export const APPROVER_ROUTE_MATRIX = [
  {
    deviationType: "No deviation / within SOP",
    approvalRoute: "Production -> QA -> QR",
    trigger: "All control limits are acceptable and evidence is complete.",
  },
  {
    deviationType: "Process parameter deviation",
    approvalRoute: "Production -> QA -> QR -> Engineering",
    trigger:
      "Vibration, pressure, current, or speed drifts beyond warning bands.",
  },
  {
    deviationType: "Maintenance deferral",
    approvalRoute: "Production -> Engineering -> QA -> QR",
    trigger: "Hours since maintenance or RUL breaches maintenance windows.",
  },
  {
    deviationType: "Batch release hold",
    approvalRoute: "QA -> QR -> Engineering -> EHS",
    trigger: "Critical temperature, pressure, or multiple severe deviations.",
  },
];

const CORE_SENSOR_FIELDS = [
  "machineId",
  "machineType",
  "operatingMode",
  "vibrationRms",
  "temperatureMotor",
  "currentPhaseAvg",
  "pressureLevel",
  "hoursSinceMaintenance",
  "rulHours",
] as const;

const APPROVER_ORDER = [
  "Production Supervisor",
  "QA Reviewer",
  "QR Reviewer",
  "Engineering",
  "EHS",
];

function hasValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  return String(value).trim() !== "";
}

function asNumber(value: unknown): number | null {
  if (!hasValue(value)) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (!hasValue(value)) return fallback;
  const normalized = String(value).trim().toLowerCase();
  if (["true", "1", "yes", "y"].includes(normalized)) return true;
  if (["false", "0", "no", "n"].includes(normalized)) return false;
  return fallback;
}

function clip(value: number, lower = 0, upper = 100): number {
  return Math.min(upper, Math.max(lower, value));
}

function toPredictionCounts(): Record<PredictionDisposition, number> {
  return {
    "Likely Approve": 0,
    "Proceed with Conditions": 0,
    "Likely Reject": 0,
  };
}

function orderedApprovers(approvers: Set<string>): string[] {
  return [...approvers].sort((left, right) => {
    const leftIndex = APPROVER_ORDER.indexOf(left);
    const rightIndex = APPROVER_ORDER.indexOf(right);

    return (
      (leftIndex === -1 ? 999 : leftIndex) -
      (rightIndex === -1 ? 999 : rightIndex)
    );
  });
}

function normalizeContext(
  context: Partial<OperatorContext> | undefined,
): OperatorContext {
  return {
    plant: context?.plant?.trim() || DEFAULT_OPERATOR_CONTEXT.plant,
    line: context?.line?.trim() || DEFAULT_OPERATOR_CONTEXT.line,
    batchId: context?.batchId?.trim() || DEFAULT_OPERATOR_CONTEXT.batchId,
    productFamily:
      context?.productFamily?.trim() || DEFAULT_OPERATOR_CONTEXT.productFamily,
    requestedDurationHours:
      asNumber(context?.requestedDurationHours) ??
      DEFAULT_OPERATOR_CONTEXT.requestedDurationHours,
    evidenceAttached: asBoolean(
      context?.evidenceAttached,
      DEFAULT_OPERATOR_CONTEXT.evidenceAttached,
    ),
    operatorJustification:
      context?.operatorJustification?.trim() ||
      DEFAULT_OPERATOR_CONTEXT.operatorJustification,
    requestedAction:
      context?.requestedAction || DEFAULT_OPERATOR_CONTEXT.requestedAction,
  };
}

function normalizeRow(
  row: Record<string, string>,
  index: number,
  context: OperatorContext,
): MachineRequestRow {
  return {
    requestId:
      row.request_id?.trim() ||
      row.requestId?.trim() ||
      `REQ-${String(index + 1).padStart(5, "0")}`,
    timestamp: row.timestamp?.trim() || "",
    machineId: row.machine_id?.trim() || row.machineId?.trim() || "",
    machineType: row.machine_type?.trim() || row.machineType?.trim() || "",
    vibrationRms: asNumber(row.vibration_rms ?? row.vibrationRms),
    temperatureMotor: asNumber(row.temperature_motor ?? row.temperatureMotor),
    currentPhaseAvg: asNumber(row.current_phase_avg ?? row.currentPhaseAvg),
    pressureLevel: asNumber(row.pressure_level ?? row.pressureLevel),
    rpm: asNumber(row.rpm),
    operatingMode: row.operating_mode?.trim() || row.operatingMode?.trim() || "",
    hoursSinceMaintenance: asNumber(
      row.hours_since_maintenance ?? row.hoursSinceMaintenance,
    ),
    ambientTemp: asNumber(row.ambient_temp ?? row.ambientTemp),
    rulHours: asNumber(row.rul_hours ?? row.rulHours),
    estimatedRepairCost: asNumber(
      row.estimated_repair_cost ?? row.estimatedRepairCost,
    ),
    failureWithin24h: asNumber(
      row.failure_within_24h ?? row.failureWithin24h,
    ),
    failureType: row.failure_type?.trim() || row.failureType?.trim() || "none",
    plant: context.plant,
    line: context.line,
    batchId: context.batchId,
    productFamily: context.productFamily,
    requestedDurationHours: context.requestedDurationHours,
    evidenceAttached: context.evidenceAttached,
    operatorJustification: context.operatorJustification,
    requestedAction: context.requestedAction,
  };
}

function deriveDeviationType(tags: Set<string>): string {
  if (tags.has("batch release hold")) return "Batch release hold";
  if (tags.has("maintenance deferral")) return "Maintenance deferral";
  if (tags.has("process parameter deviation")) return "Process parameter deviation";
  return "No deviation / within SOP";
}

function approvalConfidence(
  prediction: PredictionDisposition,
  overallRiskScore: number,
): number {
  if (prediction === "Likely Reject") {
    return Number(clip(0.74 + overallRiskScore / 300, 0.74, 0.97).toFixed(2));
  }

  if (prediction === "Proceed with Conditions") {
    return Number(clip(0.6 + overallRiskScore / 500, 0.6, 0.82).toFixed(2));
  }

  return Number(clip(0.9 - overallRiskScore / 250, 0.58, 0.9).toFixed(2));
}

export function evaluateMachineRequest(
  request: MachineRequestRow,
): EvaluatedMachineRequest {
  const triggerReasons: string[] = [];
  const recommendedControls: string[] = [];
  const requiredApprovers = new Set<string>([
    "Production Supervisor",
    "QA Reviewer",
    "QR Reviewer",
  ]);
  const deviationTags = new Set<string>();

  let qualityRisk = 0;
  let safetyRisk = 0;
  let deliveryRisk = 0;
  let hardStop = false;
  let manualReview = false;
  let severeIssueCount = 0;

  const addIssue = (message: string, options: IssueOptions = {}) => {
    triggerReasons.push(message);
    qualityRisk += options.quality ?? 0;
    safetyRisk += options.safety ?? 0;
    deliveryRisk += options.delivery ?? 0;

    if (options.control) recommendedControls.push(options.control);
    if (options.approvers) {
      options.approvers.forEach((approver) => requiredApprovers.add(approver));
    }
    if (options.tag) deviationTags.add(options.tag);
    if (options.stop) hardStop = true;
    if (options.severe) {
      severeIssueCount += 1;
      manualReview = true;
    }
  };

  const missingCoreFields = CORE_SENSOR_FIELDS.filter((field) => {
    const value = request[field];
    if (typeof value === "number") return Number.isNaN(value);
    return !hasValue(value);
  });

  if (missingCoreFields.length > 0) {
    manualReview = true;
    addIssue(
      `Missing critical telemetry fields: ${missingCoreFields.join(", ")}.`,
      {
        quality: Math.min(22, 4 * missingCoreFields.length),
        safety: Math.min(18, 3 * missingCoreFields.length),
        control:
          "Require operator resubmission with complete telemetry before release.",
        approvers: ["QA Reviewer"],
      },
    );

    if (missingCoreFields.length >= 3) {
      hardStop = true;
    }
  }

  if (request.requestedDurationHours > 8) {
    addIssue(
      `Requested continuation window is ${request.requestedDurationHours} hours, above the standard 8 hour limit.`,
      {
        quality: 6,
        delivery: 10,
        control:
          "Limit the request to a shorter duration or obtain senior QR approval.",
        approvers: ["QR Reviewer"],
        severe: true,
      },
    );
  }

  if (!request.evidenceAttached) {
    manualReview = true;
    addIssue("Supporting evidence is missing for this request.", {
      quality: 8,
      control: "Attach machine logs, calibration evidence, and operator notes.",
      approvers: ["QA Reviewer"],
    });
  }

  if (request.operatorJustification.trim().length < 24) {
    manualReview = true;
    addIssue("Operator justification is too short for controlled review.", {
      quality: 6,
      control: "Expand the business reason, deviation cause, and mitigation plan.",
      approvers: ["QA Reviewer"],
    });
  }

  if (request.vibrationRms !== null) {
    if (request.vibrationRms > 4) {
      addIssue(
        `Vibration is critically high at ${request.vibrationRms.toFixed(2)} RMS.`,
        {
          quality: 28,
          safety: 18,
          delivery: 10,
          control:
            "Stop the batch, inspect bearings or alignment, and recalibrate before restart.",
          approvers: ["Engineering", "QR Reviewer"],
          tag: "process parameter deviation",
          stop: true,
          severe: true,
        },
      );
    } else if (request.vibrationRms > 2.9) {
      addIssue(
        `Vibration is above the caution band at ${request.vibrationRms.toFixed(2)} RMS.`,
        {
          quality: 14,
          safety: 8,
          control:
            "Proceed only with enhanced vibration checks and engineering sign-off.",
          approvers: ["Engineering"],
          tag: "process parameter deviation",
          severe: true,
        },
      );
    }
  }

  if (request.temperatureMotor !== null) {
    if (request.temperatureMotor > 80) {
      addIssue(
        `Motor temperature is critically high at ${request.temperatureMotor.toFixed(2)} C.`,
        {
          quality: 20,
          safety: 30,
          delivery: 8,
          control:
            "Hold the batch, cool down the asset, and perform a thermal inspection.",
          approvers: ["Engineering", "EHS", "QR Reviewer"],
          tag: "batch release hold",
          stop: true,
          severe: true,
        },
      );
    } else if (request.temperatureMotor > 67) {
      addIssue(
        `Motor temperature is above the caution band at ${request.temperatureMotor.toFixed(2)} C.`,
        {
          quality: 10,
          safety: 15,
          control:
            "Allow only under thermal monitoring and QA or Engineering review.",
          approvers: ["Engineering"],
          tag: "process parameter deviation",
          severe: true,
        },
      );
    }
  }

  if (request.currentPhaseAvg !== null) {
    if (request.currentPhaseAvg > 20) {
      addIssue(
        `Average current draw is critically high at ${request.currentPhaseAvg.toFixed(2)} A.`,
        {
          quality: 8,
          safety: 18,
          delivery: 18,
          control:
            "Perform electrical inspection and load-balance validation before continuation.",
          approvers: ["Engineering", "QR Reviewer"],
          tag: "process parameter deviation",
          stop: true,
          severe: true,
        },
      );
    } else if (request.currentPhaseAvg > 15.5) {
      addIssue(
        `Average current draw is above the caution band at ${request.currentPhaseAvg.toFixed(2)} A.`,
        {
          safety: 10,
          delivery: 8,
          control:
            "Proceed only if engineering confirms the electrical load is acceptable.",
          approvers: ["Engineering"],
          tag: "process parameter deviation",
          severe: true,
        },
      );
    }
  }

  if (request.pressureLevel !== null) {
    if (request.pressureLevel < 15 || request.pressureLevel > 140) {
      addIssue(
        `Pressure level is outside the critical band at ${request.pressureLevel.toFixed(2)}.`,
        {
          quality: 18,
          safety: 16,
          delivery: 6,
          control:
            "Block release, verify line pressure, and recalibrate the process loop.",
          approvers: ["Engineering", "EHS", "QR Reviewer"],
          tag: "process parameter deviation",
          stop: true,
          severe: true,
        },
      );
    } else if (request.pressureLevel < 18 || request.pressureLevel > 125) {
      addIssue(
        `Pressure level is outside the warning band at ${request.pressureLevel.toFixed(2)}.`,
        {
          quality: 12,
          safety: 8,
          control:
            "Proceed only after QA confirms in-process checks and calibration evidence.",
          approvers: ["Engineering"],
          tag: "process parameter deviation",
          severe: true,
        },
      );
    }
  }

  if (request.hoursSinceMaintenance !== null) {
    if (request.hoursSinceMaintenance > 480) {
      addIssue(
        `Maintenance deferral is beyond the critical window at ${request.hoursSinceMaintenance.toFixed(2)} h.`,
        {
          quality: 10,
          safety: 12,
          delivery: 18,
          control:
            "Plan maintenance before the next batch and escalate to engineering and QR.",
          approvers: ["Engineering", "QR Reviewer"],
          tag: "maintenance deferral",
          severe: true,
        },
      );
    } else if (request.hoursSinceMaintenance > 415) {
      addIssue(
        `Machine is in the maintenance caution zone at ${request.hoursSinceMaintenance.toFixed(2)} h.`,
        {
          quality: 6,
          delivery: 12,
          control:
            "Allow a limited run only with maintenance booking and extra QA sampling.",
          approvers: ["Engineering"],
          tag: "maintenance deferral",
          severe: true,
        },
      );
    }
  }

  if (request.rulHours !== null) {
    if (request.rulHours < 12) {
      addIssue(
        `Remaining useful life is critically low at ${request.rulHours.toFixed(2)} h.`,
        {
          quality: 18,
          safety: 8,
          delivery: 26,
          control:
            "Reject continuation unless maintenance is completed before the batch proceeds.",
          approvers: ["Engineering", "QR Reviewer"],
          tag: "maintenance deferral",
          severe: true,
        },
      );
    } else if (request.rulHours < 24) {
      addIssue(
        `Remaining useful life is below the caution band at ${request.rulHours.toFixed(2)} h.`,
        {
          quality: 10,
          delivery: 15,
          control:
            "Proceed only with reduced batch duration and maintenance planned within 24 hours.",
          approvers: ["Engineering"],
          tag: "maintenance deferral",
          severe: true,
        },
      );
    }
  }

  if (
    request.hoursSinceMaintenance !== null &&
    request.rulHours !== null &&
    request.hoursSinceMaintenance > 480 &&
    request.rulHours < 12
  ) {
    addIssue(
      "Maintenance deferral and critically low RUL together create an immediate continuation block.",
      {
        quality: 12,
        safety: 10,
        delivery: 16,
        control:
          "Place the request on hold until maintenance is completed and revalidated.",
        approvers: ["Engineering", "QR Reviewer"],
        tag: "batch release hold",
        stop: true,
        severe: true,
      },
    );
  }

  if (
    request.operatingMode.toLowerCase() === "peak" &&
    (qualityRisk > 0 || safetyRisk > 0 || deliveryRisk > 0)
  ) {
    addIssue("Machine is in peak mode while a deviation trigger is active.", {
      delivery: 8,
      control: "Use a shorter validity window and tighten QA inspection frequency.",
      approvers: ["QR Reviewer"],
    });
  }

  if (request.estimatedRepairCost !== null) {
    if (request.estimatedRepairCost > 6500) {
      addIssue(
        `Estimated repair exposure is high at ${request.estimatedRepairCost.toFixed(0)}.`,
        {
          quality: 4,
          delivery: 12,
          control: "Escalate to QR with cost and downtime impact assessment.",
          approvers: ["QR Reviewer"],
        },
      );
    } else if (request.estimatedRepairCost > 4500) {
      addIssue(
        `Estimated repair exposure is elevated at ${request.estimatedRepairCost.toFixed(0)}.`,
        {
          delivery: 6,
          control:
            "Proceed only if production confirms business impact and fallback capacity.",
          approvers: ["Production Supervisor"],
        },
      );
    }
  }

  qualityRisk = clip(qualityRisk);
  safetyRisk = clip(safetyRisk);
  deliveryRisk = clip(deliveryRisk);

  let overallRiskScore =
    qualityRisk * 0.45 + safetyRisk * 0.35 + deliveryRisk * 0.2;

  if (hardStop) overallRiskScore += 18;
  if (severeIssueCount >= 3) overallRiskScore += 8;
  if (manualReview && !hardStop) overallRiskScore += 4;
  overallRiskScore = Number(clip(overallRiskScore).toFixed(1));

  let predictedDisposition: PredictionDisposition;
  let qaRecommendation: string;

  if (hardStop || overallRiskScore >= 70) {
    predictedDisposition = "Likely Reject";
    qaRecommendation =
      "Reject or place on batch hold until the critical issues are closed.";
  } else if (manualReview || overallRiskScore >= 35) {
    predictedDisposition = "Proceed with Conditions";
    qaRecommendation =
      "Approve only with time-bound conditions, enhanced inspection, and recorded mitigations.";
  } else {
    predictedDisposition = "Likely Approve";
    qaRecommendation = "Approve within the standard SOP validity window.";
  }

  if (triggerReasons.length === 0) {
    triggerReasons.push("All monitored parameters are within the proxy SOP bands.");
    recommendedControls.push("Proceed with standard in-process QA checks.");
  }

  return {
    ...request,
    predictedDisposition,
    overallRiskScore,
    qualityRiskScore: Number(qualityRisk.toFixed(1)),
    safetyRiskScore: Number(safetyRisk.toFixed(1)),
    deliveryRiskScore: Number(deliveryRisk.toFixed(1)),
    approvalLikelihoodPct: Number(clip(100 - overallRiskScore).toFixed(1)),
    predictionConfidence: approvalConfidence(
      predictedDisposition,
      overallRiskScore,
    ),
    derivedDeviationType: deriveDeviationType(deviationTags),
    requiredApprovers: orderedApprovers(requiredApprovers),
    triggerReasons: [...new Set(triggerReasons)],
    recommendedControls: [...new Set(recommendedControls)],
    qaRecommendation,
  };
}

export function evaluateMachineRequests(
  rows: Record<string, string>[],
  context?: Partial<OperatorContext>,
): EvaluationRun {
  const normalizedContext = normalizeContext(context);
  const normalizedRows = rows.map((row, index) =>
    normalizeRow(row, index, normalizedContext),
  );
  const evaluatedRows = normalizedRows.map(evaluateMachineRequest);

  const counts = toPredictionCounts();
  let totalRisk = 0;
  let highestRiskScore = 0;

  for (const row of evaluatedRows) {
    counts[row.predictedDisposition] += 1;
    totalRisk += row.overallRiskScore;
    highestRiskScore = Math.max(highestRiskScore, row.overallRiskScore);
  }

  const failureRows = evaluatedRows.filter((row) => row.failureWithin24h === 1);
  const rejectCaptureRate = failureRows.length
    ? Number(
        (
          (failureRows.filter(
            (row) => row.predictedDisposition === "Likely Reject",
          ).length /
            failureRows.length) *
          100
        ).toFixed(1),
      )
    : null;
  const attentionCaptureRate = failureRows.length
    ? Number(
        (
          (failureRows.filter(
            (row) => row.predictedDisposition !== "Likely Approve",
          ).length /
            failureRows.length) *
          100
        ).toFixed(1),
      )
    : null;

  return {
    rows: evaluatedRows,
    summary: {
      totalRequests: evaluatedRows.length,
      counts,
      averageRiskScore: evaluatedRows.length
        ? Number((totalRisk / evaluatedRows.length).toFixed(1))
        : 0,
      highestRiskScore,
      historicalProxy: {
        available: failureRows.length > 0,
        failureRows: failureRows.length,
        rejectCaptureRate,
        attentionCaptureRate,
      },
    },
  };
}
