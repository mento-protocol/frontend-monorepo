"use client";

import {
  getTokenBySymbol,
  getTokenDecimals,
  getTokenOptionsByChainId,
} from "@/config/tokens";
import { useAccountBalances } from "@/features/accounts/use-account-balances";
import { formatBalance, formatWithMaxDecimals } from "@/features/swap/utils";
import { TokenSymbol } from "@mento-protocol/mento-sdk";
import { TokenIcon } from "@mento-protocol/ui";
import { useAccount, useChainId } from "wagmi";

export function BalancesSummary() {
  const { address } = useAccount();
  const chainId = useChainId();
  const {
    data: balances,
    isLoading,
    isPlaceholderData,
    isError,
  } = useAccountBalances({
    address: address,
    chainId: chainId,
  });

  const tokenSymbols = balances ? (Object.keys(balances) as TokenSymbol[]) : [];

  const unreadTokens = balances
    ? getTokenOptionsByChainId(chainId).filter(
        (symbol) => balances[symbol] === undefined,
      )
    : [];

  if (isLoading || (address && isPlaceholderData)) {
    return (
      <div className="space-y-2 flex flex-col">
        <p className="text-sm text-muted-foreground">Loading balances...</p>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="space-y-2 flex flex-col">
        <p className="text-sm text-destructive">Error fetching balances.</p>
      </div>
    );
  }

  if (
    !balances ||
    (unreadTokens.length === 0 &&
      tokenSymbols.every((symbol) => balances[symbol] === "0"))
  ) {
    return (
      <div className="space-y-2 flex flex-col">
        <p className="text-sm text-muted-foreground">No balances to display</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {tokenSymbols.map((symbol) => {
        const balanceValue = balances[symbol];
        const decimals = getTokenDecimals(symbol, chainId);
        const balance = formatBalance(balanceValue ?? "0", decimals);
        const formattedBalance = formatWithMaxDecimals(balance);
        if (balance !== "0") {
          const token = getTokenBySymbol(symbol, chainId);

          // If token details aren't loaded yet, show with fallback
          const tokenData = token ?? {
            address: "0x0000000000000000000000000000000000000000",
            symbol,
            name: symbol,
            decimals: decimals ?? 18,
          };

          return (
            formattedBalance !== "0" && (
              <div
                key={symbol}
                className="gap-3 px-4 py-1 text-sm font-medium flex items-center text-foreground"
                data-testid={`walletSettings_${tokenData.symbol}_balance`}
              >
                <TokenIcon token={tokenData} className="h-6 w-6 p-1" />
                <span className="truncate">{formattedBalance}</span>
              </div>
            )
          );
        }
        return null;
      })}
      {unreadTokens.length > 0 && (
        <p className="px-4 text-sm text-destructive">
          {unreadTokens.length > 3
            ? `The balances of ${unreadTokens.length} tokens could not be loaded.`
            : `Could not load the balance of ${unreadTokens.join(", ")}.`}
        </p>
      )}
    </div>
  );
}
