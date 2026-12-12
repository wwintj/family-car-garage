/**
 * Exact decimal arithmetic for stock and money, on scaled BigInt integers.
 * No floating point anywhere: quantities have 3 decimals, money 2, unit
 * costs and conversion factors 4. Pure; shared by server and client.
 */

const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);
const TEN = BigInt(10);

export const QUANTITY_SCALE = 3;
export const MONEY_SCALE = 2;
export const COST_SCALE = 4;
export const FACTOR_SCALE = 4;

/** Largest values the database columns hold (DECIMAL(12,3) / (12,2)). */
export const MAX_QUANTITY = "999999999.999";
export const MAX_MONEY = "9999999999.99";

const DECIMAL_PATTERN = /^-?\d+(\.\d+)?$/;

export class DecimalFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DecimalFormatError";
  }
}

/** "12.5" at scale 3 -> BigInt(12500). Refuses more decimals than the scale allows. */
export function toUnits(value: string, scale: number): bigint {
  const text = value.trim();

  if (!DECIMAL_PATTERN.test(text)) {
    throw new DecimalFormatError(`不是有效的数字：${value}`);
  }

  const negative = text.startsWith("-");
  const [whole, fraction = ""] = (negative ? text.slice(1) : text).split(".");
  const trimmedFraction = fraction.replace(/0+$/, "");

  if (trimmedFraction.length > scale) {
    throw new DecimalFormatError(`最多 ${scale} 位小数：${value}`);
  }

  const units =
    BigInt(whole!) * TEN ** BigInt(scale) +
    BigInt(trimmedFraction.padEnd(scale, "0") || "0");

  return negative ? -units : units;
}

/** BigInt(12500) at scale 3 -> "12.500". */
export function fromUnits(units: bigint, scale: number): string {
  const negative = units < ZERO;
  const absolute = negative ? -units : units;
  const base = TEN ** BigInt(scale);
  const whole = absolute / base;
  const fraction = (absolute % base).toString().padStart(scale, "0");
  const text = scale > 0 ? `${whole}.${fraction}` : `${whole}`;

  return negative && absolute !== ZERO ? `-${text}` : text;
}

/** Re-expresses a value at another scale; refuses to lose digits. */
export function normalizeDecimal(value: string, scale: number): string {
  return fromUnits(toUnits(value, scale), scale);
}

export function compareDecimal(
  left: string,
  right: string,
  scale: number,
): number {
  const a = toUnits(left, scale);
  const b = toUnits(right, scale);
  return a === b ? 0 : a < b ? -1 : 1;
}

export function addDecimal(left: string, right: string, scale: number) {
  return fromUnits(toUnits(left, scale) + toUnits(right, scale), scale);
}

export function subtractDecimal(left: string, right: string, scale: number) {
  return fromUnits(toUnits(left, scale) - toUnits(right, scale), scale);
}

/** Half-up division of non-negative integers (round half away from zero). */
function divideHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator === ZERO) throw new RangeError("division by zero");
  const negative = numerator < ZERO !== denominator < ZERO;
  const n = numerator < ZERO ? -numerator : numerator;
  const d = denominator < ZERO ? -denominator : denominator;
  const quotient = (n * TWO + d) / (d * TWO);
  return negative ? -quotient : quotient;
}

/**
 * Stock quantity of a purchase line: purchase quantity x units per purchase
 * unit. The result must fit in 3 decimals exactly; quantities are never
 * rounded (a factor typo should be noticed, not hidden).
 */
export function stockQuantityOf(
  purchaseQuantity: string,
  unitsPerPurchaseUnit: string,
): string {
  const product =
    toUnits(purchaseQuantity, QUANTITY_SCALE) *
    toUnits(unitsPerPurchaseUnit, FACTOR_SCALE);
  const divisor = TEN ** BigInt(FACTOR_SCALE);

  if (product % divisor !== ZERO) {
    throw new DecimalFormatError("换算后的库存数量超过 3 位小数");
  }

  return fromUnits(product / divisor, QUANTITY_SCALE);
}

export type CostLine = { lineTotal: string; stockQuantity: string };

/**
 * Splits the shipping fee over the lines in proportion to their price (equal
 * shares when every line is free), in whole cents that add up exactly
 * (largest remainder), then returns each line's landed unit cost, rounded
 * half-up to 4 decimals.
 */
