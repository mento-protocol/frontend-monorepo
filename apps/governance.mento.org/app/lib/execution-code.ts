import { isValidAddress } from "@repo/web3";
import { type Hex, maxUint256 } from "viem";

/** Whole bytes only: an odd digit would silently shift or pad the call data. */
const CALL_DATA = /^0x(?:[0-9a-fA-F]{2})*$/;
/** Numbers as typed after `"value":`, before JSON.parse rounds them. */
const TYPED_NUMBERS = /"value"\s*:\s*(-?\d[^\s,}\]]*)/g;
/** 15 digits always survive the conversion to a JavaScript number. */
const EXACT_NUMBER = /^\d{1,15}$/;
const WHOLE_NUMBER = /^(?:\d+|0x[0-9a-fA-F]+)$/;

export function isCallData(data: unknown): data is Hex {
  return typeof data === "string" && CALL_DATA.test(data);
}

/**
 * Checks the JSON an author typed. What passes here is sent to the governor
 * unchanged, so anything that would need converting is refused instead.
 */
export function validateExecutionCode(code: string): string | null {
  // Check if code is empty or only whitespace
  if (!code || code.trim() === "") {
    return "Execution code is required";
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(code);
  } catch {
    return "Invalid JSON format. Please check your syntax.";
  }

  if (!Array.isArray(parsed)) {
    return "Execution code must be a JSON array";
  }

  if (parsed.length === 0) {
    return "Execution code must contain at least one transaction";
  }

  // Look at the text, not at the parsed value, which may already be rounded
  const typedNumbers = Array.from(
    code.matchAll(TYPED_NUMBERS),
    ([, typed = ""]) => typed,
  );
  const inexact = typedNumbers.find((typed) => !EXACT_NUMBER.test(typed));
  if (inexact !== undefined) {
    return `The value ${inexact} is not a whole number of at most 15 digits. Put a larger one in quotes: "value": "1000000000000000000"`;
  }

  // A key written with escapes hides its number from the check above
  const numericValues = parsed.filter((tx) => typeof tx?.value === "number");
  if (numericValues.length > typedNumbers.length) {
    return `Write every "value" key without escapes`;
  }

  for (const [index, tx] of parsed.entries()) {
    const name = `Transaction #${index + 1}`;

    if (!tx?.address) return `${name} is missing the 'address' property`;
    if (typeof tx.value === "undefined") {
      return `${name} is missing the 'value' property`;
    }
    if (!tx.data) return `${name} is missing the 'data' property`;

    if (typeof tx.address !== "string" || !isValidAddress(tx.address)) {
      return `${name} has invalid address format. Must be a valid Ethereum address`;
    }

    if (
      typeof tx.value === "number"
        ? !EXACT_NUMBER.test(String(tx.value))
        : typeof tx.value !== "string" ||
          !WHOLE_NUMBER.test(tx.value) ||
          BigInt(tx.value) > maxUint256
    ) {
      return `${name} has an invalid value. Must be a whole number in wei`;
    }

    if (!isCallData(tx.data)) {
      return `${name} has invalid data format. Must be 0x followed by whole bytes in hex, without spaces`;
    }
  }

  return null;
}
