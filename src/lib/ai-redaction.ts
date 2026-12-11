/**
 * Masks identifiers that should not leave the server by default before text is
 * sent to an external model: VIN-like strings, Chinese licence plates and
 * mainland mobile numbers. The rules lean towards masking too much.
 */
export type RedactionResult = {
  text: string;
  count: number;
  kinds: Array<"VIN" | "PLATE" | "PHONE">;
};

// 17 VIN characters (no I/O/Q) containing at least one digit and one letter.
const VIN_PATTERN =
  /(?<![A-Z0-9])(?=[A-HJ-NPR-Z0-9]{17}(?![A-Z0-9]))(?=[A-HJ-NPR-Z0-9]*\d)(?=[A-HJ-NPR-Z0-9]*[A-HJ-NPR-Z])[A-HJ-NPR-Z0-9]{17}/giu;

// Province character + letter + optional separator + 5 or 6 characters
// (6 for new-energy plates).
const PLATE_PATTERN =
  /[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼使领][A-HJ-NP-Z][·•\s-]?[A-HJ-NP-Z0-9]{4,5}[A-HJ-NP-Z0-9挂学警港澳]/gu;

const PHONE_PATTERN =
  /(?<!\d)(?:\+?86[\s-]?)?1[3-9]\d(?:[\s-]?\d{4}){2}(?!\d)/gu;

export function redactSensitiveText(input: string): RedactionResult {
  const kinds = new Set<RedactionResult["kinds"][number]>();
  let count = 0;

  const replace = (
    text: string,
    pattern: RegExp,
    kind: RedactionResult["kinds"][number],
    label: string,
  ) =>
    text.replace(pattern, () => {
      count += 1;
      kinds.add(kind);
      return label;
    });

  let text = replace(input, VIN_PATTERN, "VIN", "[VIN已遮蔽]");
  text = replace(text, PLATE_PATTERN, "PLATE", "[车牌已遮蔽]");
  text = replace(text, PHONE_PATTERN, "PHONE", "[手机号已遮蔽]");

  return { text, count, kinds: [...kinds] };
}
