"use client";

import { useMemo, useCallback, useEffect, memo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Search, Star, Droplets, RefreshCw, AlertTriangle } from "lucide-react";
import { Button, Input, cn, useDebounce } from "@mento-protocol/ui";
import {
  useAllPoolsList,
  usePoolRewards,
  getPoolRewardKey,
  chainIdToSlug,
  chainIdToChain,
  useVisibleChains,
  ChainId,
  type PoolFilterType,
  type ChainFilterType,
  type PoolDisplay,
} from "@repo/web3";
import { useAccount, useReadContracts } from "@repo/web3/wagmi";
import { ChainIcon } from "../shared/chain-icon";
import { erc20Abi, type Address } from "viem";
import { PoolsTable } from "./pools-table";
import { LiquidityFlowDialog } from "./liquidity-flow-dialog";
import { RewardsCampaignBanner } from "./rewards-campaign-banner";

const filterTabs: { value: PoolFilterType; label: string }[] = [
  { value: "all", label: "All Pools" },
  { value: "positions", label: "My Positions" },
];

const POSITIONS_RETRY_INTERVAL = 10_000;

type BalanceRead =
  // `isOutdated`: kept from an earlier read, because the latest one failed
  | { status: "success"; result: bigint; isOutdated?: boolean }
  | { status: "failure"; error: Error };

function hasFailed(read: BalanceRead): boolean {
  return read.status === "failure" || read.isOutdated === true;
}

/** Both lists answer the same query, so they have the same order. */
function keepLastBalances(previous: unknown, next: unknown): unknown {
  const last = previous as BalanceRead[] | undefined;
  return (next as BalanceRead[]).map((read, index) => {
    const known = last?.[index];
    return read.status === "failure" && known?.status === "success"
      ? { ...known, isOutdated: true }
      : read;
  });
}

function getPositionKey(pool: PoolDisplay): string {
  return `${pool.chainId}:${pool.poolAddr.toLowerCase()}`;
}

