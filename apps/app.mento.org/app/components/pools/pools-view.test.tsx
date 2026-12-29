import React, { useEffect, useState } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PoolsView } from "./pools-view";

const replaceMock = vi.fn();
const refetchMock = vi.fn();
const refetchPositionsMock = vi.fn();
const currentSearch = { value: "" };
const readsMock = vi.fn();
interface ReadConfig {
  allowFailure: boolean;
  contracts: Array<{ address: string }>;
  query: {
    refetchInterval: (query: unknown) => number | false;
    structuralSharing: (previous: unknown, next: unknown) => unknown;
  };
}
const pools = [
  { chainId: 42220, poolAddr: "0xCeloPool" },
  { chainId: 143, poolAddr: "0xMonadPool" },
].map((pool) => ({
  ...pool,
  poolType: "FPMM",
  token0: { symbol: "cUSD", name: "Celo Dollar" },
  token1: { symbol: "CELO", name: "Celo" },
}));
const wallet = {
  address: undefined as string | undefined,
  isConnected: false,
};

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: replaceMock,
  }),
  useSearchParams: () => new URLSearchParams(currentSearch.value),
}));

vi.mock("next/image", () => ({
  default: (
    props: React.ImgHTMLAttributes<HTMLImageElement> & {
      unoptimized?: boolean;
    },
  ) => {
    const imageProps = { ...props };
    delete imageProps.unoptimized;

    return React.createElement("img", {
      ...imageProps,
      alt: props.alt ?? "",
    });
  },
}));

vi.mock("@mento-protocol/ui", () => ({
  Button: ({
    children,
    ...rest
  }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...rest}>{children}</button>
  ),
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input {...props} />
  ),
  cn: (...classes: Array<string | false | null | undefined>) =>
    classes.filter(Boolean).join(" "),
  useDebounce: (value: string, delay: number) => {
    const [debouncedValue, setDebouncedValue] = useState(value);

    useEffect(() => {
      const timeoutId = window.setTimeout(
        () => setDebouncedValue(value),
        delay,
      );
      return () => window.clearTimeout(timeoutId);
    }, [delay, value]);

    return debouncedValue;
  },
}));

vi.mock("@repo/web3", () => ({
  useAllPoolsList: () => ({
    data: pools,
    isLoading: false,
    isFetchingMore: false,
    isError: false,
    isPartialError: false,
    failedChainIds: [],
    refetch: refetchMock,
  }),
  usePoolRewards: () => ({
    rewards: new Map(),
    isLoading: false,
    isError: false,
    failedChainIds: [],
    refetch: refetchMock,
  }),
  getPoolRewardKey: () => "reward-key",
  chainIdToSlug: () => "celo",
  chainIdToChain: {
    42220: {
      name: "Celo",
      iconUrl: "/celo.png",
    },
    143: {
      name: "Monad",
      iconUrl: "/monad.png",
    },
  },
  useVisibleChains: () => [42220, 143],
}));

vi.mock("@repo/web3/wagmi", () => ({
  useAccount: () => wallet,
  useReadContracts: (config: ReadConfig) => ({
    isLoading: false,
    refetch: refetchPositionsMock,
    ...readsMock(config),
  }),
}));

vi.mock("./pools-table", () => ({
  PoolsTable: ({
    pools,
    positionBalancesByPool,
  }: {
    pools: Array<{ poolAddr: string }>;
    positionBalancesByPool: Map<string, bigint>;
  }) => (
    <>
      <div data-testid="pools-table">
        {pools.map((pool) => pool.poolAddr).join(",")}
      </div>
      <div data-testid="positions">
        {Array.from(positionBalancesByPool, ([key, value]) =>
          [key, value].join("="),
        ).join(",")}
      </div>
    </>
  ),
}));

vi.mock("./liquidity-flow-dialog", () => ({
  LiquidityFlowDialog: () => null,
}));

vi.mock("./rewards-campaign-banner", () => ({
  RewardsCampaignBanner: () => null,
}));

