"use client";

import { type ReactNode, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Card,
  CardContent,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Skeleton,
  toast,
  TokenIcon,
} from "@mento-protocol/ui";
import {
  formatCollateralAmount,
  formatDebtAmount,
  formatInterestRate,
  formatPrice,
  getDebtTokenConfig,
  getExplorerUrl,
  isTroveOwner,
  type RiskLevel,
  shortenAddress,
  tryClipboardSet,
  useLoanDetails,
  useTroveData,
  useTroveOwner,
} from "@repo/web3";
import { useAccount, useChainId } from "@repo/web3/wagmi";
import { getTokenAddress, type TokenSymbol } from "@mento-protocol/mento-sdk";
import type { Address } from "viem";
import { Check, ChevronLeft, Copy } from "lucide-react";
import { getSupportedDebtTokens } from "@/lib/stability-route";
import { AdjustForm } from "./adjust-form";
import { CloseForm } from "./close-form";
import { RateForm } from "./rate-form";
import { TroveActivityPanel } from "./trove-activity-panel";
import { TroveStatusBadge } from "../shared/trove-status-badge";

const RISK_STATUS_LABELS: Record<
  string,
  { label: string; colorClass: string }
> = {
  healthy: { label: "Active", colorClass: "text-green-500" },
  "at-risk": { label: "At Risk", colorClass: "text-amber-400" },
  liquidatable: { label: "Liquidatable", colorClass: "text-red-500" },
  underwater: { label: "Underwater", colorClass: "text-red-500" },
};

const RISK_STYLES: Record<
  RiskLevel,
  { label: string; textClass: string; bgClass: string; barColor: string }
> = {
  low: {
    label: "Healthy",
    textClass: "text-green-500",
    bgClass: "bg-green-500/10 text-green-500",
    barColor: "bg-green-500",
  },
  medium: {
    label: "Moderate",
    textClass: "text-amber-400",
    bgClass: "bg-amber-400/10 text-amber-400",
    barColor: "bg-amber-400",
  },
  high: {
    label: "At Risk",
    textClass: "text-red-500",
    bgClass: "bg-red-500/10 text-red-500",
    barColor: "bg-red-500",
  },
};

function getLtvPercent(ltv: bigint | null | undefined): number | null {
  if (ltv == null) return null;
  const divisor = 10n ** 18n;
  return Number((ltv * 10000n) / divisor) / 100;
}

function LtvHealthBar({
  ltv,
  risk,
  maxLtv,
}: {
  ltv: bigint | null | undefined;
  risk: RiskLevel | null;
  maxLtv: bigint;
}) {
  const ltvPct = getLtvPercent(ltv);
  const maxLtvPct = getLtvPercent(maxLtv);
  const riskStyle = risk ? RISK_STYLES[risk] : RISK_STYLES.low;

  if (ltvPct == null || maxLtvPct == null) return null;

  const fillWidth = Math.min((ltvPct / maxLtvPct) * 100, 100);

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between">
        <div className="gap-2 flex items-baseline">
          <span
            className={`text-2xl font-bold tracking-tight ${riskStyle.textClass}`}
          >
            {ltvPct.toFixed(1)}%
          </span>
          <span
            className={`rounded px-2 py-0.5 font-mono font-semibold tracking-wider text-[11px] uppercase ${riskStyle.bgClass}`}
          >
            {riskStyle.label}
          </span>
        </div>
        <span className="font-mono text-[11px] text-muted-foreground">
          Liquidation at {maxLtvPct.toFixed(0)}%
        </span>
      </div>
      <div className="h-2 relative w-full overflow-hidden rounded-full bg-muted/50">
        <div
          className={`inset-y-0 left-0 absolute rounded-full transition-all duration-500 ${riskStyle.barColor}`}
          style={{ width: `${fillWidth}%` }}
        />
      </div>
    </div>
  );
}

const MANAGEABLE_STATUSES = new Set(["active", "zombie"]);

