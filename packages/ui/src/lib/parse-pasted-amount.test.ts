import { describe, expect, it } from "vitest";

import { parsePastedAmount } from "./parse-pasted-amount.js";

describe("parsePastedAmount", () => {
  it.each([
    // No separator, or one that can only be the decimal separator
    ["1234", "1234"],
    ["12,5", "12.5"],
    ["12.5", "12.5"],
    ["0,123", "0.123"],
    ["0.123", "0.123"],
    ["1234,567", "1234.567"],
    ["1.2345", "1.2345"],
    [",5", ".5"],
    [".123", ".123"],
    // Both separators: the last one is the decimal separator
    ["1,234.56", "1234.56"],
    ["1.234,56", "1234.56"],
    ["1,234.567", "1234.567"],
    ["1.234,567", "1234.567"],
    ["12,345,678.9", "12345678.9"],
    // A repeated separator can only group thousands
    ["1,234,567", "1234567"],
    ["1.234.567", "1234567"],
    // Spaces and apostrophes can only group thousands
    ["1 234", "1234"],
    ["1\u00a0234,56", "1234.56"],
    ["1\u202f234\u202f567,89", "1234567.89"],
    ["1'234.56", "1234.56"],
    ["1’234", "1234"],
    ["  42.5 ", "42.5"],
  ])("reads %s as %s", (text, value) => {
    expect(parsePastedAmount(text)).toEqual({ status: "ok", value });
  });

  it.each([
    ["1,234", ["1234", "1.234"]],
    ["1.234", ["1234", "1.234"]],
    ["12,500", ["12500", "12.500"]],
    ["999.000", ["999000", "999.000"]],
  ])("does not guess what %s means", (text, readings) => {
    expect(parsePastedAmount(text)).toEqual({ status: "ambiguous", readings });
  });

  it.each([
    "",
    " ",
    ".",
    "1,2,3",
    "1,23,456",
    "0,123,456",
    "1,234,56",
    "1,234.567.890",
    "1.234,567,890",
    "1 234 56",
    "1,234 USDm",
    "$1,234.56",
    "5K",
    "1.5M",
    "1e18",
    "-5",
    "0x10",
    "10%",
    "1".repeat(101),
    "1\t234",
    "100\n200",
  ])("refuses %s", (text) => {
    expect(parsePastedAmount(text)).toEqual({ status: "invalid" });
  });
});
