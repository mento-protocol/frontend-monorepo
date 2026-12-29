import { BALANCE_STALE_TIME } from "@/config/constants";
import { getTokenOptionsByChainId } from "@/config/tokens";
import { getPublicClient } from "@/features/sdk";
import { validateAddress } from "@/utils/addresses";
import { logger } from "@/utils/logger";
import { getTokenAddress, TokenSymbol } from "@mento-protocol/mento-sdk";
import { useQuery } from "@tanstack/react-query";
import { type Address, erc20Abi } from "viem";

/**
 * Account balances mapped by token symbol
 * Token symbols are dynamically determined from the SDK.
 * A token whose balance could not be read is missing: it is not zero.
 */
export type AccountBalances = Partial<Record<TokenSymbol, string>>;

interface UseAccountBalancesParams {
  address?: string;
  chainId?: number;
}

// Adapted from the original fetch-balances.ts
async function getTokenBalance({
  address,
  chainId,
  tokenSymbol,
}: {
  address: string;
  chainId: number;
  tokenSymbol: TokenSymbol;
}): Promise<string> {
  const tokenAddress = getTokenAddress(chainId, tokenSymbol);
  if (!tokenAddress) {
    throw new Error(
      `${tokenSymbol} token address not found on chain ${chainId}`,
    );
  }
  const publicClient = getPublicClient(chainId);
  try {
    const balance = await publicClient.readContract({
      address: tokenAddress as Address,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [address as Address],
    });
    return balance.toString();
  } catch (error) {
    logger.error(
      `Error on getting balance of '${tokenSymbol}' token. Address: ${address}, ChainId: ${chainId}`,
      {
        error,
      },
    );
    // Re-throw to let React Query handle the error for this specific query part if needed,
    // or return a default/error indicator string if you want to show partial success.
    // For now, re-throwing to make it clear that this specific token balance fetch failed.
    // _fetchAccountBalances will handle this with Promise.allSettled.
    throw new Error(`Failed to fetch balance for ${tokenSymbol}`, {
      cause: error,
    });
  }
}

// Adapted from the original fetch-balances.ts
async function _fetchAccountBalances(
  address: string,
  chainId: number,
): Promise<AccountBalances> {
  validateAddress(address, "_fetchAccountBalancesRQ"); // Renamed for clarity
  const tokenBalances: AccountBalances = {};
  const tokenOptions = getTokenOptionsByChainId(chainId);

  const balancePromises = tokenOptions.map(async (tokenSymbol) => {
    const balance = await getTokenBalance({ address, chainId, tokenSymbol });
    return { tokenSymbol, balance };
  });

  const results = await Promise.allSettled(balancePromises);

  tokenOptions.forEach((tokenSymbol, index) => {
    const result = results[index];
    if (result?.status === "fulfilled") {
      tokenBalances[tokenSymbol] = result.value.balance;
    } else {
      // Log individual token fetch errors but don't let one fail all others.
      logger.warn(
        `Failed to fetch balance for token: ${tokenSymbol}. Reason:`,
        result?.reason,
      );
    }
  });

  if (
    tokenOptions.length > 0 &&
    results.every((result) => result.status === "rejected")
  ) {
    throw new Error(`Failed to fetch every token balance on chain ${chainId}`);
  }

  return tokenBalances;
}

export function useAccountBalances({
  address,
  chainId,
}: UseAccountBalancesParams) {
  return useQuery<AccountBalances, Error>({
    queryKey: ["accountBalances", { address, chainId }],
    queryFn: async () => {
      if (!address || !chainId) {
        const empty: AccountBalances = {} as AccountBalances;
        for (const symbol of getTokenOptionsByChainId(chainId ?? 0))
          empty[symbol] = "0";
        return empty;
      }
      return _fetchAccountBalances(address, chainId);
    },
    staleTime: BALANCE_STALE_TIME,
    enabled: !!address && !!chainId,
    placeholderData: () => {
      const placeholder: AccountBalances = {} as AccountBalances;
      for (const symbol of getTokenOptionsByChainId(chainId ?? 0))
        placeholder[symbol] = "0";
      return placeholder;
    },
    retry: 1,
  });
}
