import { ChainId } from "@/config/chains";

// Mento V3 trove-history subgraph endpoints, keyed by chainId.
//
// Celo mainnet is published to The Graph's decentralized network and is
// queried through the gateway. The subgraph id in that URL is stable across
// version publishes, so redeploying the subgraph in mento-protocol/bold no
// longer requires a change here. (Celo mainnet previously used a Subgraph
// Studio dev endpoint; The Graph Foundation archives Studio deployments that
// exceed its Fair Use Policy, which is why it moved.)
//
// Celo Sepolia stays on Subgraph Studio permanently: the decentralized
// network doesn't support that testnet. A Studio URL's last path segment is
// a literal version label and MUST exist in Studio — `/version/latest` is not
// an alias (#865). Studio also archives the previous version on every new
// deploy, so bumping the Sepolia subgraph means bumping its label below.
const TROVES_SUBGRAPH_URLS: Partial<Record<ChainId, string>> = {
  [ChainId.Celo]:
    "https://gateway.thegraph.com/api/subgraphs/id/F2XjaYabSFhNMKyjnVi6546xu6mQ3grQ4Ti2v2cW9kHD",
  [ChainId.CeloSepolia]:
    "https://api.studio.thegraph.com/query/1724470/mento-troves-celo-sepolia/v0.0.1",
};

export function getTrovesSubgraphUrl(chainId: number): string | undefined {
  return TROVES_SUBGRAPH_URLS[chainId as ChainId];
}

// The gateway is the only subgraph host that takes the API key; Studio dev
// endpoints are unauthenticated. Keying the header off the resolved URL's
// host, rather than off the chain, stops the key being handed to a host that
// never asked for it. Mirrors governance.mento.org's graph-gateway.ts.
const GRAPH_GATEWAY_HOSTNAME = "gateway.thegraph.com";

export function isGraphGatewayUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const { protocol, hostname } = new URL(url);
    // https only: a Bearer token must never go out in cleartext.
    return protocol === "https:" && hostname === GRAPH_GATEWAY_HOSTNAME;
  } catch {
    // A malformed URL shouldn't throw here; the fetch itself will fail and
    // surface through the query's error state.
    return false;
  }
}

/**
 * Bearer token for a subgraph request, or `undefined` when the destination
 * is not the gateway (or no key is configured).
 *
 * `NEXT_PUBLIC_GRAPH_API_KEY` is public browser configuration: The Graph
 * Studio restricts the key by domain, subgraph, and monthly spending limit.
 */
export function getGraphAuthorization(
  url: string | undefined,
  apiKey: string | undefined = process.env.NEXT_PUBLIC_GRAPH_API_KEY,
): string | undefined {
  const key = apiKey?.trim();
  if (!key || !isGraphGatewayUrl(url)) return undefined;
  return `Bearer ${key}`;
}
