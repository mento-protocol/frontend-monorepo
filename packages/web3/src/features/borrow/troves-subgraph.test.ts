import { afterEach, describe, expect, it, vi } from "vitest";
import { ChainId } from "@/config/chains";
import {
  getGraphAuthorization,
  getTrovesSubgraphEndpoints,
  getTrovesSubgraphHeaders,
  isGraphGatewayUrl,
  isPrimaryUnavailable,
  queryTrovesSubgraph,
  type TrovesSubgraphEndpoints,
} from "./troves-subgraph";

const STUDIO_CELO =
  "https://api.studio.thegraph.com/query/1724470/mento-troves-celo/v0.0.1";
const STUDIO_SEPOLIA =
  "https://api.studio.thegraph.com/query/1724470/mento-troves-celo-sepolia/v0.0.1";
const GATEWAY = "https://gateway.thegraph.com/api/subgraphs/id/TestSubgraphId";
const KEY = "test-graph-api-key";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("getTrovesSubgraphEndpoints", () => {
  it("keeps both chains on Studio when the override is unset", () => {
    vi.stubEnv("NEXT_PUBLIC_TROVES_SUBGRAPH_URL_CELO", undefined);
    expect(getTrovesSubgraphEndpoints(ChainId.Celo)).toEqual({
      primary: STUDIO_CELO,
    });
    expect(getTrovesSubgraphEndpoints(ChainId.CeloSepolia)).toEqual({
      primary: STUDIO_SEPOLIA,
    });
  });

  it("keeps Studio for a blank or whitespace override", () => {
    for (const value of ["", "   "]) {
      vi.stubEnv("NEXT_PUBLIC_TROVES_SUBGRAPH_URL_CELO", value);
      expect(getTrovesSubgraphEndpoints(ChainId.Celo)).toEqual({
        primary: STUDIO_CELO,
      });
    }
  });

  it("switches mainnet to the configured gateway with Studio as fallback", () => {
    vi.stubEnv("NEXT_PUBLIC_TROVES_SUBGRAPH_URL_CELO", `  ${GATEWAY}  `);
    expect(getTrovesSubgraphEndpoints(ChainId.Celo)).toEqual({
      primary: GATEWAY,
      fallback: STUDIO_CELO,
    });
  });

  it("never moves Celo Sepolia off Studio", () => {
    vi.stubEnv("NEXT_PUBLIC_TROVES_SUBGRAPH_URL_CELO", GATEWAY);
    expect(getTrovesSubgraphEndpoints(ChainId.CeloSepolia)).toEqual({
      primary: STUDIO_SEPOLIA,
    });
  });

  it("adds no fallback when the override equals the Studio URL", () => {
    vi.stubEnv("NEXT_PUBLIC_TROVES_SUBGRAPH_URL_CELO", STUDIO_CELO);
    expect(getTrovesSubgraphEndpoints(ChainId.Celo)).toEqual({
      primary: STUDIO_CELO,
    });
  });

  // Regression guard for #865: `/version/latest` is not a Studio alias.
  it("never ships a `/version/latest` default", () => {
    vi.stubEnv("NEXT_PUBLIC_TROVES_SUBGRAPH_URL_CELO", undefined);
    for (const chainId of [ChainId.Celo, ChainId.CeloSepolia]) {
      const { primary } = getTrovesSubgraphEndpoints(chainId)!;
      expect(primary).not.toContain("/version/latest");
      expect(primary).toMatch(/\/v\d+\.\d+\.\d+$/);
    }
  });

  it("returns undefined for chains without a trove-history subgraph", () => {
    vi.stubEnv("NEXT_PUBLIC_TROVES_SUBGRAPH_URL_CELO", GATEWAY);
    expect(getTrovesSubgraphEndpoints(ChainId.Monad)).toBeUndefined();
    expect(getTrovesSubgraphEndpoints(ChainId.Polygon)).toBeUndefined();
  });
});

describe("gateway authorization", () => {
  it("recognises only the https gateway host", () => {
    expect(isGraphGatewayUrl(GATEWAY)).toBe(true);
    expect(isGraphGatewayUrl(STUDIO_CELO)).toBe(false);
    expect(isGraphGatewayUrl(GATEWAY.replace("https:", "http:"))).toBe(false);
    expect(
      isGraphGatewayUrl("https://gateway.thegraph.com.evil.example/x"),
    ).toBe(false);
    expect(isGraphGatewayUrl("https://gateway.thegraph.com:8443/api/x")).toBe(
      false,
    );
    expect(isGraphGatewayUrl("not-a-url")).toBe(false);
    expect(isGraphGatewayUrl(undefined)).toBe(false);
  });

  it("returns a Bearer token only for the gateway with a non-blank key", () => {
    expect(getGraphAuthorization(GATEWAY, KEY)).toBe(`Bearer ${KEY}`);
    expect(getGraphAuthorization(GATEWAY, ` ${KEY} `)).toBe(`Bearer ${KEY}`);
    expect(getGraphAuthorization(GATEWAY, undefined)).toBeUndefined();
    expect(getGraphAuthorization(GATEWAY, "   ")).toBeUndefined();
    expect(getGraphAuthorization(STUDIO_CELO, KEY)).toBeUndefined();
    expect(
      getGraphAuthorization(GATEWAY.replace("https:", "http:"), KEY),
    ).toBeUndefined();
    expect(
      getGraphAuthorization("https://gateway.thegraph.com:8443/api/x", KEY),
    ).toBeUndefined();
    expect(getGraphAuthorization("not-a-url", KEY)).toBeUndefined();
  });

  it("reads the key from NEXT_PUBLIC_GRAPH_API_KEY for headers", () => {
    vi.stubEnv("NEXT_PUBLIC_GRAPH_API_KEY", KEY);
    expect(getTrovesSubgraphHeaders(GATEWAY)).toEqual({
      "Content-Type": "application/json",
      Authorization: `Bearer ${KEY}`,
    });
    expect(getTrovesSubgraphHeaders(STUDIO_CELO)).toEqual({
      "Content-Type": "application/json",
    });
  });

  it("sends no Authorization when the key is unset", () => {
    vi.stubEnv("NEXT_PUBLIC_GRAPH_API_KEY", "");
    expect(getTrovesSubgraphHeaders(GATEWAY)).toEqual({
      "Content-Type": "application/json",
    });
  });
});

