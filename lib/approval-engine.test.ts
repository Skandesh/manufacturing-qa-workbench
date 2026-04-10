import { describe, expect, it } from "vitest";

import {
  DEFAULT_OPERATOR_CONTEXT,
  evaluateMachineRequest,
  evaluateMachineRequests,
} from "./approval-engine";

describe("evaluateMachineRequest", () => {
  it("approves clean telemetry inside the SOP bands", () => {
    const result = evaluateMachineRequest({
      requestId: "REQ-00001",
      timestamp: "2026-04-10T10:00:00Z",
      machineId: "1",
      machineType: "CNC",
      vibrationRms: 1.1,
      temperatureMotor: 52,
      currentPhaseAvg: 6,
      pressureLevel: 50,
      rpm: 900,
      operatingMode: "normal",
      hoursSinceMaintenance: 120,
      ambientTemp: 14,
      rulHours: 48,
      estimatedRepairCost: 0,
      failureWithin24h: 1,
      failureType: "bearing",
      ...DEFAULT_OPERATOR_CONTEXT,
    });

    expect(result.predictedDisposition).toBe("Likely Approve");
    expect(result.triggerReasons).toEqual([
      "All monitored parameters are within the proxy SOP bands.",
    ]);
  });

  it("rejects critical stacked process deviations", () => {
    const result = evaluateMachineRequest({
      requestId: "REQ-00002",
      timestamp: "2026-04-10T10:05:00Z",
      machineId: "2",
      machineType: "Compressor",
      vibrationRms: 4.8,
      temperatureMotor: 82,
      currentPhaseAvg: 21,
      pressureLevel: 146,
      rpm: 1800,
      operatingMode: "peak",
      hoursSinceMaintenance: 520,
      ambientTemp: 17,
      rulHours: 8,
      estimatedRepairCost: 7200,
      failureWithin24h: 0,
      failureType: "none",
      ...DEFAULT_OPERATOR_CONTEXT,
    });

    expect(result.predictedDisposition).toBe("Likely Reject");
    expect(result.requiredApprovers).toContain("Engineering");
    expect(result.requiredApprovers).toContain("QR Reviewer");
    expect(result.overallRiskScore).toBeGreaterThanOrEqual(70);
  });
});

describe("evaluateMachineRequests", () => {
  it("keeps historical proxy labels out of the prediction logic", () => {
    const csvRows = [
      {
        timestamp: "2026-04-10 10:00:00",
        machine_id: "1",
        machine_type: "CNC",
        vibration_rms: "1.0",
        temperature_motor: "50",
        current_phase_avg: "5.5",
        pressure_level: "45",
        rpm: "880",
        operating_mode: "normal",
        hours_since_maintenance: "90",
        ambient_temp: "13",
        rul_hours: "55",
        failure_within_24h: "1",
        failure_type: "motor_overheat",
        estimated_repair_cost: "0",
      },
      {
        timestamp: "2026-04-10 10:10:00",
        machine_id: "2",
        machine_type: "Pump",
        vibration_rms: "4.5",
        temperature_motor: "84",
        current_phase_avg: "19",
        pressure_level: "143",
        rpm: "1750",
        operating_mode: "peak",
        hours_since_maintenance: "500",
        ambient_temp: "16",
        rul_hours: "10",
        failure_within_24h: "0",
        failure_type: "none",
        estimated_repair_cost: "6300",
      },
    ];

    const result = evaluateMachineRequests(csvRows, DEFAULT_OPERATOR_CONTEXT);

    expect(result.summary.totalRequests).toBe(2);
    expect(result.summary.historicalProxy.available).toBe(true);
    expect(result.rows[0].predictedDisposition).toBe("Likely Approve");
    expect(result.rows[1].predictedDisposition).toBe("Likely Reject");
  });
});
