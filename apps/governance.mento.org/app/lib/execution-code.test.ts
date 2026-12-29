import { describe, expect, it, vi } from "vitest";

vi.mock("@repo/web3", () => ({
  isValidAddress: (value: string) => /^0x[0-9a-fA-F]{40}$/.test(value),
}));

import { validateExecutionCode } from "./execution-code";

const address = "0x1111111111111111111111111111111111111111";
const code = (tx: object) =>
  JSON.stringify([{ address, value: 0, data: "0x", ...tx }]);

describe("validateExecutionCode", () => {
  it.each([
    { data: "0x" },
    { data: "0x12aBcD" },
    { value: 5 },
    { value: "1000000000000000000" },
  ])("accepts %j", (tx) => {
    expect(validateExecutionCode(code(tx))).toBeNull();
  });

  it.each(["0x12 ", " 0x12", "0x12zz", "0x1 2", "0x123", "0X12", "12", 12])(
    "refuses call data %j instead of encoding its characters",
    (data) => {
      expect(validateExecutionCode(code({ data }))).toMatch(/invalid data/);
    },
  );

  it.each(["1234567890123456789", "1.0000000000000001", "1e18", "1.5", "-1"])(
    "refuses the plain number %s, which JSON may round",
    (value) => {
      const typed = `[{"address":"${address}","value": ${value},"data":"0x"}]`;
      expect(validateExecutionCode(typed)).toMatch(/in quotes/);
    },
  );

  it("is not misled by another value inside the transaction", () => {
    const typed = `[{"note":{"value":0},"address":"${address}","value":1.0000000000000001,"data":"0x"}]`;
    expect(validateExecutionCode(typed)).toMatch(/in quotes/);
  });

  it("refuses a number whose key is written with escapes", () => {
    const typed = `[
      {"address":"${address}","value":0,"data":"0x"},
      {"address":"${address}","\\u0076alue":1.0000000000000001,"data":"0x"}
    ]`;
    expect(validateExecutionCode(typed)).toMatch(/without escapes/);
  });

  it.each(["1.5", "1 CELO", "", `1${"0".repeat(78)}`, null, true, [5], {}])(
    "refuses value %j",
    (value) => {
      expect(validateExecutionCode(code({ value }))).toMatch(/invalid value/);
    },
  );

  it("points at the transaction with the mistake", () => {
    const typed = JSON.stringify([
      { address, value: 0, data: "0x" },
      { address, value: 0, data: "0xz" },
    ]);
    expect(validateExecutionCode(typed)).toContain("Transaction #2");
  });

  it("refuses an address that is not text", () => {
    expect(validateExecutionCode(code({ address: [address] }))).toMatch(
      /invalid address/,
    );
  });

  it("refuses an entry that is not an object", () => {
    expect(validateExecutionCode("[null]")).toMatch(/missing the 'address'/);
  });
});
