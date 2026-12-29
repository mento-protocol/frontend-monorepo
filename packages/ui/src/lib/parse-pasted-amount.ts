export type PastedAmount =
  | { status: "ok"; value: string }
  | { status: "ambiguous"; readings: [string, string] }
  | { status: "invalid" };

const MAX_LENGTH = 100;

/** One dot or comma at most, so the only question is what it means. */
const SINGLE_SEPARATOR = /^(\d*)(?:[.,](\d*))?$/;

/**
 * Digits in groups of three, with the same separator throughout, then
 * optionally a different separator and decimals: `1,234,567.89`,
 * `1.234.567,89`, `1 234 567,89`, `1'234'567.89`. A tab or a line break is not
 * a separator: it stands between two spreadsheet cells.
 */
const GROUPED =
  /^([1-9]\d{0,2}(?:([.,'’ \u00a0\u2009\u202f])\d{3})(?:\2\d{3})*)(?:([.,])(\d*))?$/;

/**
 * Reads an amount that arrived as a whole, for example from the clipboard, and
 * returns it with a dot as the decimal separator and no grouping.
 *
 * `1,234` and `1.234` mean 1234 to some people and 1.234 to others. Nothing in
 * the text decides which, so they are reported as ambiguous rather than
 * guessed. Text with letters or symbols is invalid: `5K` is not 5.
 */
export function parsePastedAmount(text: string): PastedAmount {
  // Longer than any amount: do not spend time on it
  if (text.length > MAX_LENGTH) return { status: "invalid" };
  const amount = text.trim();

  const single = SINGLE_SEPARATOR.exec(amount);
  if (single) {
    const [, whole = "", decimals = ""] = single;
    if (whole === "" && decimals === "") return { status: "invalid" };

    const hasSeparator = /[.,]/.test(amount);
    if (!hasSeparator) return { status: "ok", value: amount };

    if (/^[1-9]\d{0,2}$/.test(whole) && decimals.length === 3) {
      return {
        status: "ambiguous",
        readings: [`${whole}${decimals}`, `${whole}.${decimals}`],
      };
    }
    return { status: "ok", value: `${whole}.${decimals}` };
  }

  const grouped = GROUPED.exec(amount);
  if (grouped) {
    const [, whole = "", groupSeparator, decimalSeparator, decimals] = grouped;
    // The separator between groups cannot also be the decimal separator.
    if (groupSeparator === decimalSeparator) return { status: "invalid" };

    const digits = whole.replace(/\D/g, "");
    return {
      status: "ok",
      value: decimals ? `${digits}.${decimals}` : digits,
    };
  }

  return { status: "invalid" };
}
