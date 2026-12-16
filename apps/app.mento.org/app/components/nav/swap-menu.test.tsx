// @vitest-environment jsdom
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  chainId: 42220,
  isConnected: false,
}));

vi.mock("@repo/web3", () => ({
  ChainId: {
    CeloSepolia: 11142220,
    Celo: 42220,
    MonadTestnet: 10143,
    Monad: 143,
    Polygon: 137,
    PolygonAmoy: 80002,
  },
  chainIdToChain: {
    42220: { id: 42220, name: "Celo", iconUrl: "celo.svg" },
    11142220: { id: 11142220, name: "Celo Sepolia", iconUrl: "celo.svg" },
    143: { id: 143, name: "Monad", iconUrl: "monad.svg" },
    10143: { id: 10143, name: "Monad Testnet", iconUrl: "monad.svg" },
    137: { id: 137, name: "Polygon", iconUrl: "polygon.svg" },
    80002: { id: 80002, name: "Polygon Amoy", iconUrl: "polygon.svg" },
  },
  MAINNET_CHAIN_IDS: [42220, 143, 137],
}));
vi.mock("@repo/web3/wagmi", () => ({
  useAccount: () => ({ isConnected: mocks.isConnected }),
  useChainId: () => mocks.chainId,
}));
vi.mock("@/components/shared/chain-icon", () => ({ ChainIcon: () => null }));
// Render the menu content inline so every option is inspectable without
// driving Radix's pointer interactions in jsdom.
vi.mock("@mento-protocol/ui", () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuTrigger: ({
    children,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>{children}</button>
  ),
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => (
    <div role="menu">{children}</div>
  ),
  DropdownMenuItem: ({ children }: { children: React.ReactNode }) => children,
  cn: (...classes: Array<string | false | undefined>) =>
    classes.filter(Boolean).join(" "),
}));

import { SwapMenu } from "./swap-menu";

const SQUID = "https://app.squidrouter.com/";
const MATCHA = "https://matcha.xyz/";

function optionLinks() {
  return screen.getAllByRole("link");
}

beforeEach(() => {
  Object.assign(mocks, {
    chainId: 42220,
    isConnected: false,
  });
});
afterEach(cleanup);

describe("SwapMenu", () => {
  it("lists every visible chain with its aggregator when disconnected", () => {
    render(<SwapMenu />);
    expect(screen.getByRole("button").textContent).toContain("Swap");
    const links = optionLinks();
    expect(
      links.map((link) => [
        link.textContent?.split("(")[0],
        link.getAttribute("href"),
      ]),
    ).toEqual([
      ["CeloSquid", SQUID],
      ["MonadMatcha", MATCHA],
      ["PolygonMatcha", MATCHA],
    ]);
    for (const link of links) {
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    }
    expect(document.querySelector("a.bg-accent")).toBeNull();
  });

  it("puts the connected chain first and highlights it", () => {
    mocks.isConnected = true;
    mocks.chainId = 137;
    render(<SwapMenu />);
    const [first, ...rest] = optionLinks();
    expect(first?.getAttribute("href")).toBe(MATCHA);
    expect(first?.textContent).toContain("Polygon");
    expect(first?.className).toContain("bg-accent");
    expect(screen.queryByText(/Current/)).toBeNull();
    expect(rest.map((link) => link.textContent?.split("(")[0])).toEqual([
      "CeloSquid",
      "MonadMatcha",
    ]);
  });

  it("lists only mainnets, without highlighting a testnet wallet", () => {
    mocks.isConnected = true;
    mocks.chainId = 11142220;
    render(<SwapMenu />);
    expect(
      optionLinks().map((link) => link.textContent?.split("(")[0]),
    ).toEqual(["CeloSquid", "MonadMatcha", "PolygonMatcha"]);
    expect(document.querySelector("a.bg-accent")).toBeNull();
  });

  it("labels each option for screen readers", () => {
    render(<SwapMenu />);
    expect(
      screen.getByRole("link", {
        name: /swap on Monad, opens Matcha in a new tab/,
      }),
    ).toBeTruthy();
  });
});
