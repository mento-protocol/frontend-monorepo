import { describe, expect, it, vi } from "vitest";

vi.mock("./wagmi-ssr", () => ({
  wagmiSsrConfig: { storage: { key: "wagmi" } },
}));

import { getWagmiInitialState } from "./wagmi-initial-state";

describe("getWagmiInitialState with the Wagmi parser", () => {
  it("ignores a cookie that was cut off", () => {
    expect(getWagmiInitialState('wagmi.store={"state":{"conn')).toBeUndefined();
  });

  it("ignores a structurally invalid null cookie value", () => {
    expect(getWagmiInitialState("wagmi.store=null")).toBeUndefined();
  });

  it("ignores a structurally invalid null state", () => {
    expect(getWagmiInitialState('wagmi.store={"state":null}')).toBeUndefined();
  });

  it("ignores a structurally invalid Map value", () => {
    expect(
      getWagmiInitialState('wagmi.store={"__type":"Map","value":{}}'),
    ).toBeUndefined();
  });
});