export function PoolsView() {
  const visibleChainIds = useVisibleChains("pools");
  const {
    data: pools = [],
    isLoading,
    isFetchingMore,
    isError,
    isPartialError: isPoolsPartialError,
    failedChainIds: failedPoolChainIds,
    refetch,
  } = useAllPoolsList();
  const {
    rewards,
    isLoading: isRewardsLoading,
    isError: isRewardsError,
    failedChainIds: failedRewardChainIds,
    refetch: refetchRewards,
  } = usePoolRewards();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { address, isConnected } = useAccount();

  // Filter state lives in URL so it persists across refresh / share
  const filter: PoolFilterType =
    searchParams.get("type") === "positions" ? "positions" : "all";
  const chainParam = searchParams.get("chain");
  const chainFilter: ChainFilterType =
    chainParam &&
    !Number.isNaN(Number(chainParam)) &&
    visibleChainIds.includes(Number(chainParam) as ChainId)
      ? (Number(chainParam) as ChainId)
      : "all";
  const showRewardsOnly = searchParams.get("rewards") === "1";
  const search = searchParams.get("q") ?? "";
  const [searchQuery, setSearchQuery] = useState(search);
  const chainFilters: { value: ChainFilterType; label: string }[] = [
    { value: "all", label: "All" },
    ...visibleChainIds.map((id) => ({
      value: id as ChainFilterType,
      label: chainIdToChain[id]?.name ?? `Chain ${id}`,
    })),
  ];
  // In a fixed order: the list is sorted by value, and a new order would count
  // as a new query and drop the balances already read
  const positionPools = useMemo(
    () =>
      pools
        .filter((pool) => pool.poolType === "FPMM")
        .map((pool) => ({ ...pool, key: getPositionKey(pool) }))
        .sort((a, b) => a.key.localeCompare(b.key)),
    [pools],
  );
  const positionContracts = useMemo(
    () =>
      positionPools.map((pool) => ({
        abi: erc20Abi,
        address: pool.poolAddr as Address,
        functionName: "balanceOf" as const,
        args: address ? [address] : undefined,
        chainId: pool.chainId,
      })),
    [address, positionPools],
  );
  const {
    data: positionBalances,
    isLoading: isPositionsLoading,
    isError: isPositionsError,
    refetch: refetchPositions,
  } = useReadContracts({
    // One failing chain must not hide the positions on the others
    allowFailure: true,
    contracts: positionContracts,
    query: {
      enabled: isConnected && !!address && positionContracts.length > 0,
      // A retry for one chain must not lose what another chain answered before
      structuralSharing: keepLastBalances,
      // A failed read counts as a result here, so nothing else retries it
      refetchInterval: ({ state }) =>
        state.data?.some(hasFailed) ? POSITIONS_RETRY_INTERVAL : false,
    },
  });
  const { positionBalancesByPool, failedPositionChainIds } = useMemo(() => {
    const balances = new Map<string, bigint>();
    const failedChainIds = new Set<ChainId>();

    positionPools.forEach((pool, index) => {
      const read = positionBalances?.[index];
      if (read?.status === "success") {
        balances.set(pool.key, read.result);
      }
      if (read ? hasFailed(read) : isPositionsError) {
        failedChainIds.add(pool.chainId);
      }
    });

    return {
      positionBalancesByPool: balances,
      failedPositionChainIds: Array.from(failedChainIds),
    };
  }, [positionPools, positionBalances, isPositionsError]);
  const poolsWithPositions = useMemo(() => {
    if (positionBalancesByPool.size === 0) return new Set<string>();

    return new Set(
      Array.from(positionBalancesByPool.entries()).flatMap(
        ([poolKey, balance]) => (balance > 0n ? [poolKey] : []),
      ),
    );
  }, [positionBalancesByPool]);

  useEffect(() => {
    setSearchQuery(search);
  }, [search]);

  const setFilter = useCallback(
    (value: PoolFilterType) => {
      const params = new URLSearchParams(searchParams.toString());
      if (value === "all") params.delete("type");
      else params.set("type", value);
      router.replace(`?${params.toString()}`, { scroll: false });
    },
    [router, searchParams],
  );
  const setChainFilter = useCallback(
    (value: ChainFilterType) => {
      const params = new URLSearchParams(searchParams.toString());
      if (value === "all") params.delete("chain");
      else params.set("chain", String(value));
      router.replace(`?${params.toString()}`, { scroll: false });
    },
    [router, searchParams],
  );
  const setShowRewardsOnly = useCallback(
    (on: boolean) => {
      const params = new URLSearchParams(searchParams.toString());
      if (on) params.set("rewards", "1");
      else params.delete("rewards");
      router.replace(`?${params.toString()}`, { scroll: false });
    },
    [router, searchParams],
  );
  const syncSearch = useCallback(
    (value: string) => {
      const params = new URLSearchParams(searchParams.toString());
      if (value) params.set("q", value);
      else params.delete("q");
      router.replace(`?${params.toString()}`, { scroll: false });
    },
    [router, searchParams],
  );

  useEffect(() => {
    if (searchQuery !== search) {
      syncSearch(searchQuery);
    }
  }, [searchQuery, search, syncSearch]);

  const handleSelectPool = useCallback(
    (pool: PoolDisplay, mode: "deposit" | "manage") => {
      const slug = chainIdToSlug(pool.chainId);
      const modeParam = mode === "manage" ? "?mode=manage" : "";
      router.push(`/pools/${slug}/${pool.poolAddr}${modeParam}`);
    },
    [router],
  );

  const getPoolHref = useCallback(
    (pool: PoolDisplay) =>
      `/pools/${chainIdToSlug(pool.chainId)}/${pool.poolAddr}`,
    [],
  );
  const canApplyRewardsFilter =
    !isRewardsLoading && (!isRewardsError || rewards.size > 0);
  const canApplyPositionsFilter =
    !isConnected ||
    isPositionsLoading ||
    failedPositionChainIds.length === 0 ||
    positionBalancesByPool.size > 0;

  const filteredPools = useMemo(() => {
    let result = pools;

    // Wallet positions filter
    if (filter === "positions") {
      result = result.filter((p) => poolsWithPositions.has(getPositionKey(p)));
    }

    // Chain filter
    if (chainFilter !== "all") {
      result = result.filter((p) => p.chainId === chainFilter);
    }

    // Rewards filter
    if (showRewardsOnly && canApplyRewardsFilter) {
      result = result.filter((p) =>
        rewards.has(getPoolRewardKey(p.chainId, p.poolAddr)),
      );
    }

    // Search
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      result = result.filter(
        (p) =>
          p.token0.symbol.toLowerCase().includes(query) ||
          p.token1.symbol.toLowerCase().includes(query) ||
          p.token0.name.toLowerCase().includes(query) ||
          p.token1.name.toLowerCase().includes(query) ||
          p.poolAddr.toLowerCase().includes(query),
      );
    }

    return result;
  }, [
    pools,
    filter,
    chainFilter,
    showRewardsOnly,
    rewards,
    searchQuery,
    canApplyRewardsFilter,
    poolsWithPositions,
  ]);

  const showPoolsError = isError && pools.length === 0;
  const showNoPools = !isLoading && !isError && pools.length === 0;
  const showPoolsWarning = isPoolsPartialError && pools.length > 0;
  const showRewardsWarning = isRewardsError;
  const showPositionsWarning = isConnected && failedPositionChainIds.length > 0;

  return (
    <>
      <div className="max-w-5xl space-y-4 px-4 pt-6 md:px-0 md:pt-0 flex h-full w-full flex-col">
        {/* Header */}
        <div className="relative">
          <div className="top-decorations after:-top-15 before:-left-5 before:-top-5 before:h-5 before:w-5 after:left-0 after:h-10 after:w-10 md:block hidden before:absolute before:block before:bg-primary after:absolute after:block after:bg-card"></div>
          <div className="p-6 bg-card">
            <span className="font-mono font-medium tracking-widest text-[11px] text-muted-foreground uppercase">
              Liquidity Provision
            </span>
            <h1 className="mt-2 font-bold text-3xl">Pool</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Explore pools across all chains, view on-chain metrics, and
              provide liquidity.
            </p>
          </div>
        </div>

        {/* Rewards Campaign Banner */}
        {rewards.size > 0 && (
          <RewardsCampaignBanner rewards={rewards} pools={pools} />
        )}

        {showPoolsWarning && (
          <InlineWarningCard
            title="Some chain pools could not be loaded"
            description={`Showing the available pools while ${formatChainList(
              failedPoolChainIds,
            )} is unavailable. Retry to refresh the full cross-chain list.`}
            onRetry={() => void refetch()}
          />
        )}

        {showPositionsWarning && (
          <InlineWarningCard
            title="Some of your positions could not be loaded"
            description={`Your balances on ${formatChainList(
              failedPositionChainIds,
            )} are unavailable. Your funds are not affected. Pools you already hold may show Deposit instead of Manage.`}
            onRetry={() => void refetchPositions()}
          />
        )}

        {showRewardsWarning && (
          <InlineWarningCard
            title="Rewards data is partially unavailable"
            description={`Merkl rewards could not be loaded for ${formatChainList(
              failedRewardChainIds,
            )}. Reward badges, the campaign banner, and the Rewards filter may be incomplete until rewards refresh successfully.`}
            onRetry={() => void refetchRewards()}
          />
        )}

        {!showPoolsError && (isLoading || pools.length > 0) && (
          <div className="gap-4 md:flex-row md:items-center md:justify-between flex flex-col">
            <div className="gap-1 flex flex-wrap items-center">
              {/* Pool type filters */}
              {filterTabs.map((tab) => (
                <button
                  type="button"
                  key={tab.value}
                  onClick={() => setFilter(tab.value)}
                  aria-pressed={filter === tab.value}
                  disabled={
                    tab.value === "positions" && !canApplyPositionsFilter
                  }
                  className={cn(
                    "px-3.5 py-1.5 text-xs font-semibold cursor-pointer rounded-lg border-0 transition-colors outline-none",
                    filter === tab.value
                      ? "bg-accent text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                    tab.value === "positions" &&
                      !canApplyPositionsFilter &&
                      "cursor-not-allowed opacity-50 hover:text-muted-foreground",
                  )}
                >
                  {tab.label}
                </button>
              ))}

              {/* Divider */}
              <div className="mx-1 h-5 md:block hidden w-px bg-border" />

              {/* Chain filters (toggles) */}
              {chainFilters.map((cf) => (
                <button
                  type="button"
                  key={String(cf.value)}
                  onClick={() => setChainFilter(cf.value)}
                  aria-pressed={chainFilter === cf.value}
                  className={cn(
                    "gap-1.5 px-3.5 py-1.5 text-xs font-semibold inline-flex cursor-pointer items-center rounded-lg border-0 transition-colors outline-none",
                    chainFilter === cf.value
                      ? "bg-accent text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {cf.value !== "all" && (
                    <ChainIcon chainId={cf.value as ChainId} />
                  )}
                  {cf.label}
                </button>
              ))}

              {/* Divider */}
              <div className="mx-1 h-5 md:block hidden w-px bg-border" />

              {/* Rewards toggle */}
              <button
                type="button"
                onClick={() => setShowRewardsOnly(!showRewardsOnly)}
                disabled={!canApplyRewardsFilter}
                aria-pressed={showRewardsOnly}
                className={cn(
                  "gap-1.5 px-3.5 py-1.5 text-xs font-semibold inline-flex cursor-pointer items-center rounded-lg border-0 transition-colors outline-none",
                  showRewardsOnly
                    ? "bg-accent text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                  !canApplyRewardsFilter &&
                    "cursor-not-allowed opacity-50 hover:text-muted-foreground",
                )}
                aria-busy={isRewardsLoading}
              >
                <Star className="h-3.5 w-3.5" />
                With Rewards
              </button>
            </div>

            <PoolsSearchInput value={searchQuery} onCommit={setSearchQuery} />
          </div>
        )}

        <div className="min-h-0 space-y-3 flex flex-1 flex-col">
          {showPoolsError ? (
            <PoolsErrorState onRetry={() => void refetch()} />
          ) : showNoPools ? (
            <NoPoolsState filter={filter} isConnected={isConnected} />
          ) : (
            <PoolsTable
              pools={filteredPools}
              isLoading={isLoading}
              isFetchingMore={isFetchingMore}
              isPositionsLoading={isConnected && isPositionsLoading}
              onSelectPool={handleSelectPool}
              getPoolHref={getPoolHref}
              positionBalancesByPool={positionBalancesByPool}
              rewards={rewards}
            />
          )}
        </div>
      </div>
      <LiquidityFlowDialog />
    </>
  );
}