function OwnerLink({ owner, chainId }: { owner: string; chainId: number }) {
  return (
    <a
      href={`${getExplorerUrl(chainId)}/address/${owner}`}
      target="_blank"
      rel="noopener noreferrer"
      className="font-mono underline-offset-2 hover:text-foreground hover:underline"
    >
      {shortenAddress(owner, false)}
    </a>
  );
}

function ManagementNotice({ children }: { children: ReactNode }) {
  return (
    <Card className="!gap-0 !py-0">
      <CardContent className="!px-6 py-5">
        <p className="text-sm text-muted-foreground">{children}</p>
      </CardContent>
    </Card>
  );
}

function shortenId(id: string): string {
  if (id.length <= 14) return id;
  return `${id.slice(0, 8)}...${id.slice(-6)}`;
}

interface ManageTroveViewProps {
  troveId: string;
  tokenSymbol?: string;
}

export function ManageTroveView({
  troveId,
  tokenSymbol,
}: ManageTroveViewProps) {
  const router = useRouter();
  const chainId = useChainId();
  const { address: account } = useAccount();
  const [copied, setCopied] = useState(false);
  const [activeTab, setActiveTab] = useState("adjust");
  const closeTabRef = useRef<HTMLButtonElement>(null);
  const supportedDebtTokens = getSupportedDebtTokens(chainId);
  const resolvedDebtToken = tokenSymbol
    ? supportedDebtTokens.find((token) => token.symbol === tokenSymbol)
    : undefined;
  // A token param is always required. Missing token and unrecognised token are
  // both invalid — there is no safe fallback because market selection must be
  // explicit to avoid fetching data from the wrong borrow market.
  const isValidToken = !!tokenSymbol && !!resolvedDebtToken;
  // Use a stable placeholder when invalid so hooks are always called with the
  // same arity (React rules of hooks), but gate the actual fetch via `enabled`.
  const debtToken = resolvedDebtToken ?? getDebtTokenConfig("GBPm");

  const collateralSymbol = debtToken.collateralSymbol;
  const {
    data: troveData,
    isLoading,
    isError,
    error,
  } = useTroveData(isValidToken ? troveId : undefined, debtToken.symbol);
  // The owner comes from TroveNFT.ownerOf only. Management stays hidden until
  // it resolves and matches the connected wallet.
  const {
    data: owner,
    isPending: isOwnerPending,
    isError: isOwnerError,
  } = useTroveOwner(isValidToken ? troveId : undefined, debtToken.symbol);

  const loanDetails = useLoanDetails(
    isValidToken ? (troveData?.collateral ?? null) : null,
    isValidToken ? (troveData?.debt ?? null) : null,
    isValidToken ? (troveData?.annualInterestRate ?? null) : null,
    debtToken.symbol,
  );

  if (!isValidToken) {
    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={() => router.push("/borrow")}
          className="gap-1 text-sm flex items-center text-muted-foreground transition-colors hover:text-foreground"
        >
          <ChevronLeft className="h-4 w-4" />
          Back to Dashboard
        </button>
        <Card>
          <CardContent className="space-y-2 pt-6">
            <p className="font-semibold">Invalid borrow token</p>
            <p className="text-sm text-muted-foreground">
              This trove route is missing a supported debt token for the current
              chain.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const collateralAddress = getTokenAddress(
    chainId,
    collateralSymbol as TokenSymbol,
  ) as Address | undefined;
  const debtTokenAddress = getTokenAddress(
    chainId,
    debtToken.symbol as TokenSymbol,
  ) as Address | undefined;

  const riskStatusConfig = loanDetails?.status
    ? (RISK_STATUS_LABELS[loanDetails.status] ?? {
        label: loanDetails.status,
        colorClass: "text-muted-foreground",
      })
    : null;
  const isZombieTrove = troveData?.status === "zombie";
  const isManageableStatus =
    !!troveData?.status && MANAGEABLE_STATUSES.has(troveData.status);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-4 w-36" />
        <div className="gap-4 flex items-center">
          <Skeleton className="h-10 w-12 rounded-full" />
          <div className="space-y-2">
            <Skeleton className="h-6 w-40" />
            <Skeleton className="h-3 w-28" />
          </div>
        </div>
        <Skeleton className="h-24 w-full rounded-lg" />
        <Skeleton className="h-16 w-full rounded-lg" />
        <Skeleton className="h-64 w-full rounded-lg" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={() => router.push("/borrow")}
          className="gap-1 text-sm flex items-center text-muted-foreground transition-colors hover:text-foreground"
        >
          <ChevronLeft className="h-4 w-4" />
          Back to Dashboard
        </button>
        <Card>
          <CardContent className="space-y-2 pt-6">
            <p className="font-semibold">Failed to load trove</p>
            <p className="text-sm text-destructive">
              Could not fetch data for trove #{troveId}.
            </p>
            {error instanceof Error && (
              <p className="text-xs break-all text-muted-foreground">
                {error.message}
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={() => router.push("/borrow")}
        className="gap-1 text-sm flex items-center text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="h-4 w-4" />
        Back to Dashboard
      </button>

      <div className="gap-4 px-6 py-5 flex flex-wrap items-center justify-between rounded-xl border border-border bg-card">
        <div className="gap-3 flex items-center">
          <div className="h-10 w-12 relative">
            {collateralAddress && (
              <TokenIcon
                token={{
                  address: collateralAddress,
                  symbol: collateralSymbol,
                }}
                size={36}
                className="left-0 top-0 absolute z-10 rounded-full ring-2 ring-background"
              />
            )}
            {debtTokenAddress && (
              <TokenIcon
                token={{
                  address: debtTokenAddress,
                  symbol: debtToken.symbol,
                }}
                size={36}
                className="left-5 top-0 absolute rounded-full ring-2 ring-background"
              />
            )}
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              {collateralSymbol} / {debtToken.symbol}
            </h1>
            <div className="mt-0.5 gap-2 flex items-center">
              <span className="font-mono text-xs text-muted-foreground">
                {shortenId(troveId)}
              </span>
              <button
                type="button"
                onClick={async () => {
                  if (!(await tryClipboardSet(troveId))) {
                    toast.error("Could not copy the trove ID");
                    return;
                  }
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
                className="h-6 w-6 p-0 inline-flex items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
                aria-label="Copy trove ID"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-green-500" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
            <div className="mt-0.5 gap-2 text-xs flex items-center text-muted-foreground">
              <span>Owner</span>
              {owner && !isOwnerError ? (
                <OwnerLink owner={owner} chainId={chainId} />
              ) : isOwnerError ? (
                <span>Unknown</span>
              ) : (
                <Skeleton className="h-3 w-24" />
              )}
            </div>
          </div>
        </div>

        <div className="gap-2 font-mono text-xs flex flex-wrap items-center text-muted-foreground">
          <TroveStatusBadge status={troveData?.status} />
          {!isZombieTrove && riskStatusConfig && (
            <div className="gap-1.5 flex items-center">
              <span
                className={`h-1.5 w-1.5 rounded-full ${riskStatusConfig.colorClass === "text-green-500" ? "bg-green-500" : riskStatusConfig.colorClass === "text-amber-400" ? "bg-amber-400" : "bg-red-500"}`}
              />
              <span className={riskStatusConfig.colorClass}>
                {riskStatusConfig.label}
              </span>
            </div>
          )}
          {(isZombieTrove || (!isZombieTrove && riskStatusConfig)) && (
            <span className="mx-0.5 opacity-30">&middot;</span>
          )}
          Trove #{troveId.slice(2, 6)}
        </div>
      </div>

      {loanDetails && (
        <Card className="!gap-0 !py-0">
          <CardContent className="!px-6 py-5">
            <span className="mb-3 font-mono font-medium tracking-widest block text-[11px] text-muted-foreground uppercase">
              Loan-to-Value
            </span>
            <LtvHealthBar
              ltv={loanDetails.ltv}
              risk={loanDetails.liquidationRisk}
              maxLtv={loanDetails.maxLtv}
            />
          </CardContent>
        </Card>
      )}

      {troveData && (
        <div className="gap-4 md:grid-cols-4 grid grid-cols-2">
          <StatCell
            label="Collateral"
            value={formatCollateralAmount(
              troveData.collateral,
              collateralSymbol,
            )}
          />
          <StatCell
            label="Debt"
            value={formatDebtAmount(troveData.debt, debtToken)}
          />
          <StatCell
            label="Interest Rate"
            value={formatInterestRate(troveData.annualInterestRate)}
          />
          <StatCell
            label="Liq. Price"
            value={formatPrice(
              loanDetails?.liquidationPrice ?? null,
              debtToken,
              collateralSymbol,
            )}
          />
        </div>
      )}

      {isOwnerPending ? (
        <Skeleton className="h-64 w-full rounded-lg" />
      ) : !isManageableStatus ? (
        <ManagementNotice>
          This position is closed and can no longer be managed.
        </ManagementNotice>
      ) : isOwnerError || !owner ? (
        <ManagementNotice>
          The owner of this position couldn&apos;t be confirmed, so management
          is unavailable. Please try again later.
        </ManagementNotice>
      ) : !account ? (
        <ManagementNotice>
          Connect the owner&apos;s wallet to manage this position.
        </ManagementNotice>
      ) : !isTroveOwner(owner, account) ? (
        <ManagementNotice>
          This position belongs to <OwnerLink owner={owner} chainId={chainId} />
          . Only the owner&apos;s wallet can manage it.
        </ManagementNotice>
      ) : (
        <Card className="!gap-0 !py-0">
          <CardContent className="!p-0">
            <Tabs value={activeTab} onValueChange={setActiveTab}>
              <TabsList className="p-0 w-full justify-start rounded-none border-b border-border bg-transparent">
                <TabsTrigger
                  value="adjust"
                  className="px-0 py-4 flex-1 rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none"
                >
                  Adjust Position
                </TabsTrigger>
                <TabsTrigger
                  value="interest-rate"
                  className="px-0 py-4 flex-1 rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none"
                >
                  Interest Rate
                </TabsTrigger>
                <TabsTrigger
                  ref={closeTabRef}
                  value="close"
                  className="px-0 py-4 flex-1 rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none"
                >
                  Close Trove
                </TabsTrigger>
              </TabsList>
              <div className="p-6">
                <TabsContent value="adjust" className="mt-0">
                  {troveData && (
                    <AdjustForm
                      troveId={troveId}
                      troveData={troveData}
                      debtToken={debtToken}
                      collateralSymbol={collateralSymbol}
                      onClosePosition={() => {
                        setActiveTab("close");
                        // The button that was clicked is about to disappear
                        closeTabRef.current?.focus();
                      }}
                    />
                  )}
                </TabsContent>
                <TabsContent value="interest-rate" className="mt-0">
                  {troveData && (
                    <RateForm
                      troveId={troveId}
                      troveData={troveData}
                      debtToken={debtToken}
                    />
                  )}
                </TabsContent>
                <TabsContent value="close" className="mt-0">
                  {troveData && (
                    <CloseForm
                      troveId={troveId}
                      troveData={troveData}
                      debtToken={debtToken}
                      collateralSymbol={collateralSymbol}
                    />
                  )}
                </TabsContent>
              </div>
            </Tabs>
          </CardContent>
        </Card>
      )}

      <TroveActivityPanel
        troveId={troveId}
        debtToken={debtToken}
        collateralSymbol={collateralSymbol}
      />
    </div>
  );
}

function StatCell({ label, value }: { label: string; value: string }) {
  return (
    <Card className="!gap-0 !py-0">
      <CardContent className="!px-4 py-4">
        <span className="font-mono font-medium tracking-widest text-[11px] text-muted-foreground uppercase">
          {label}
        </span>
        <div className="mt-1 font-semibold tracking-tight">{value}</div>
      </CardContent>
    </Card>
  );
}
