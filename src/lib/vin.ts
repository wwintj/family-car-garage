/**
 * Offline VIN structure analysis (ISO 3779 / ISO 3780).
 *
 * This only checks the structure of a 17-character VIN. It never infers the
 * manufacturer, model or configuration: the WMI is shown as-is and model year
 * candidates are listed without picking one.
 */

export const VIN_LENGTH = 17;
export const VIN_PATTERN = /^[A-HJ-NPR-Z0-9]{17}$/;

const TRANSLITERATION: Record<string, number> = {
  A: 1,
  B: 2,
  C: 3,
  D: 4,
  E: 5,
  F: 6,
  G: 7,
  H: 8,
  J: 1,
  K: 2,
  L: 3,
  M: 4,
  N: 5,
  P: 7,
  R: 9,
  S: 2,
  T: 3,
  U: 4,
  V: 5,
  W: 6,
  X: 7,
  Y: 8,
  Z: 9,
};

const WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2] as const;

// Position 10 model year codes. The cycle repeats every 30 years.
const MODEL_YEAR_CODES = "ABCDEFGHJKLMNPRSTVWXY123456789";
const MODEL_YEAR_CYCLE_START = 1980;
const MODEL_YEAR_CYCLE_LENGTH = 30;

export type VinRegion =
  "AFRICA" | "ASIA" | "EUROPE" | "NORTH_AMERICA" | "OCEANIA" | "SOUTH_AMERICA";

export const VIN_REGION_LABELS: Record<VinRegion, string> = {
  AFRICA: "非洲",
  ASIA: "亚洲",
  EUROPE: "欧洲",
  NORTH_AMERICA: "北美洲",
  OCEANIA: "大洋洲",
  SOUTH_AMERICA: "南美洲",
};

export type VinCheckDigitStatus = "VALID" | "MISMATCH";

export type VinStructureIssue =
  "EMPTY" | "WRONG_LENGTH" | "FORBIDDEN_LETTER" | "INVALID_CHARACTER";

export type VinAnalysis =
  | {
      valid: false;
      normalized: string;
      issue: VinStructureIssue;
    }
  | {
      valid: true;
      normalized: string;
      wmi: string;
      vds: string;
      vis: string;
      region: VinRegion | null;
      checkDigit: {
        status: VinCheckDigitStatus;
        expected: string;
        actual: string;
      };
      modelYearCandidates: number[];
      modelYearConflict: boolean;
    };

export function normalizeVin(value: string): string {
  return value.replace(/[\s-]+/g, "").toUpperCase();
}

export function calculateVinCheckDigit(vin: string): string {
  let sum = 0;

  for (let index = 0; index < VIN_LENGTH; index += 1) {
    const character = vin[index] ?? "";
    const value = /\d/.test(character)
      ? Number(character)
      : TRANSLITERATION[character];

    if (value === undefined) {
      throw new RangeError("VIN contains an invalid character");
    }

    sum += value * WEIGHTS[index]!;
  }

  const remainder = sum % 11;
  return remainder === 10 ? "X" : String(remainder);
}

export function getVinRegion(firstCharacter: string): VinRegion | null {
  if (/^[A-H]$/.test(firstCharacter)) return "AFRICA";
  if (/^[J-R]$/.test(firstCharacter)) return "ASIA";
  if (/^[S-Z]$/.test(firstCharacter)) return "EUROPE";
  if (/^[1-5]$/.test(firstCharacter)) return "NORTH_AMERICA";
  if (/^[6-7]$/.test(firstCharacter)) return "OCEANIA";
  if (/^[8-9]$/.test(firstCharacter)) return "SOUTH_AMERICA";
  return null;
}

export function getVinModelYearCandidates(
  code: string,
  maxYear: number,
): number[] {
  const offset = MODEL_YEAR_CODES.indexOf(code);

  if (offset < 0) {
    return [];
  }

  const years: number[] = [];

  for (
    let year = MODEL_YEAR_CYCLE_START + offset;
    year <= maxYear;
    year += MODEL_YEAR_CYCLE_LENGTH
  ) {
    years.push(year);
  }

  return years;
}

export function analyzeVin(
  value: string,
  options: { modelYear?: number | null; now?: Date } = {},
): VinAnalysis {
  const normalized = normalizeVin(value);

  if (!normalized) {
    return { valid: false, normalized, issue: "EMPTY" };
  }

  if (normalized.length !== VIN_LENGTH) {
    return { valid: false, normalized, issue: "WRONG_LENGTH" };
  }

  if (/[IOQ]/.test(normalized)) {
    return { valid: false, normalized, issue: "FORBIDDEN_LETTER" };
  }

  if (!VIN_PATTERN.test(normalized)) {
    return { valid: false, normalized, issue: "INVALID_CHARACTER" };
  }

  const expected = calculateVinCheckDigit(normalized);
  const actual = normalized[8]!;
  const maxYear = (options.now ?? new Date()).getUTCFullYear() + 1;
  const modelYearCandidates = getVinModelYearCandidates(
    normalized[9]!,
    maxYear,
  );
  const modelYear = options.modelYear ?? null;

  return {
    valid: true,
    normalized,
    wmi: normalized.slice(0, 3),
    vds: normalized.slice(3, 9),
    vis: normalized.slice(9),
    region: getVinRegion(normalized[0]!),
    checkDigit: {
      status: expected === actual ? "VALID" : "MISMATCH",
      expected,
      actual,
    },
    modelYearCandidates,
    modelYearConflict:
      modelYear !== null &&
      modelYearCandidates.length > 0 &&
      !modelYearCandidates.includes(modelYear),
  };
}

export const VIN_ISSUE_MESSAGES: Record<VinStructureIssue, string> = {
  EMPTY: "VIN 为空",
  WRONG_LENGTH: "VIN 必须是 17 位",
  FORBIDDEN_LETTER: "VIN 不能包含字母 I、O、Q",
  INVALID_CHARACTER: "VIN 只能包含数字和大写字母",
};

/** Short human-readable notes for the UI. Never claims make or model. */
export function describeVinAnalysis(analysis: VinAnalysis): string[] {
  if (!analysis.valid) {
    return [VIN_ISSUE_MESSAGES[analysis.issue]];
  }

  const notes: string[] = [];

  notes.push(
    analysis.checkDigit.status === "VALID"
      ? "第 9 位校验位正确"
      : `第 9 位校验位与计算值 ${analysis.checkDigit.expected} 不一致（北美、中国车辆要求校验位，部分欧洲车辆不使用，请核对）`,
  );

  if (analysis.modelYearCandidates.length > 0) {
    notes.push(
      `第 10 位年款代码可能对应 ${analysis.modelYearCandidates.join(" 或 ")} 年（并非所有市场都使用年款代码）`,
    );
  }

  if (analysis.modelYearConflict) {
    notes.push("填写的年份与年款代码候选不一致，请核对");
  }

  return notes;
}