const PoolsSearchInput = memo(function PoolsSearchInput({
  value,
  onCommit,
}: {
  value: string;
  onCommit: (value: string) => void;
}) {
  const [inputValue, setInputValue] = useState(value);
  const debouncedValue = useDebounce(inputValue, 150);

  useEffect(() => {
    setInputValue(value);
  }, [value]);

  useEffect(() => {
    if (debouncedValue !== value) {
      onCommit(debouncedValue);
    }
  }, [debouncedValue, onCommit, value]);

  return (
    <div className="relative">
      <Search className="left-3 h-4 w-4 absolute top-1/2 -translate-y-1/2 text-muted-foreground" />
      <Input
        placeholder="Search pools..."
        value={inputValue}
        onChange={(e) => setInputValue(e.target.value)}
        className="h-9 pl-9 md:w-96 w-full"
      />
    </div>
  );
});

function PoolsErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="px-6 py-14 relative overflow-hidden rounded-xl border border-border bg-card text-center">
      <div className="top-0 w-48 absolute left-1/2 h-[2px] -translate-x-1/2 bg-gradient-to-r from-transparent via-destructive/50 to-transparent" />

      <div className="mb-7 flex justify-center">
        <div className="h-14 w-14 flex items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <RefreshCw className="h-7 w-7" />
        </div>
      </div>

      <h2 className="mb-2.5 text-xl font-bold tracking-tight">
        Unable to load pools
      </h2>
      <p className="max-w-sm text-sm leading-relaxed mx-auto text-muted-foreground">
        The pools list could not be loaded right now. Try again in a moment.
      </p>

      <Button onClick={onRetry} size="lg" className="mt-8 gap-2.5">
        <RefreshCw className="h-4 w-4" />
        Retry
      </Button>
    </div>
  );
}

