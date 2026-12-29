// @vitest-environment jsdom
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ unknown: false, error: false }));
const balance = (symbol: string) => ({ symbol, formatted: "0", value: 0n });

vi.mock("@/features/tokens", () => ({
  useAddTokens: () => ({}),
  useTokens: () => ({
    mentoBalance: balance("MENTO"),
    veMentoBalance: balance("veMENTO"),
    isBalanceUnknown: mocks.unknown,
    isBalanceError: mocks.error,
  }),
}));
vi.mock("@/utils/numbers", () => ({
  NumbersService: { parseNumericValue: (value: string) => value },
}));
vi.mock("@mento-protocol/ui", () => ({ IconMento: () => null }));

import { BalancesSummaryMento } from "./balances-summary-mento";

afterEach(cleanup);

describe("BalancesSummaryMento", () => {
  it.each([
    [{ unknown: true, error: false }, "Loading..."],
    [{ unknown: true, error: true }, "Unavailable"],
    [{ unknown: false, error: false }, "0"],
  ])("shows %j as %s", (state, text) => {
    Object.assign(mocks, state);
    render(<BalancesSummaryMento />);
    expect(screen.getAllByText(text)).toHaveLength(2);
    // The rows also add the token to the wallet, which needs no balance
    expect(screen.getByText("MENTO")).toBeTruthy();
  });
});
