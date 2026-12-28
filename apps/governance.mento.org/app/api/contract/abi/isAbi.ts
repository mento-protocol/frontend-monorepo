import type { Abi } from "viem";

// Server-side ABI validation function (kept local: the @repo/web3 barrel pulls in client-only code)
export function isAbi(abi: unknown): abi is Abi {
  return (
    Array.isArray(abi) &&
    abi.every((item) => {
      return (
        typeof item === "object" &&
        item !== null &&
        "type" in item &&
        typeof (item as { type: string }).type === "string"
      );
    })
  );
}
