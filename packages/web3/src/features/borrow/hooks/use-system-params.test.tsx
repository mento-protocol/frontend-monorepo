// @vitest-environment jsdom
import React from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ chainId: 42220 }));
vi.mock("wagmi", () => ({ useChainId: () => mocks.chainId }));
vi.mock("./use-borrow-service", () => ({
  useBorrowService: () => ({
    getSystemParams: async () => ({ minDebt: BigInt(mocks.chainId) }),
  }),
}));

import { useSystemParams } from "./use-system-params";

it("reads the minimum debt of the chain in use", async () => {
  const client = new QueryClient();
  const { result, rerender } = renderHook(() => useSystemParams("GBPm"), {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  await waitFor(() => expect(result.current.data?.minDebt).toBe(42220n));

  mocks.chainId = 11142220;
  rerender();
  await waitFor(() => expect(result.current.data?.minDebt).toBe(11142220n));
});