export function landedUnitCosts(
  lines: readonly CostLine[],
  shippingFee: string | null,
): { shippingShare: string; unitCost: string }[] {
  if (lines.length === 0) return [];

  const totals = lines.map((line) => toUnits(line.lineTotal, MONEY_SCALE));
  const shipping =
    shippingFee === null ? ZERO : toUnits(shippingFee, MONEY_SCALE);
  const sum = totals.reduce((total, value) => total + value, ZERO);
  const weights = sum === ZERO ? totals.map(() => ONE) : totals;
  const weightSum = weights.reduce((total, value) => total + value, ZERO);

  const shares = weights.map((weight) => (shipping * weight) / weightSum);
  let remaining =
    shipping - shares.reduce((total, value) => total + value, ZERO);
  const byRemainder = weights
    .map((weight, index) => ({
      index,
      remainder: (shipping * weight) % weightSum,
    }))
    .sort((left, right) =>
      left.remainder === right.remainder
        ? left.index - right.index
        : left.remainder > right.remainder
          ? -1
          : 1,
    );

  for (const { index } of byRemainder) {
    if (remaining === ZERO) break;
    shares[index]! += ONE;
    remaining -= ONE;
  }

  return lines.map((line, index) => {
    const quantity = toUnits(line.stockQuantity, QUANTITY_SCALE);
    const landedCents = totals[index]! + shares[index]!;
    // cents (scale 2) / quantity (scale 3) -> cost at scale 4:
    // landed * 10^(4 - 2 + 3) / quantity
    const unitCost = divideHalfUp(
      landedCents * TEN ** BigInt(COST_SCALE - MONEY_SCALE + QUANTITY_SCALE),
      quantity,
    );

    return {
      shippingShare: fromUnits(shares[index]!, MONEY_SCALE),
      unitCost: fromUnits(unitCost, COST_SCALE),
    };
  });
}

export type StockBatch = { id: string; onHand: string };
export type Allocation = { batchId: string; quantity: string };

/**
 * First-in-first-out allocation over batches already in FIFO order. Empty
 * batches are skipped. Returns null when the stock is not enough: the
 * caller refuses the whole operation (no partial issue, no negative stock).
 */
export function allocateFifo(
  batches: readonly StockBatch[],
  quantity: string,
): Allocation[] | null {
  let needed = toUnits(quantity, QUANTITY_SCALE);
  if (needed <= ZERO) return null;

  const allocations: Allocation[] = [];

  for (const batch of batches) {
    if (needed === ZERO) break;
    const available = toUnits(batch.onHand, QUANTITY_SCALE);
    if (available <= ZERO) continue;

    const take = available < needed ? available : needed;
    allocations.push({
      batchId: batch.id,
      quantity: fromUnits(take, QUANTITY_SCALE),
    });
    needed -= take;
  }

  return needed === ZERO ? allocations : null;
}

/** Sum of quantities (scale 3). */
export function sumQuantities(values: readonly string[]): string {
  return fromUnits(
    values.reduce(
      (total, value) => total + toUnits(value, QUANTITY_SCALE),
      ZERO,
    ),
    QUANTITY_SCALE,
  );
}

/** Value of stock: quantity x unit cost, rounded half-up to cents. */
export function stockValue(quantity: string, unitCost: string): string {
  const product =
    toUnits(quantity, QUANTITY_SCALE) * toUnits(unitCost, COST_SCALE);
  return fromUnits(
    divideHalfUp(
      product,
      TEN ** BigInt(QUANTITY_SCALE + COST_SCALE - MONEY_SCALE),
    ),
    MONEY_SCALE,
  );
}

/** Display form: trailing zeros removed ("4.000" -> "4", "0.250" -> "0.25"). */
export function formatQuantity(value: string): string {
  const normalized = normalizeDecimal(value, QUANTITY_SCALE);
  return normalized.replace(/\.?0+$/, "");
}

/**
 * Product links are stored, never fetched. Only plain http(s) URLs without
 * credentials are accepted, so a stored link cannot be a script or file URL.
 */
export function isSafeProductUrl(value: string): boolean {
  if (value.length > 2048) return false;

  try {
    const url = new URL(value);
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      url.username === "" &&
      url.password === "" &&
      url.hostname.length > 0
    );
  } catch {
    return false;
  }
}
