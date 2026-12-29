import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const request = vi.hoisted(() => ({ cookie: "" }));

vi.mock("next/headers", () => ({
  cookies: async () =>
    new NextRequest("https://app.example", {
      headers: { cookie: request.cookie },
    }).cookies,
}));
// The SDK does not resolve as ESM in the test environment
vi.mock("@mento-protocol/mento-sdk", () => ({
  borrowRegistries: { 42220: { GBPm: "0x1" }, 11142220: { GBPm: "0x2" } },
}));
vi.mock("@repo/web3/borrow-server", () => ({
  DEBT_TOKEN_CONFIGS: {},
  getDebtTokenConfig: (symbol: string) => ({ symbol }),
}));
vi.mock("next/link", () => ({
  default: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock("@/components/borrow/earn/earn-view", () => ({
  EarnView: () => <div>Stability pool</div>,
}));
vi.mock("@/components/shared/hidden-testnet-state", () => ({
  HiddenTestnetState: () => <div>Testnet hidden</div>,
}));

import StabilityPoolPage from "./page";

afterEach(cleanup);

async function renderPage(cookie: string) {
  request.cookie = cookie;
  render(
    await StabilityPoolPage({
      params: Promise.resolve({ chain: "celo-sepolia", token: "gbpm" }),
      searchParams: Promise.resolve({}),
    }),
  );
}

describe("StabilityPoolPage on a test network", () => {
  it("opens once Testnet Mode is on", async () => {
    await renderPage("mento_testnet_mode=v1:1767000000000:1");
    expect(screen.getByText("Stability pool")).toBeTruthy();
  });

  it("stays hidden while Testnet Mode is off", async () => {
    await renderPage("mento_testnet_mode=v1:1767000000000:0");
    expect(screen.getByText("Testnet hidden")).toBeTruthy();
  });
});