function NoPoolsState({
  filter,
  isConnected,
}: {
  filter: PoolFilterType;
  isConnected: boolean;
}) {
  const isPositionsFilter = filter === "positions";

  return (
    <div className="px-6 py-14 relative overflow-hidden rounded-xl border border-border bg-card text-center">
      <div className="top-0 w-48 absolute left-1/2 h-[2px] -translate-x-1/2 bg-gradient-to-r from-transparent via-primary/50 to-transparent" />

      <div className="mb-7 flex justify-center">
        <div className="h-14 w-14 flex items-center justify-center rounded-full bg-primary/10">
          <Droplets className="h-7 w-7 text-primary" />
        </div>
      </div>

      <h2 className="mb-2.5 text-xl font-bold tracking-tight">
        {isPositionsFilter
          ? isConnected
            ? "No positions found"
            : "Connect wallet to view positions"
          : "No pools found"}
      </h2>
      <p className="max-w-sm text-sm leading-relaxed mx-auto text-muted-foreground">
        {isPositionsFilter
          ? isConnected
            ? "No pools match your current position filters yet. Add liquidity to a pool and it will appear here."
            : "Your positions are tied to your connected wallet. Connect a wallet to filter the list down to pools you already hold."
          : "No pools match your current filters. Try adjusting your search or filter criteria."}
      </p>
    </div>
  );
}

