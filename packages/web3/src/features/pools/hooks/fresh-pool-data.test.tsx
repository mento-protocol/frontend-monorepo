// @vitest-environment jsdom
import React from "react";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { PoolService, PoolType } from "@mento-protocol/mento-sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PoolDisplay } from "../types";

const mocks = vi.hoisted(() => ({
  getMentoSdk: vi.fn(),
  getPublicClient: vi.fn(),
}));

vi.mock("@/features/sdk", () => ({
  getMentoSdk: mocks.getMentoSdk,
  getPublicClient: mocks.getPublicClient,
}));
vi.mock("@/config/tokens", () => ({
  getTokenByAddress: (address: string) => ({
    symbol: address,
    name: address,
    decimals: 18,
  }),
}));
vi.mock("wagmi", () => ({ useChainId: () => 42220 }));

import { fetchPoolsList } from "./use-pools-list";
import { useUserPosition } from "./use-user-position";

const ONE = 10n ** 18n;
const POOL = "0x0000000000000000000000000000000000000001";
const discoveredPool = {
  poolAddr: POOL,
  poolType: PoolType.FPMM,
  factoryAddr: "0x0000000000000000000000000000000000000009",
  token0: "0x0000000000000000000000000000000000000002",
  token1: "0x0000000000000000000000000000000000000003",
};

/** The pool contract, whose state the tests change between two reads. */
const chain = { reserve: 0n, totalSupply: 0n };

function read(functionName: string): unknown {
  switch (functionName) {
    case "getReserves":
      return [chain.reserve, chain.reserve, 0n];
    case "totalSupply":
      return chain.totalSupply;
    case "decimals0":
    case "decimals1":
      return ONE;
    case "getRebalancingState":
      return [1n, 1n, 1n, 1n, false, 500, 0n];
    case "liquidityStrategy":
      return false;
    default:
      return 10n;
  }
}

beforeEach(() => {
  chain.reserve = 100n * ONE;
  chain.totalSupply = 100n * ONE;

  const publicClient = {
    getBlockNumber: async () => 1n,
    readContract: async ({ functionName }: { functionName: string }) =>
      read(functionName),
    multicall: async ({
      contracts,
    }: {
      contracts: Array<{ functionName: string }>;
    }) =>
      contracts.map(({ functionName }) => ({
        status: "success",
        result: read(functionName),
      })),
  };
  mocks.getPublicClient.mockReturnValue(publicClient);

  // The app's shared instance: the real service, one for the whole tab
  const pools = new PoolService(publicClient as never, 42220);

  pools.getPools = async () => [discoveredPool];
  mocks.getMentoSdk.mockResolvedValue({
    pools,
    routes: { findRoute: vi.fn() },
    liquidity: {
      getLPTokenBalance: async () => ({ totalSupply: chain.totalSupply }),
    },
  });
});
afterEach(cleanup);

describe("pool data after the chain has moved on", () => {
  it("lists the current reserves on every fetch", async () => {
    const queryClient = new QueryClient();
    const [before] = await fetchPoolsList(42220, queryClient);
    expect(before?.reserves.token0).toBe("100");

    chain.reserve = 500n * ONE;
    const [after] = await fetchPoolsList(42220, queryClient);
    expect(after?.reserves.token0).toBe("500");
  });

  it("values a position with reserves that match the current supply", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const [pool] = await fetchPoolsList(42220, queryClient);
    const { result, rerender } = renderHook(
      ({ lpBalance }) =>
        useUserPosition({ pool: pool as PoolDisplay, lpBalance }),
      {
        initialProps: { lpBalance: 10n * ONE },
        wrapper: ({ children }: { children: React.ReactNode }) => (
          <QueryClientProvider client={queryClient}>
            {children}
          </QueryClientProvider>
        ),
      },
    );
    await waitFor(() => expect(result.current.data?.token0.amount).toBe(10));

    // The user adds 400 of each token: 410 of the pool's 500 are theirs now
    chain.reserve = 500n * ONE;
    chain.totalSupply = 500n * ONE;
    rerender({ lpBalance: 410n * ONE });

    await waitFor(() => expect(result.current.data?.token0.amount).toBe(410));
    expect(result.current.data?.poolSharePercent).toBe(82);
  });
});
