"use client";

import { chainIdToChain, MAINNET_CHAIN_IDS } from "@repo/web3";
import { useAccount, useChainId } from "@repo/web3/wagmi";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  cn,
} from "@mento-protocol/ui";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import { useMemo } from "react";
import { ChainIcon } from "@/components/shared/chain-icon";
import { swapAggregatorForChain } from "@/lib/external-links";

/**
 * Swapping happens on an external aggregator, and which one depends on the
 * chain (Squid on Celo, Matcha on Polygon and Monad). A visitor without a
 * connected wallet has no chain, so instead of guessing we list every mainnet
 * chain with its aggregator. Testnets are left out even in testnet mode: the
 * aggregators only trade mainnet liquidity. When a wallet is connected to one
 * of these chains, it is listed first and highlighted.
 */
export function SwapMenu() {
  const { isConnected } = useAccount();
  const currentChainId = useChainId();

  const options = useMemo(() => {
    const chains = MAINNET_CHAIN_IDS.map(
      (chainId) => chainIdToChain[chainId],
    ).filter((chain) => chain !== undefined);
    if (isConnected) {
      chains.sort(
        (a, b) =>
          Number(b.id === currentChainId) - Number(a.id === currentChainId),
      );
    }
    return chains.map((chain) => ({
      chain,
      aggregator: swapAggregatorForChain(chain.id),
      isCurrent: isConnected && chain.id === currentChainId,
    }));
  }, [isConnected, currentChainId]);

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        className="pb-1 text-md font-medium gap-0.5 relative z-10 flex cursor-pointer items-center text-muted-foreground transition-colors outline-none hover:text-foreground data-[state=open]:text-foreground"
        data-testid="swap-menu-trigger"
      >
        Swap
        <ChevronDown className="size-4" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" sideOffset={8} className="w-64 p-2">
        {options.map(({ chain, aggregator, isCurrent }) => (
          <DropdownMenuItem key={chain.id} asChild>
            <a
              href={aggregator.url}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                "gap-3 px-3 py-3 cursor-pointer rounded-md",
                isCurrent && "bg-accent text-accent-foreground",
              )}
            >
              <span aria-hidden="true" className="size-5 inline-flex shrink-0">
                <ChainIcon chainId={chain.id} size={20} />
              </span>
              <span className="flex-1 truncate">{chain.name}</span>
              <span className="text-sm text-muted-foreground">
                {aggregator.name}
              </span>
              <ArrowUpRight className="size-4 shrink-0" aria-hidden="true" />
              <span className="sr-only">
                (swap on {chain.name}, opens {aggregator.name} in a new tab)
              </span>
            </a>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
