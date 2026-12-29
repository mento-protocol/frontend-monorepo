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
vi.mock("wagmi", () => ({
  useAccount: () => ({ address: "0xuser" }),
  useChainId: () => 42220,
}));

import { fetchPoolsList } from "./use-pools-list";
import { useUserPosition } from "./use-user-position";

const ONE = 10n ** 18n;
const POOL = "0x0000000000000000000000000000000000000001";
const USDM = "0x765DE816845861e75A25fCA122bb6898B8B1282a";
const EURM = "0xD8763CBa276a3738E6DE85b4b3bF5FDed6D6cA73";
const AXL_EUROC = "0x061cc5a2C863E0C1Cb404006D559dB18A34C762d";
const discoveredPool = {
  poolAddr: POOL,
  poolType: PoolType.FPMM,
  factoryAddr: "0x0000000000000000000000000000000000000009",
  token0: "0x0000000000000000000000000000000000000002",
  token1: USDM,
};
const eurPool = {
  ...discoveredPool,
  token0: EURM,
  token1: AXL_EUROC,
};
/** Gives the dollar price of the EUR pool */
const referencePool = {
  ...discoveredPool,
  poolAddr: "0x0000000000000000000000000000000000000005",
  token0: EURM,
};

type PoolState = { reserve: bigint; totalSupply: bigint; balance: bigint };
/** Every past state of the pool contract, by block number. */
let blocks: PoolState[];
/** Set when the node that answers is behind. */
let nodeBlock: number | undefined;
let discovered: Array<typeof discoveredPool>;
/** The pool contract now, whose state the tests change between two reads. */
const chain = {
  reserve: 0n,
  totalSupply: 0n,
  balance: 0n,
  failing: undefined as "all" | "oracle" | "reference" | undefined,
};

function read(functionName: string, state: PoolState = chain): unknown {
  switch (functionName) {
    case "getReserves":
      return [state.reserve, state.reserve, 0n];
    case "totalSupply":
      return state.totalSupply;
    case "balanceOf":
      return state.balance;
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
  chain.balance = 10n * ONE;
  chain.failing = undefined;
  nodeBlock = undefined;
  discovered = [discoveredPool];

  let cachedBlock: number | undefined;
  blocks = [{ ...chain }];
  const publicClient = {
    // Like viem, answers from its cache unless told not to
    getBlockNumber: async ({ cacheTime }: { cacheTime?: number } = {}) => {
      if (cacheTime === 0 || cachedBlock === undefined) {
        cachedBlock = nodeBlock ?? blocks.length;
      }
      return BigInt(cachedBlock);
    },
    readContract: async ({
      functionName,
      blockNumber,
    }: {
      functionName: string;
      blockNumber: bigint;
    }) => read(functionName, blocks[Number(blockNumber) - 1]),
    multicall: async ({
      contracts,
    }: {
      contracts: Array<{ address: string; functionName: string }>;
    }) =>
      contracts.map(({ address, functionName }) =>
        chain.failing === "all" ||
        (functionName === "getRebalancingState" &&
          (chain.failing === "oracle" ||
            (chain.failing === "reference" &&
              address === referencePool.poolAddr)))
          ? { status: "failure", error: new Error("RPC down") }
          : { status: "success", result: read(functionName) },
      ),
  };
  mocks.getPublicClient.mockReturnValue(publicClient);

  // The app's shared instance: the real service, one for the whole tab
  const pools = new PoolService(publicClient as never, 42220);

  pools.getPools = async () => discovered;
  mocks.getMentoSdk.mockResolvedValue({
    pools,
    routes: { findRoute: async () => ({ path: [referencePool] }) },
    liquidity: {
      getLPTokenBalance: async () => ({ totalSupply: chain.totalSupply }),
    },
  });
});
afterEach(cleanup);

function renderPosition(pool: PoolDisplay | undefined, client: QueryClient) {
  return renderHook(
    ({ lpBalance }) =>
      useUserPosition({ pool: pool as PoolDisplay, lpBalance }),
    {
      initialProps: { lpBalance: 10n * ONE },
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
}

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
    const { result, rerender } = renderPosition(pool, queryClient);
    await waitFor(() => expect(result.current.data?.token0.amount).toBe(10));

    // The user adds 400 of each token: 410 of the pool's 500 are theirs now
    chain.reserve = 500n * ONE;
    chain.totalSupply = 500n * ONE;
    chain.balance = 410n * ONE;
    blocks.push({ ...chain });
    rerender({ lpBalance: chain.balance });

    await waitFor(() => expect(result.current.data?.token0.amount).toBe(410));
    expect(result.current.data?.poolSharePercent).toBe(82);
  });

  it.each([
    ["every price read fails", "all"],
    ["only the oracle read fails", "oracle"],
  ] as const)("shows a position's amounts when %s", async (_case, failing) => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const [pool] = await fetchPoolsList(42220, queryClient);
    chain.failing = failing;
    const { result } = renderPosition(pool, queryClient);

    await waitFor(() => expect(result.current.data?.token0.amount).toBe(10));
    expect(result.current.data?.isPreliminary).toBe(true);

    chain.failing = undefined;
    await result.current.refetch();
    await waitFor(() => expect(result.current.data?.isPreliminary).toBe(false));
  });

  it("does not mix a new balance with an older block", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const [pool] = await fetchPoolsList(42220, queryClient);
    const { result, rerender } = renderPosition(pool, queryClient);
    await waitFor(() => expect(result.current.data?.token0.amount).toBe(10));

    // The user's share doubles, but the next node has not seen it
    nodeBlock = blocks.length;
    Object.assign(chain, {
      reserve: 110n * ONE,
      totalSupply: 110n * ONE,
      balance: 20n * ONE,
    });
    blocks.push({ ...chain });
    rerender({ lpBalance: chain.balance });
    // What the user had at that block, not 20 of its 100
    await waitFor(() => expect(result.current.data?.isPreliminary).toBe(true));
    expect(result.current.data?.token0.amount).toBe(10);
    expect(result.current.data?.poolSharePercent).toBe(10);
    expect(result.current.data?.lpBalance).toBe(10n * ONE);

    // Asked again without anyone's help
    nodeBlock = undefined;
    await vi.advanceTimersByTimeAsync(5_000);
    await waitFor(() => expect(result.current.data?.token0.amount).toBe(20));
    expect(result.current.data?.poolSharePercent).toBe(18.18);
    vi.useRealTimers();
  });

  it("asks again when only the EUR reference price is missing", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    discovered = [eurPool, referencePool];
    const queryClient = new QueryClient();
    const pools = await fetchPoolsList(42220, queryClient);
    const pool = pools.find(({ poolAddr }) => poolAddr === POOL);
    chain.failing = "reference";
    const { result } = renderPosition(pool, queryClient);
    await waitFor(() => expect(result.current.data?.token0.amount).toBe(10));
    expect(result.current.data?.totalUsdValue).toBeNull();

    chain.failing = undefined;
    await vi.advanceTimersByTimeAsync(5_000);
    await waitFor(() => expect(result.current.data?.totalUsdValue).toBe(20));
    vi.useRealTimers();
  });

  it("recovers when the node has not seen a first deposit", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const [pool] = await fetchPoolsList(42220, queryClient);
    blocks[0]!.balance = 0n;
    const { result } = renderPosition(pool, queryClient);
    await waitFor(() => expect(result.current.isError).toBe(true));

    blocks.push({ ...chain });
    await vi.advanceTimersByTimeAsync(5_000);
    await waitFor(() => expect(result.current.data?.token0.amount).toBe(10));
    vi.useRealTimers();
  });
});