describe("isPrimaryUnavailable", () => {
  it("flags errors-without-data and nothing else", () => {
    expect(
      isPrimaryUnavailable({ errors: [{ message: "no allocations" }] }),
    ).toBe(true);
    expect(isPrimaryUnavailable({ data: null, errors: [{}] })).toBe(true);
    expect(isPrimaryUnavailable({ data: { trove: null } })).toBe(false);
    expect(isPrimaryUnavailable({ data: {}, errors: [{}] })).toBe(false);
    expect(isPrimaryUnavailable({ errors: [] })).toBe(false);
  });
});

describe("queryTrovesSubgraph", () => {
  const BODY = JSON.stringify({ query: "{ trove { id } }" });
  const OK = { data: { trove: { id: "t" } } };
  const UNAVAILABLE = {
    errors: [{ message: "subgraph not found: no allocations" }],
  };
  const GATEWAY_WITH_FALLBACK: TrovesSubgraphEndpoints = {
    primary: GATEWAY,
    fallback: STUDIO_CELO,
  };

  function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  }

  function headersOf(call: Parameters<typeof fetch>): Record<string, string> {
    return (call[1]?.headers ?? {}) as Record<string, string>;
  }

  it("queries Studio once, unauthenticated, when not switched", async () => {
    vi.stubEnv("NEXT_PUBLIC_GRAPH_API_KEY", KEY);
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json(OK));
    await expect(
      queryTrovesSubgraph({ primary: STUDIO_CELO }, BODY, fetchImpl),
    ).resolves.toEqual(OK);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]![0]).toBe(STUDIO_CELO);
    expect(headersOf(fetchImpl.mock.calls[0]!)).not.toHaveProperty(
      "Authorization",
    );
    expect(fetchImpl.mock.calls[0]![1]).toMatchObject({
      method: "POST",
      body: BODY,
    });
  });

  it("uses only the gateway, with the key, when it answers", async () => {
    vi.stubEnv("NEXT_PUBLIC_GRAPH_API_KEY", KEY);
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json(OK));
    await expect(
      queryTrovesSubgraph(GATEWAY_WITH_FALLBACK, BODY, fetchImpl),
    ).resolves.toEqual(OK);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(headersOf(fetchImpl.mock.calls[0]!).Authorization).toBe(
      `Bearer ${KEY}`,
    );
  });

  it.each([
    ["is unavailable (200 + errors, no data)", () => json(UNAVAILABLE)],
    ["returns a non-2xx status", () => json({}, 502)],
  ])(
    "retries Studio once, without the key, when the gateway %s",
    async (_label, primaryResponse) => {
      vi.stubEnv("NEXT_PUBLIC_GRAPH_API_KEY", KEY);
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(primaryResponse())
        .mockResolvedValueOnce(json(OK));
      await expect(
        queryTrovesSubgraph(GATEWAY_WITH_FALLBACK, BODY, fetchImpl),
      ).resolves.toEqual(OK);
      expect(fetchImpl).toHaveBeenCalledTimes(2);
      expect(fetchImpl.mock.calls[1]![0]).toBe(STUDIO_CELO);
      expect(headersOf(fetchImpl.mock.calls[1]!)).not.toHaveProperty(
        "Authorization",
      );
    },
  );

  it("retries Studio when the gateway request throws", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(json(OK));
    await expect(
      queryTrovesSubgraph(GATEWAY_WITH_FALLBACK, BODY, fetchImpl),
    ).resolves.toEqual(OK);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("does not retry a query that returned data", async () => {
    const partial = { data: { trove: null }, errors: [{ message: "x" }] };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json(partial));
    await expect(
      queryTrovesSubgraph(GATEWAY_WITH_FALLBACK, BODY, fetchImpl),
    ).resolves.toEqual(partial);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("reports the gateway's errors when Studio is also unavailable", async () => {
    const archived = { errors: [{ message: "deployment does not exist" }] };
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json(UNAVAILABLE))
      .mockResolvedValueOnce(json(archived));
    await expect(
      queryTrovesSubgraph(GATEWAY_WITH_FALLBACK, BODY, fetchImpl),
    ).resolves.toEqual(UNAVAILABLE);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("rethrows the gateway's transport error when Studio also fails", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json({}, 503))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(
      queryTrovesSubgraph(GATEWAY_WITH_FALLBACK, BODY, fetchImpl),
    ).rejects.toThrow("Troves subgraph responded 503");
  });

  it("never retries without a fallback", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json({}, 500));
    await expect(
      queryTrovesSubgraph({ primary: STUDIO_CELO }, BODY, fetchImpl),
    ).rejects.toThrow("Troves subgraph responded 500");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