function InlineWarningCard({
  title,
  description,
  onRetry,
}: {
  title: string;
  description: string;
  onRetry: () => void;
}) {
  return (
    <div className="gap-3 px-4 py-3 md:flex-row md:items-center md:justify-between border-amber-500/20 bg-amber-500/8 text-sm flex flex-col border">
      <div className="gap-3 flex items-start">
        <div className="mt-0.5 h-8 w-8 bg-amber-500/12 text-amber-400 flex shrink-0 items-center justify-center rounded-full">
          <AlertTriangle className="h-4 w-4" />
        </div>
        <div>
          <p className="font-medium text-foreground">{title}</p>
          <p className="mt-0.5 text-muted-foreground">{description}</p>
        </div>
      </div>
      <Button
        variant="outline"
        size="sm"
        className="gap-1.5 border-amber-500/20 hover:bg-amber-500/8 self-start bg-transparent"
        onClick={onRetry}
      >
        <RefreshCw className="h-3.5 w-3.5" />
        Retry
      </Button>
    </div>
  );
}

function formatChainList(chainIds: ChainId[]): string {
  if (chainIds.length === 0) return "one or more chains";
  const names = chainIds.map(
    (chainId) => chainIdToChain[chainId]?.name ?? `Chain ${chainId}`,
  );
  const [first, second] = names;
  const last = names.at(-1);

  if (names.length === 1 && first) return first;
  if (names.length === 2 && first && second) return `${first} and ${second}`;
  if (last) return `${names.slice(0, -1).join(", ")}, and ${last}`;

  return "one or more chains";
}
