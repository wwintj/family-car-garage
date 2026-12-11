import { Prisma } from "@/generated/prisma/client";
import { BUSINESS_UTC_OFFSET_MINUTES } from "@/lib/business-time";

const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;

export const MILLION = new Decimal(1_000_000);
/** Fixed overhead for the system prompt and message framing. */
export const PROMPT_OVERHEAD_TOKENS = 200;
/** Reservations older than this are treated as abandoned and released. */
export const STALE_RESERVATION_MS = 10 * 60 * 1000;

export type ModelPricing = {
  inputPricePerMillion: Decimal | null;
  outputPricePerMillion: Decimal | null;
  priceCurrency: string;
  maxOutputTokens: number;
};

export type QuotaSettings = {
  monthlyBudget: Decimal | null;
  budgetCurrency: string;
  perUserMonthlyRequestLimit: number | null;
  maxConcurrentPerUser: number;
};

export type QuotaState = {
  userActiveRequests: number;
  userMonthRequests: number;
  /** Settled cost of succeeded requests this month, in the budget currency. */
  settledCost: Decimal;
  /** Reserved cost of in-flight requests this month, in the budget currency. */
  reservedCost: Decimal;
};

export type QuotaDecision =
  | {
      ok: true;
      reservedCost: Decimal | null;
      currency: string;
      costKnown: boolean;
    }
  | {
      ok: false;
      code:
        | "CONCURRENCY_LIMIT"
        | "USER_QUOTA_EXCEEDED"
        | "BUDGET_PRICE_UNKNOWN"
        | "BUDGET_EXCEEDED";
    };

export function hasKnownPrice(model: ModelPricing): boolean {
  return (
    model.inputPricePerMillion !== null && model.outputPricePerMillion !== null
  );
}

/**
 * Conservative upper estimate of input tokens: one token per character
 * (Chinese text is close to this; English is far below), plus overhead.
 */
export function estimateInputTokens(texts: readonly string[]): number {
  const characters = texts.reduce(
    (sum, text) => sum + Array.from(text).length,
    0,
  );

  return characters + PROMPT_OVERHEAD_TOKENS;
}

export function calculateCost(
  model: ModelPricing,
  inputTokens: number,
  outputTokens: number,
): Decimal | null {
  if (!hasKnownPrice(model)) {
    return null;
  }

  return model
    .inputPricePerMillion!.mul(inputTokens)
    .add(model.outputPricePerMillion!.mul(outputTokens))
    .div(MILLION)
    .toDecimalPlaces(6, Decimal.ROUND_UP);
}

export function decideReservation(
  settings: QuotaSettings,
  state: QuotaState,
  model: ModelPricing,
  inputTokenEstimate: number,
): QuotaDecision {
  if (state.userActiveRequests >= settings.maxConcurrentPerUser) {
    return { ok: false, code: "CONCURRENCY_LIMIT" };
  }

  if (
    settings.perUserMonthlyRequestLimit !== null &&
    state.userMonthRequests >= settings.perUserMonthlyRequestLimit
  ) {
    return { ok: false, code: "USER_QUOTA_EXCEEDED" };
  }

  const maxCost = calculateCost(
    model,
    inputTokenEstimate,
    model.maxOutputTokens,
  );

  if (settings.monthlyBudget === null) {
    return {
      ok: true,
      reservedCost: maxCost,
      currency: model.priceCurrency,
      costKnown: maxCost !== null,
    };
  }

  // A budget can only be enforced with a known price in the same currency;
  // otherwise refuse instead of pretending the budget is exact.
  if (maxCost === null || model.priceCurrency !== settings.budgetCurrency) {
    return { ok: false, code: "BUDGET_PRICE_UNKNOWN" };
  }

  const projected = state.settledCost.add(state.reservedCost).add(maxCost);

  if (projected.greaterThan(settings.monthlyBudget)) {
    return { ok: false, code: "BUDGET_EXCEEDED" };
  }

  return {
    ok: true,
    reservedCost: maxCost,
    currency: model.priceCurrency,
    costKnown: true,
  };
}

/** Business month (Asia/Shanghai) as YYYY-MM. */
export function businessMonth(date: Date): string {
  const shifted = new Date(
    date.getTime() + BUSINESS_UTC_OFFSET_MINUTES * 60 * 1000,
  );

  return shifted.toISOString().slice(0, 7);
}