describe("PoolsView", () => {
  beforeEach(() => {
    currentSearch.value = "";
    replaceMock.mockReset();
    refetchMock.mockReset();
    refetchPositionsMock.mockReset();
    readsMock.mockReset().mockReturnValue({ data: undefined, isError: false });
    Object.assign(wallet, { address: undefined, isConnected: false });
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("debounces router updates while keeping typing responsive", () => {
    render(<PoolsView />);

    const input = screen.getByPlaceholderText("Search pools...");

    fireEvent.change(input, { target: { value: "c" } });
    fireEvent.change(input, { target: { value: "ce" } });
    fireEvent.change(input, { target: { value: "cel" } });

    expect((input as HTMLInputElement).value).toBe("cel");
    expect(replaceMock).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(149);
    });
    expect(replaceMock).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(replaceMock).toHaveBeenCalledTimes(1);
    expect(replaceMock).toHaveBeenLastCalledWith("?q=cel", {
      scroll: false,
    });
  });

  it("keeps positions on healthy chains and warns about the failed one", () => {
    Object.assign(wallet, { address: "0xuser", isConnected: true });
    // What wagmi returns when the Monad reads fail: per-contract results, or
    // one error for all of them when failures are not allowed.
    readsMock.mockImplementation(({ allowFailure, contracts }: ReadConfig) =>
      allowFailure
        ? {
            data: contracts.map(({ address }) =>
              address === "0xCeloPool"
                ? { status: "success", result: 5n }
                : { status: "failure", error: new Error("RPC down") },
            ),
            isError: false,
          }
        : { data: undefined, isError: true },
    );
    render(<PoolsView />);

    expect(screen.getByTestId("positions").textContent).toBe(
      "42220:0xcelopool=5",
    );
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "My Positions" })
        .disabled,
    ).toBe(false);
    expect(
      screen.getByText("Some of your positions could not be loaded"),
    ).toBeTruthy();
    expect(screen.getByText(/Your balances on Monad are/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(refetchPositionsMock).toHaveBeenCalledTimes(1);
  });

  it("asks for balances in the same order however the list is sorted", () => {
    Object.assign(wallet, { address: "0xuser", isConnected: true });
    const { rerender } = render(<PoolsView />);
    const asked = () =>
      (readsMock.mock.calls.at(-1)?.[0] as ReadConfig).contracts.map(
        ({ address }) => address,
      );
    const before = asked();
    pools.reverse();
    rerender(<PoolsView key="resorted" />);
    pools.reverse();
    expect(asked()).toEqual(before);
  });

  it("keeps retrying only while a balance is missing", () => {
    render(<PoolsView />);
    const { refetchInterval } = (readsMock.mock.calls.at(-1)?.[0] as ReadConfig)
      .query;
    const after = (...statuses: string[]) =>
      refetchInterval({
        state: { data: statuses.map((status) => ({ status })) },
      });
    expect(after("success", "failure")).toBeGreaterThan(0);
    expect(after("success", "success")).toBe(false);
  });

  it("keeps the last balance of a chain that fails during a retry", () => {
    render(<PoolsView />);
    const { structuralSharing } = (
      readsMock.mock.calls.at(-1)?.[0] as ReadConfig
    ).query;
    const known = { status: "success", result: 5n };
    const failed = { status: "failure", error: new Error("RPC down") };
    const recovered = { status: "success", result: 7n };

    expect(structuralSharing(undefined, [failed, known])).toEqual([
      failed,
      known,
    ]);
    const merged = structuralSharing([known, failed], [failed, recovered]);
    expect(merged).toMatchObject([known, recovered]);

    // The kept balance is shown, and still counts as failed
    cleanup();
    Object.assign(wallet, { address: "0xuser", isConnected: true });
    readsMock.mockReturnValue({ data: merged, isError: false });
    render(<PoolsView />);
    // Asked in key order: Monad (143) first, then Celo (42220)
    expect(screen.getByTestId("positions").textContent).toBe(
      "143:0xmonadpool=5,42220:0xcelopool=7",
    );
    expect(screen.getByText(/Your balances on Monad are/)).toBeTruthy();
    const { refetchInterval } = (readsMock.mock.calls.at(-1)?.[0] as ReadConfig)
      .query;
    expect(refetchInterval({ state: { data: merged } })).toBeGreaterThan(0);
  });

  it("disables the positions filter when no balance could be read", () => {
    Object.assign(wallet, { address: "0xuser", isConnected: true });
    readsMock.mockReturnValue({
      data: pools.map(() => ({
        status: "failure",
        error: new Error("RPC down"),
      })),
      isError: false,
    });
    render(<PoolsView />);

    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "My Positions" })
        .disabled,
    ).toBe(true);
    expect(screen.getByText(/Your balances on Monad and Celo/)).toBeTruthy();
  });
});
