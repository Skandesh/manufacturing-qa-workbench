import { NextResponse } from "next/server";

import { evaluateMachineRequests, type OperatorContext } from "@/lib/approval-engine";
import { parseCsv } from "@/lib/csv";

interface EvaluateRequestBody {
  csvText?: string;
  context?: Partial<OperatorContext>;
  maxRows?: number;
  includeRows?: boolean;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as EvaluateRequestBody;
    const csvText = body.csvText?.trim();

    if (!csvText) {
      return NextResponse.json({ error: "csvText is required" }, { status: 400 });
    }

    let rows = parseCsv(csvText);
    if (body.maxRows && body.maxRows > 0) {
      rows = rows.slice(0, body.maxRows);
    }

    const evaluation = evaluateMachineRequests(rows, body.context);
    const previewRows = [...evaluation.rows]
      .sort((left, right) => right.overallRiskScore - left.overallRiskScore)
      .slice(0, 100);

    return NextResponse.json({
      summary: evaluation.summary,
      previewRows,
      rows: body.includeRows ? evaluation.rows : undefined,
      evaluatedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Failed to evaluate manufacturing QA CSV:", error);
    return NextResponse.json(
      { error: "Failed to evaluate manufacturing QA CSV" },
      { status: 500 },
    );
  }
}
