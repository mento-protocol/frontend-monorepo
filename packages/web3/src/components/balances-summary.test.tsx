// @vitest-environment jsdom
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  readBalance: vi.fn<(token: string) => Promise<bigint>>(),
}));

vi.mock("@/config/tokens", () => ({
  getTokenBySymbol: (symbol: string) => ({ address: symbol, symbol }),
  getTokenDecimals: () => 18,
  getTokenOptionsByChainId: () => ["CELO", "USDm"],
}));
vi.mock("@/features/sdk", () => ({
  getPublicClient: () => ({
    readContract: ({ address }: { address: string }) =>
      mocks.readBalance(address),
  }),
}));
vi.mock("@/features/swap/utils", () => ({
  formatBalance: (value: string) => String(BigInt(value) / 10n ** 18n),
  formatWithMaxDecimals: (value: string) => value,
}));
vi.mock("@/utils/addresses", () => ({ validateAddress: () => undefined }));
vi.mock("@/utils/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn() },
}));
vi.mock("@mento-protocol/mento-sdk", () => ({
  getTokenAddress: (_chainId: number, symbol: string) => symbol,
}));
vi.mock("@mento-protocol/ui", () => ({
  TokenIcon: ({ token }: { token: { symbol: string } }) => (
    <span>{token.symbol}</span>
  ),
}));
vi.mock("wagmi", () => ({
  useAccount: () => ({ address: "0xuser" }),
  useChainId: () => 42220,
}));

import { BalancesSummary } from "./balances-summary";

function renderSummary() {
  // The hook retries once; do not wait the usual second for it
  const client = new QueryClient({
    defaultOptions: { queries: { retryDelay: 0 } },
  });
  render(
    <QueryClientProvider client={client}>
      <BalancesSummary />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.readBalance.mockReset();
});
afterEach(cleanup);

describe("BalancesSummary", () => {
  it("shows an error when no balance could be read", async () => {
    mocks.readBalance.mockImplementation(async () => {
      throw new Error("RPC down");
    });
    renderSummary();

    expect(await screen.findByText("Error fetching balances.")).toBeTruthy();
    expect(screen.queryByText("No balances to display")).toBeNull();
  });

  it("names the tokens it could not read next to those it could", async () => {
    mocks.readBalance.mockImplementation(async (token) => {
      if (token === "USDm") throw new Error("RPC down");
      return 7n * 10n ** 18n;
    });
    renderSummary();

    expect(
      await screen.findByText("Could not load the balance of USDm."),
    ).toBeTruthy();
    expect(screen.getByText("7")).toBeTruthy();
  });

  it("does not call the wallet empty while one balance is unknown", async () => {
    mocks.readBalance.mockImplementation(async (token) => {
      if (token === "USDm") throw new Error("RPC down");
      return 0n;
    });
    renderSummary();

    expect(
      await screen.findByText("Could not load the balance of USDm."),
    ).toBeTruthy();
    expect(screen.queryByText("No balances to display")).toBeNull();
  });

  it("waits for the balances before it calls the wallet empty", async () => {
    mocks.readBalance.mockResolvedValue(0n);
    renderSummary();

    expect(screen.getByText("Loading balances...")).toBeTruthy();
    expect(await screen.findByText("No balances to display")).toBeTruthy();
  });
});
