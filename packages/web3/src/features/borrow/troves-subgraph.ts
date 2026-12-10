import { ChainId } from "@/config/chains";

// Mento V3 trove-history subgraph endpoints, keyed by chainId.
//
// Celo Sepolia stays on Subgraph Studio permanently: The Graph's
// decentralized network doesn't support that testnet. Celo mainnet serves
// from Studio by default and moves to The Graph network gateway when
// NEXT_PUBLIC_TROVES_SUBGRAPH_URL_CELO is set to
// `https://gateway.thegraph.com/api/subgraphs/id/<SUBGRAPH_ID>`. Unset or
// blank, mainnet keeps the Studio URL below, byte for byte. The gateway's
// subgraph id is stable across version publishes, which is the point of the
// switch.
//
// The Studio version label is part of the path and MUST be an explicit one
// that exists in Studio. `/version/latest` is not an alias: Studio resolves
// that last segment as a literal version label, so it 200s with a GraphQL
// error (`deployment u<account>/s<subgraph>/latest does not exist`) unless a
// version was literally labelled "latest". That is what broke this panel
// (#865).
//
// Studio also archives the previous version on every new deploy, and
// archived versions stop answering queries. So bumping the subgraph in
// mento-protocol/bold (`subgraph/deploy-subgraph <network> --version vX.Y.Z`)
// breaks a Studio URL below until its label is bumped to match. Keep the two
// in lockstep while a chain is served from Studio.
const STUDIO_TROVES_SUBGRAPH_URLS: Partial<Record<ChainId, string>> = {
  [ChainId.Celo]:
    "https://api.studio.thegraph.com/query/1724470/mento-troves-celo/v0.0.1",
  [ChainId.CeloSepolia]:
    "https://api.studio.thegraph.com/query/1724470/mento-troves-celo-sepolia/v0.0.1",
};

// The Graph network gateway is the only subgraph host that takes the API key.
// Studio endpoints are unauthenticated and must never be sent one. Same rule
// as apps/governance.mento.org/app/graphql/graph-gateway.ts.
const GRAPH_GATEWAY_ORIGIN = "https://gateway.thegraph.com";

export interface TrovesSubgraphEndpoints {
  /** Endpoint queried first. */
  primary: string;
  /**
   * Studio endpoint retried once when a gateway primary is unavailable.
   * Present only while mainnet is switched to the gateway.
   */
  fallback?: string;
}

// Literal `process.env.NEXT_PUBLIC_*` reads: Next.js inlines them at build
// time. Do NOT rewrite as dynamic access (process.env[name]) or route through
// t3-env; either breaks inlining (@repo/web3 is bundled into the app).
function readCeloGatewayOverride(): string | undefined {
  return process.env.NEXT_PUBLIC_TROVES_SUBGRAPH_URL_CELO?.trim() || undefined;
}

function readGraphApiKey(): string | undefined {
  return process.env.NEXT_PUBLIC_GRAPH_API_KEY;
}

/**
 * Endpoints for a chain's trove-history subgraph, or `undefined` for chains
 * with no trove-history subgraph. Callers treat `undefined` as "unsupported
 * chain", so a blank override must fall back to Studio, never to `undefined`.
 */
export function getTrovesSubgraphEndpoints(
  chainId: number,
): TrovesSubgraphEndpoints | undefined {
  const studio = STUDIO_TROVES_SUBGRAPH_URLS[chainId as ChainId];
  if (!studio) return undefined;
  if (chainId !== ChainId.Celo) return { primary: studio };

  const override = readCeloGatewayOverride();
  if (!override || override === studio) return { primary: studio };
  return { primary: override, fallback: studio };
}

export function isGraphGatewayUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    // Exact origin: https only (a Bearer token must never go out in
    // cleartext) and the default port, so a lookalike host or an alternate
    // port never receives the key.
    return new URL(url).origin === GRAPH_GATEWAY_ORIGIN;
  } catch {
    // A malformed value must not throw during render; the fetch itself fails
    // and surfaces through the query's error state.
    return false;
  }
}

/**
 * Bearer token for a subgraph request, or `undefined` when the destination
 * is not the https gateway or no key is configured.
 */
export function getGraphAuthorization(
  url: string | undefined,
  apiKey: string | undefined,
): string | undefined {
  const key = apiKey?.trim();
  if (!key || !isGraphGatewayUrl(url)) return undefined;
  return `Bearer ${key}`;
}

export function getTrovesSubgraphHeaders(
  url: string,
  apiKey: string | undefined = readGraphApiKey(),
): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const authorization = getGraphAuthorization(url, apiKey);
  if (authorization) headers.Authorization = authorization;
  return headers;
}

/**
 * The gateway reports "cannot serve this subgraph right now" as HTTP 200 with
 * a GraphQL `errors` array and no `data` (e.g. `subgraph not found: no
 * allocations` or `bad indexers: {…: Unavailable}`).
 */
export function isPrimaryUnavailable(result: {
  data?: unknown;
  errors?: ReadonlyArray<unknown>;
}): boolean {
  return (
    result.data == null &&
    Array.isArray(result.errors) &&
    result.errors.length > 0
  );
}

interface TrovesSubgraphPayload<TData> {
  data?: TData | null;
  errors?: Array<{ message: string }>;
}

async function postTrovesSubgraph<TData>(
  url: string,
  body: string,
  fetchImpl: typeof fetch,
): Promise<TrovesSubgraphPayload<TData>> {
  const response = await fetchImpl(url, {
    method: "POST",
    headers: getTrovesSubgraphHeaders(url),
    body,
  });
  if (!response.ok) {
    throw new Error(
      `Troves subgraph responded ${response.status} ${response.statusText}`,
    );
  }
  return (await response.json()) as TrovesSubgraphPayload<TData>;
}

/**
 * POST a query to the primary endpoint. When a fallback exists and the
 * primary fails (transport error, non-2xx, or `isPrimaryUnavailable`), retry
 * once against the fallback. A failed fallback reports the primary's
 * outcome, which names the endpoint that is supposed to be serving.
 */
export async function queryTrovesSubgraph<TData>(
  endpoints: TrovesSubgraphEndpoints,
  body: string,
  fetchImpl: typeof fetch = fetch,
): Promise<TrovesSubgraphPayload<TData>> {
  let primaryResult: TrovesSubgraphPayload<TData> | undefined;
  let primaryError: unknown;
  try {
    primaryResult = await postTrovesSubgraph<TData>(
      endpoints.primary,
      body,
      fetchImpl,
    );
    if (!isPrimaryUnavailable(primaryResult)) return primaryResult;
  } catch (error) {
    primaryError = error;
  }

  if (endpoints.fallback) {
    try {
      const fallbackResult = await postTrovesSubgraph<TData>(
        endpoints.fallback,
        body,
        fetchImpl,
      );
      if (!isPrimaryUnavailable(fallbackResult)) return fallbackResult;
    } catch {
      // Report the primary's failure below.
    }
  }

  if (primaryResult) return primaryResult;
  throw primaryError;
}
