// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ balances: {} as Record<string, unknown> }));

vi.mock("@/config/use-ensure-chain-id", () => ({
  useEnsureChainId: () => 42220,
}));
vi.mock("@/features/contracts", () => ({
  useContracts: () => ({
    Locking: { address: "0xve" },
    MentoToken: { address: "0xmento" },
  }),
}));
vi.mock("wagmi", () => ({
  useAccount: () => ({ isConnected: true, address: "0xuser" }),
  useReadContracts: ({ scopeKey }: { scopeKey?: string }) =>
    scopeKey === "token-hook" ? mocks.balances : { data: undefined },
}));

import { useTokens } from "./use-tokens";

const refetch = vi.fn();

beforeEach(() => {
  mocks.balances = {};
});

describe("useTokens balances", () => {
  it("reports a failed first read instead of an empty wallet", () => {
    mocks.balances = {
      data: undefined,
      isSuccess: false,
      isError: true,
      isLoading: false,
      refetch,
    };
    const { result } = renderHook(() => useTokens());

    expect(result.current.isBalanceError).toBe(true);
  });

  it("keeps the last good balances when a background refresh fails", () => {
    mocks.balances = {
      data: [2n * 10n ** 18n, 3n * 10n ** 18n],
      isSuccess: false,
      isError: true,
      isLoading: false,
      refetch,
    };
    const { result } = renderHook(() => useTokens());

    expect(result.current.mentoBalance.formatted).toBe("2.00");
    expect(result.current.veMentoBalance.formatted).toBe("3.00");
    expect(result.current.isBalanceError).toBe(false);
  });

  it("shows a wallet that is really empty as zero", () => {
    mocks.balances = {
      data: [0n, 0n],
      isSuccess: true,
      isError: false,
      isLoading: false,
      refetch,
    };
    const { result } = renderHook(() => useTokens());

    expect(result.current.mentoBalance.value).toBe(0n);
    expect(result.current.isBalanceError).toBe(false);
  });
});
