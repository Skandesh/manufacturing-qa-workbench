import Papa from "papaparse";

export function parseCsv(csvText: string): Record<string, string>[] {
  const result = Papa.parse<Record<string, string>>(csvText, {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (header) => header.trim(),
    dynamicTyping: false,
  });

  if (result.errors.length > 0) {
    const criticalErrors = result.errors.filter(
      (error) => error.type === "FieldMismatch" || error.type === "Quotes"
    );

    if (criticalErrors.length > 0) {
      throw new Error(
        `CSV parsing failed: ${criticalErrors.map((error) => error.message).join(", ")}`
      );
    }
  }

  return (result.data as Record<string, string>[]).map((row) => {
    const cleanedRow: Record<string, string> = {};

    for (const [key, value] of Object.entries(row)) {
      cleanedRow[key] = typeof value === "string" ? value.trim() : String(value ?? "");
    }

    return cleanedRow;
  });
}

export function unparseCsv<T extends object>(data: T[]): string {
  return Papa.unparse(data as Record<string, unknown>[], {
    header: true,
    skipEmptyLines: true,
  });
}
