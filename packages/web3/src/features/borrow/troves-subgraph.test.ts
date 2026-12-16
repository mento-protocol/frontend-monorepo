import { afterEach, describe, expect, it, vi } from "vitest";
import { ChainId } from "@/config/chains";
import {
  getGraphAuthorization,
  getTrovesSubgraphUrl,
  isGraphGatewayUrl,
} from "./troves-subgraph";

const GATEWAY_URL =
  "https://gateway.thegraph.com/api/subgraphs/id/F2XjaYabSFhNMKyjnVi6546xu6mQ3grQ4Ti2v2cW9kHD";

describe("getTrovesSubgraphUrl", () => {
  it("routes Celo mainnet through the decentralized-network gateway", () => {
    expect(getTrovesSubgraphUrl(ChainId.Celo)).toBe(GATEWAY_URL);
  });

  it("keeps Celo Sepolia on an explicit Studio version label", () => {
    expect(getTrovesSubgraphUrl(ChainId.CeloSepolia)).toBe(
      "https://api.studio.thegraph.com/query/1724470/mento-troves-celo-sepolia/v0.0.1",
    );
  });

  it("returns undefined for chains without a troves subgraph", () => {
    expect(getTrovesSubgraphUrl(1)).toBeUndefined();
  });
});

describe("isGraphGatewayUrl", () => {
  it("accepts only https gateway URLs", () => {
    expect(isGraphGatewayUrl(GATEWAY_URL)).toBe(true);
    expect(isGraphGatewayUrl(GATEWAY_URL.replace("https://", "http://"))).toBe(
      false,
    );
    expect(
      isGraphGatewayUrl("https://api.studio.thegraph.com/query/1/x/v0.0.1"),
    ).toBe(false);
    expect(
      isGraphGatewayUrl("https://gateway.thegraph.com.evil.example/api"),
    ).toBe(false);
  });

  it("returns false for missing or malformed URLs", () => {
    expect(isGraphGatewayUrl(undefined)).toBe(false);
    expect(isGraphGatewayUrl("not a url")).toBe(false);
  });
});

describe("getGraphAuthorization", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("sends a Bearer token to the gateway", () => {
    expect(getGraphAuthorization(GATEWAY_URL, " test-key ")).toBe(
      "Bearer test-key",
    );
  });

  it("never sends the key to a Studio endpoint", () => {
    expect(
      getGraphAuthorization(
        getTrovesSubgraphUrl(ChainId.CeloSepolia),
        "test-key",
      ),
    ).toBeUndefined();
  });

  it("omits the header when no key is configured", () => {
    expect(getGraphAuthorization(GATEWAY_URL, "")).toBeUndefined();
    expect(getGraphAuthorization(GATEWAY_URL, "   ")).toBeUndefined();
  });

  it("reads NEXT_PUBLIC_GRAPH_API_KEY by default", () => {
    vi.stubEnv("NEXT_PUBLIC_GRAPH_API_KEY", "env-key");
    expect(getGraphAuthorization(GATEWAY_URL)).toBe("Bearer env-key");
  });
});
