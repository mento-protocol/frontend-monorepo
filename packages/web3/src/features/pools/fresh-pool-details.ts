import type { ChainId } from "@/config/chains";
import { getPublicClient } from "@/features/sdk";
import { PoolService, type Mento, type Pool } from "@mento-protocol/mento-sdk";

/**
 * The SDK keeps every `getPoolDetails` result for as long as its instance
 * lives, and the app keeps one instance per chain for the whole tab. Reserves,
 * prices and rebalancing state read through it never change after page load.
 *
 * This service starts with no details, so each one it reads is current. It
 * takes the list of pools from the shared instance, because finding the pools
 * is expensive and their addresses do not change.
 */
class FreshPoolService extends PoolService {
  constructor(
    private readonly sdk: Pick<Mento, "pools">,
    chainId: ChainId,
  ) {
    super(
      getPublicClient(chainId) as ConstructorParameters<typeof PoolService>[0],
      chainId,
    );
  }

  override getPools(): Promise<Pool[]> {
    return this.sdk.pools.getPools();
  }
}

/** Create one per fetch. Reusing it brings the stale values back. */
export function createFreshPoolService(
  sdk: Pick<Mento, "pools">,
  chainId: ChainId,
): PoolService {
  return new FreshPoolService(sdk, chainId);
}
