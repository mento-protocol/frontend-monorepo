import { getMentoSdk, getPublicClient } from "@/features/sdk";
import { logger } from "@/utils/logger";
import { FPMM_ABI, type Mento } from "@mento-protocol/mento-sdk";
import { useQuery } from "@tanstack/react-query";
import { type Address, erc20Abi, formatUnits } from "viem";
import { useAccount, useChainId } from "wagmi";
import type { ChainId } from "@/config/chains";
import type { PoolDisplay } from "../types";
import { createFreshPoolService } from "../fresh-pool-details";
import {
  createPoolUsdPricingContext,
  getUsdTokenPrices,
  hasUsdPrice,
} from "../usd-quote-metadata";

const POSITION_RETRY_INTERVAL = 5_000;

export interface UserPosition {
  /** Prices are missing for now, or the block is older than the balance */
  isPreliminary: boolean;
  /** The balance that the amounts and the share belong to */
  lpBalance: bigint;
  poolSharePercent: number;
  totalUsdValue: number | null;
  token0: {
    amount: number;
    usdValue: number | null;
    price: number | null;
  };
  token1: {
    amount: number;
    usdValue: number | null;
    price: number | null;
  };
}

/**
 * Oracle prices, which only FPMM pools have. The SDK reports a failed oracle
 * read the same way as a closed market, so both are worth another try.
 */
async function getTokenPrices(sdk: Mento, pool: PoolDisplay, chainId: ChainId) {
  const freshPools = createFreshPoolService(sdk, chainId);
  const details = await freshPools.getPoolDetails(pool.poolAddr);
  if (details.poolType !== "FPMM") return { prices: null, isPending: false };
  const isPriceable = hasUsdPrice(details.token0, details.token1, chainId);
  if (!details.pricing) return { prices: null, isPending: isPriceable };

  const prices = await getUsdTokenPrices({
    token0Address: details.token0,
    token1Address: details.token1,
    oraclePrice: details.pricing.oraclePrice,
    chainId,
    context: createPoolUsdPricingContext(
      { routes: sdk.routes, pools: freshPools },
      chainId,
    ),
  });
  // Null when the pool that gives the EUR price has none right now
  return { prices, isPending: isPriceable && prices === null };
}

interface UseUserPositionParams {
  pool: PoolDisplay;
  lpBalance: bigint | undefined;
  enabled?: boolean;
  chainId?: ChainId;
}

export function useUserPosition({
  pool,
  lpBalance,
  enabled = true,
  chainId,
}: UseUserPositionParams) {
  const { address } = useAccount();
  const walletChainId = useChainId() as ChainId;
  const resolvedChainId = chainId ?? walletChainId;
  const hasBalance = lpBalance !== undefined && lpBalance > 0n;

  return useQuery<UserPosition | null>({
    queryKey: [
      "user-position",
      pool.poolAddr,
      address,
      lpBalance?.toString(),
      resolvedChainId,
    ],
    queryFn: async () => {
      if (!address || !lpBalance || lpBalance <= 0n) return null;

      const sdk = await getMentoSdk(resolvedChainId);
      const publicClient = getPublicClient(resolvedChainId);

      // The user's share is reserves * balance / supply, so all three must
      // belong to the same block. viem would reuse a block number from up
      // to four seconds ago, which can lie before the user's own deposit.
      const poolAddress = pool.poolAddr as Address;
      const blockNumber = await publicClient.getBlockNumber({ cacheTime: 0 });
      const [
        [reserve0, reserve1],
        totalSupply,
        balanceAtBlock,
        { prices, isPending },
      ] = await Promise.all([
        publicClient.readContract({
          address: poolAddress,
          abi: FPMM_ABI,
          functionName: "getReserves",
          blockNumber,
        }) as Promise<readonly [bigint, bigint, bigint]>,
        publicClient.readContract({
          address: poolAddress,
          abi: erc20Abi,
          functionName: "totalSupply",
          blockNumber,
        }),
        publicClient.readContract({
          address: poolAddress,
          abi: erc20Abi,
          functionName: "balanceOf",
          args: [address],
          blockNumber,
        }),
        // The amounts are worth showing without their dollar value
        getTokenPrices(sdk, pool, resolvedChainId).catch((error) => {
          logger.warn(
            `[useUserPosition] No prices for ${pool.poolAddr}:`,
            error,
          );
          return { prices: null, isPending: true };
        }),
      ]);

      // The node that answered has not seen the user's first deposit yet
      if (balanceAtBlock <= 0n) {
        throw new Error(`No LP balance at block ${blockNumber} yet`);
      }
      if (totalSupply <= 0n) return null;

      // Pool share percentage
      const poolSharePercent =
        Number((balanceAtBlock * 10000n) / totalSupply) / 100;

      // User's proportional token amounts
      const userToken0 = (reserve0 * balanceAtBlock) / totalSupply;
      const userToken1 = (reserve1 * balanceAtBlock) / totalSupply;

      const userToken0Amount = Number(
        formatUnits(userToken0, pool.token0.decimals),
      );
      const userToken1Amount = Number(
        formatUnits(userToken1, pool.token1.decimals),
      );

      const token0Price = prices?.token0PriceUsd ?? null;
      const token1Price = prices?.token1PriceUsd ?? null;

      // USD values
      const token0UsdValue =
        token0Price !== null ? userToken0Amount * token0Price : null;
      const token1UsdValue =
        token1Price !== null ? userToken1Amount * token1Price : null;
      const totalUsdValue =
        token0UsdValue !== null && token1UsdValue !== null
          ? token0UsdValue + token1UsdValue
          : null;

      return {
        isPreliminary: isPending || balanceAtBlock !== lpBalance,
        lpBalance: balanceAtBlock,
        poolSharePercent,
        totalUsdValue,
        token0: {
          amount: userToken0Amount,
          usdValue: token0UsdValue,
          price: token0Price,
        },
        token1: {
          amount: userToken1Amount,
          usdValue: token1UsdValue,
          price: token1Price,
        },
      };
    },
    enabled: enabled && hasBalance,
    // Nothing else repeats a failed or preliminary read
    refetchInterval: ({ state }) =>
      state.status === "error" || state.data?.isPreliminary
        ? POSITION_RETRY_INTERVAL
        : false,
    staleTime: 10_000,
    gcTime: 30_000,
  });
}
