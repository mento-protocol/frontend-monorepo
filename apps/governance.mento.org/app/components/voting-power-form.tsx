"use client";
import {
  useAvailableToWithdraw,
  useLockedAmount,
  useLockInfo,
  useLocksByAccount,
} from "@/contracts/locking";
import {
  Button,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  cn,
  IconLoading,
} from "@mento-protocol/ui";
import { useAccount, useTokens } from "@repo/web3";
import { useMemo, useRef, useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { formatUnits } from "viem";
import { useVeMentoDelegationSummary } from "../hooks/use-ve-mento-delegation-summary";
import { CreateLockProvider } from "./lock/create-lock-provider";
import { LockFormFields, LockFormFieldsRef } from "./lock/lock-form-fields";
import { LockingButton } from "./lock/locking-button";
import { WithdrawButton } from "./withdraw-button";
import spacetime from "spacetime";
import {
  LOCKING_AMOUNT_FORM_KEY,
  LOCKING_DELEGATE_ADDRESS_FORM_KEY,
  LOCKING_DELEGATE_ENABLED_FORM_KEY,
  LOCKING_UNLOCK_DATE_FORM_KEY,
  MIN_LOCK_PERIOD_WEEKS,
} from "@/contracts/locking";

export default function VotingPowerForm() {
  const { address } = useAccount();
  const { isLoading, refetch } = useLockInfo(address);

  const {
    mentoBalance,
    veMentoBalance,
    isBalanceUnknown,
    isBalanceError,
    refetchBalances,
  } = useTokens();
  const { locks, refetch: refetchLocks } = useLocksByAccount({
    account: address,
  });

  // Get on-chain withdrawable principal
  const { availableToWithdraw } = useAvailableToWithdraw();
  // Get on-chain currently locked principal from Locking.locked(address)
  const { data: lockedAmount = 0n, refetch: refetchLockedAmount } =
    useLockedAmount();

  // Use shared hook to compute delegated, received, and own veMENTO totals
  const { delegatedOutVe, ownVe } = useVeMentoDelegationSummary({
    locks,
    address,
  });

  // Calculate lock type totals with correct semantics
  const summary = useMemo(() => {
    if (!locks || !address) {
      return {
        lockedMento: 0,
        ownVe: 0,
        receivedVe: 0,
        delegatedOutVe: 0,
        totalVe: 0,
        withdrawableMento: 0,
      };
    }

    // Total ve = wallet balanceOf (current effective voting power) - source of truth
    const totalVe = Number(formatUnits(veMentoBalance.value, 18));

    // Derive received veMENTO from on-chain balance for accuracy
    // balanceOf = ownVe (kept for self) + receivedVe (from others)
    // Note: delegatedOutVe is NOT in balanceOf - it's in the delegate's balance
    const derivedReceivedVe = Math.max(0, totalVe - ownVe);

    // Withdrawable principal from contract (keeps button and summary in sync)
    const withdrawableMento = Number(
      formatUnits(availableToWithdraw ?? 0n, 18),
    );

    return {
      lockedMento: Number(formatUnits(lockedAmount, 18)),
      ownVe,
      receivedVe: derivedReceivedVe,
      delegatedOutVe,
      totalVe,
      withdrawableMento,
    };
  }, [
    locks,
    address,
    veMentoBalance.value,
    availableToWithdraw,
    lockedAmount,
    delegatedOutVe,
    ownVe,
  ]);

  // Helper to get first valid Wednesday
  const getFirstWednesdayAfterMinPeriod = () => {
    let targetDate = spacetime.now().add(MIN_LOCK_PERIOD_WEEKS, "week");
    while (targetDate.day() !== 3) {
      targetDate = targetDate.add(1, "day");
    }
    return targetDate.toNativeDate();
  };

  const methods = useForm({
    defaultValues: {
      [LOCKING_AMOUNT_FORM_KEY]: "",
      [LOCKING_UNLOCK_DATE_FORM_KEY]: getFirstWednesdayAfterMinPeriod(),
      [LOCKING_DELEGATE_ENABLED_FORM_KEY]: false,
      [LOCKING_DELEGATE_ADDRESS_FORM_KEY]: "",
    },
  });

  // Format summary values for display
  const formattedLockedMento = useMemo(() => {
    return summary.lockedMento.toLocaleString();
  }, [summary.lockedMento]);

  const formattedTotalVeMento = useMemo(() => {
    return summary.totalVe.toLocaleString();
  }, [summary.totalVe]);

  // State for veMENTO display
  const [veMentoReceived, setVeMentoReceived] = useState(0);
  const [isCalculating, setIsCalculating] = useState(false);

  // Ref for focusing the lock form input
  const lockFormRef = useRef<LockFormFieldsRef>(null);

  // Check if user has no locks, no veMENTO, and no locked MENTO
  const hasNoLocks =
    !isBalanceUnknown && summary.lockedMento === 0 && summary.totalVe === 0;

  const formattedVeMentoReceived = useMemo(() => {
    return isCalculating ? "..." : veMentoReceived.toLocaleString();
  }, [veMentoReceived, isCalculating]);

  if (!address) {
    return (
      <div className="flex items-center justify-center">
        Please connect your wallet to view your voting power
      </div>
    );
  }

  return (
    <FormProvider {...methods}>
      <CreateLockProvider
        onLockConfirmation={() => {
          refetch();
          refetchLockedAmount();
        }}
      >
        <div className="gap-8 md:gap-20 lg:flex-row flex flex-col">
          <Card className="lg:min-w-[420px] xl:max-w-[60%] w-full border-border">
            <CardHeader className="text-2xl font-medium">Lock MENTO</CardHeader>
            <CardContent>
              <LockFormFields
                ref={lockFormRef}
                mentoBalance={isBalanceUnknown ? undefined : mentoBalance.value}
                currentAddress={address}
                amountLabel="MENTO to lock"
                amountPlaceholder="0"
                amountInputTestId="lockAmountInput"
                datePickerTestId="datepickerButton"
                onVeMentoCalculated={(veMento, isCalculating) => {
                  setVeMentoReceived(veMento);
                  setIsCalculating(isCalculating);
                }}
              />
              <div className="mb-2 mt-8 text-sm flex justify-between">
                <span className="text-muted-foreground">
                  You receive veMENTO
                </span>
                <span data-testid="veMentoReceiveLabel">
                  {formattedVeMentoReceived} veMENTO
                </span>
              </div>
            </CardContent>
            <CardFooter className="mt-auto">
              <LockingButton />
            </CardFooter>
          </Card>

          <Card className="md:h-[480px] md:min-w-[494px] xl:max-w-[40%] w-full border-border">
            <CardHeader className="text-2xl font-medium">
              Locks Summary
            </CardHeader>
            <>
              <CardContent
                className={cn(
                  isLoading && "flex h-full items-center justify-center",
                )}
              >
                {isLoading && <IconLoading />}

                {!isLoading && (
                  <div className="gap-4 flex flex-col">
                    {/* Locked MENTO */}
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">
                        Locked MENTO
                      </span>
                      <span data-testid="totalLockedMentoLabel">
                        {formattedLockedMento}
                      </span>
                    </div>
                    <hr className="border-border" />

                    {/* veMENTO from your own locks / veMENTO */}
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">
                        {summary.receivedVe === 0
                          ? "veMENTO"
                          : "veMENTO from your own locks"}
                      </span>
                      <span data-testid="ownLocksVeMentoLabel">
                        {summary.ownVe.toLocaleString()}
                      </span>
                    </div>
                    <hr className="border-border" />

                    {/* Delegated veMENTO - only show if > 0 */}
                    {summary.delegatedOutVe > 0 && (
                      <>
                        <div className="flex items-center justify-between">
                          <div className="gap-2 flex items-center">
                            <span className="text-muted-foreground">
                              Delegated veMENTO
                            </span>
                          </div>
                          <span data-testid="delegatedVeMentoLabel">
                            {summary.delegatedOutVe.toLocaleString()}
                          </span>
                        </div>
                        <hr className="border-border" />
                      </>
                    )}

                    {isBalanceError && (
                      <>
                        <p className="text-sm text-destructive">
                          veMENTO you received from others could not be loaded.
                        </p>
                        <hr className="border-border" />
                      </>
                    )}

                    {/* Received veMENTO - only show if > 0 */}
                    {summary.receivedVe > 0 && (
                      <>
                        <div className="flex items-center justify-between">
                          <div className="gap-2 flex items-center">
                            <span className="text-muted-foreground">
                              Received veMENTO
                            </span>
                          </div>
                          <span data-testid="receivedVeMentoLabel">
                            {summary.receivedVe.toLocaleString()}
                          </span>
                        </div>
                        <hr className="border-border" />
                      </>
                    )}

                    {/* Total veMENTO - only show if there's received veMENTO */}
                    {summary.receivedVe > 0 && (
                      <>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">
                            Total veMENTO
                          </span>
                          <span data-testid="totalVeMentoLabel">
                            {formattedTotalVeMento}
                          </span>
                        </div>
                        <hr className="border-border" />
                      </>
                    )}

                    {/* Withdrawable MENTO */}
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">
                        Withdrawable MENTO
                      </span>
                      <span data-testid="withdrawableMentoLabel">
                        {summary.withdrawableMento.toLocaleString()}
                      </span>
                    </div>
                  </div>
                )}
              </CardContent>
              <CardFooter className="gap-4 mt-auto flex flex-col">
                {!isLoading && hasNoLocks && (
                  <div className="gap-4 flex w-full flex-col justify-end">
                    <Button
                      type="button"
                      onClick={() => lockFormRef.current?.focusAmountInput()}
                      variant="default"
                      size="lg"
                      className="w-full"
                    >
                      Create a new lock
                    </Button>
                  </div>
                )}
                <WithdrawButton
                  onWithdrawSuccess={() => {
                    refetch();
                    refetchLockedAmount();
                    refetchBalances();
                    refetchLocks();
                  }}
                />
              </CardFooter>
            </>
          </Card>
        </div>
      </CreateLockProvider>
    </FormProvider>
  );
}
