"use client";
import {
  DEFAULT_LOCKING_CLIFF,
  LOCKING_AMOUNT_FORM_KEY,
  LOCKING_DELEGATE_ADDRESS_FORM_KEY,
  LOCKING_DELEGATE_ENABLED_FORM_KEY,
  LOCKING_DURATION_FORM_KEY,
  LOCKING_UNLOCK_DATE_FORM_KEY,
  MAX_LOCKING_DURATION_WEEKS,
  MIN_LOCK_PERIOD_WEEKS,
  useLockCalculation,
} from "@/contracts/locking";
import { LockWithExpiration } from "@/contracts/types";
import {
  Checkbox,
  CoinInput,
  Datepicker,
  Input,
  Label,
  Slider,
  useDebounce,
} from "@mento-protocol/ui";
import { isValidAddress } from "@repo/web3";
import {
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { Controller, useForm, useFormContext } from "react-hook-form";
import spacetime from "spacetime";
import { formatUnits, parseEther } from "viem";

export const LOCKING_BALANCE_UNKNOWN_ERROR = "balanceUnknown";
const LOCK_AMOUNT_FORMAT = /^(?:\d+)(?:\.\d{1,18})?$/;

// Helper function to calculate the first valid Wednesday
const getFirstWednesdayAfterMinPeriod = () => {
  let targetDate = spacetime.now().add(MIN_LOCK_PERIOD_WEEKS, "week");
  while (targetDate.day() !== 3) {
    targetDate = targetDate.add(1, "day");
  }
  return targetDate.toNativeDate();
};

export function validateAmountWithinBalance(
  value: unknown,
  mentoBalance: bigint,
) {
  if (value === undefined || value === null || value === "") return true;
  const normalized = String(value);
  if (!LOCK_AMOUNT_FORMAT.test(normalized)) return true;
  return parseEther(normalized) <= mentoBalance || "Insufficient balance";
}

interface LockFormFieldsProps {
  /** Undefined while the balance is not known */
  mentoBalance: bigint | undefined;
  lock?: LockWithExpiration;
  currentAddress?: string;
  amountLabel?: string;
  amountPlaceholder?: string;
  amountInputTestId?: string;
  datePickerTestId?: string;
  onVeMentoCalculated?: (veMento: number, isCalculating: boolean) => void;
}

export interface LockFormFieldsRef {
  focusAmountInput: () => void;
}

export const LockFormFields = forwardRef<
  LockFormFieldsRef,
  LockFormFieldsProps
>(function LockFormFields(
  {
    mentoBalance,
    lock,
    currentAddress,
    amountLabel = "MENTO to lock",
    amountPlaceholder = "0",
    amountInputTestId = "lockAmountInput",
    datePickerTestId = "datepickerButton",
    onVeMentoCalculated,
  },
  ref,
) {
  const existingMethods = useFormContext();
  const localMethods = useForm({
    mode: "onChange",
    defaultValues: {
      [LOCKING_AMOUNT_FORM_KEY]: "",
      [LOCKING_UNLOCK_DATE_FORM_KEY]: "",
      [LOCKING_DELEGATE_ENABLED_FORM_KEY]: false,
      [LOCKING_DELEGATE_ADDRESS_FORM_KEY]: "",
    },
  });

  const methods = existingMethods || localMethods;
  const { register, control, watch, setValue, trigger } = methods;
  const delegateEnabled = watch(LOCKING_DELEGATE_ENABLED_FORM_KEY);
  const amountToLock = watch(LOCKING_AMOUNT_FORM_KEY);
  const unlockDate = watch(LOCKING_UNLOCK_DATE_FORM_KEY);
  const delegateAddress = watch(LOCKING_DELEGATE_ADDRESS_FORM_KEY);

  // Set up registration for amount field
  const amountRegister = register(LOCKING_AMOUNT_FORM_KEY, {
    validate: {
      format: (v) => {
        if (v === undefined || v === null || v === "") return true;
        // Require a valid decimal number, with optional fractional part of 1-18 digits (no trailing dot like "0.")
        return LOCK_AMOUNT_FORMAT.test(v) || "Invalid amount format";
      },
      // Its own type, so that the lock button does not call it insufficient
      [LOCKING_BALANCE_UNKNOWN_ERROR]: (v) =>
        mentoBalance !== undefined ||
        !(Number(v) > 0) ||
        "Your balance is not loaded",
      max: (v) =>
        mentoBalance === undefined ||
        validateAmountWithinBalance(v, mentoBalance),
      min: (v) => {
        if (v === undefined || v === null || v === "") return true;
        const amount = Number(v);

        // For lock updates, allow 0 or >= 1
        if (lock) {
          if (amount === 0) return true;
          if (amount >= 1) return true;
          return "Amount must be at least 1 MENTO";
        }

        // For new locks, require >= 1
        if (amount < 1) {
          return "Amount must be at least 1 MENTO";
        }

        // Additional check: ensure the parsed value is valid and meets minimum
        try {
          const normalized = String(v).trim();
          if (normalized === "" || normalized === "0") return true;
          const parsed = parseEther(normalized);
          const minAmount = parseEther("1");
          if (parsed < minAmount && parsed > 0n) {
            return "Amount rounds to less than 1 MENTO";
          }
        } catch {
          return "Invalid amount";
        }

        return true;
      },
    },
  });

  useEffect(() => {
    void trigger(LOCKING_AMOUNT_FORM_KEY);
  }, [mentoBalance, trigger]);

  // Set up registration for delegate address without attaching RHF's onChange to avoid conflicts
  const delegateRegister = register(LOCKING_DELEGATE_ADDRESS_FORM_KEY, {
    validate: (val) => {
      if (!delegateEnabled) return true;
      return isValidAddress(val) || "Invalid address";
    },
  });

  const [sliderIndex, setSliderIndex] = useState(0);
  const delegateFieldId = useId();
  const hasInitializedRef = useRef(false);
  const amountInputRef = useRef<HTMLInputElement>(null);

  // Expose focusAmountInput method to parent
  useImperativeHandle(ref, () => ({
    focusAmountInput: () => {
      amountInputRef.current?.focus();
    },
  }));

  const minLockDate = useMemo(() => getFirstWednesdayAfterMinPeriod(), []);

  const validWednesdays = useMemo(() => {
    const wednesdays: Date[] = [];
    const startDate = getFirstWednesdayAfterMinPeriod();
    const maxWeeks = lock
      ? MAX_LOCKING_DURATION_WEEKS - 1
      : MAX_LOCKING_DURATION_WEEKS;

    for (let i = 0; i < maxWeeks - 1; i++) {
      const wednesday = spacetime(startDate).add(i, "week").toNativeDate();
      wednesdays.push(wednesday);
    }
    return wednesdays;
  }, [lock]);

  const maxDate = useMemo(() => {
    return validWednesdays.length > 0
      ? validWednesdays[validWednesdays.length - 1]!
      : spacetime.now().add(MAX_LOCKING_DURATION_WEEKS, "weeks").toNativeDate();
  }, [validWednesdays]);

  const minSelectableIndex = useMemo(() => {
    if (!lock?.expiration || validWednesdays.length === 0) return 0;
    const expirationTime = lock.expiration.getTime();
    const idx = validWednesdays.findIndex(
      (date) => date.getTime() >= expirationTime,
    );
    return idx >= 0 ? idx : validWednesdays.length - 1;
  }, [lock?.expiration, validWednesdays]);

  const isDateDisabled = (date: Date) => {
    if (validWednesdays.length === 0) return true;

    const normalizeDate = (d: Date) => {
      const normalized = new Date(d);
      normalized.setHours(0, 0, 0, 0);
      return normalized.getTime();
    };

    const dateTime = normalizeDate(date);
    const minDate = validWednesdays[0]!;
    const minDateTime = normalizeDate(minDate);
    const maxDateTime = normalizeDate(maxDate);

    const isBeforeMin = dateTime < minDateTime;
    const isAfterMax = dateTime > maxDateTime;
    const isNotWednesday = spacetime(date).day() !== 3;
    const isBeforeCurrentExpiration = lock?.expiration
      ? dateTime < normalizeDate(new Date(lock.expiration))
      : false;

    return (
      isBeforeMin || isAfterMax || isNotWednesday || isBeforeCurrentExpiration
    );
  };

  const isDelegatedToOther = useMemo(() => {
    if (!lock || !currentAddress) return false;
    const me = (currentAddress ?? "").toLowerCase();
    const delegate = (lock.delegate?.id ?? "").toLowerCase();
    return Boolean(delegate) && delegate !== me;
  }, [currentAddress, lock]);

  useEffect(() => {
    if (lock && validWednesdays.length > 0) {
      setValue(LOCKING_AMOUNT_FORM_KEY, "");

      const currentExpiration = lock.expiration;
      const exactIdx = validWednesdays.findIndex(
        (d) => d.getTime() === currentExpiration.getTime(),
      );

      if (exactIdx >= 0) {
        const idx = Math.max(exactIdx, minSelectableIndex);
        setValue(LOCKING_UNLOCK_DATE_FORM_KEY, validWednesdays[idx]);
        setSliderIndex(idx);
      } else {
        const closestWednesday = validWednesdays.reduce((prev, curr) => {
          if (!prev) return curr;
          return Math.abs(curr.getTime() - currentExpiration.getTime()) <
            Math.abs(prev.getTime() - currentExpiration.getTime())
            ? curr
            : prev;
        }, validWednesdays[0]);

        const closestIdx = closestWednesday
          ? validWednesdays.findIndex(
              (d) => d.getTime() === closestWednesday.getTime(),
            )
          : -1;

        const idx = Math.max(
          closestIdx >= 0 ? closestIdx : 0,
          minSelectableIndex,
        );
        setValue(LOCKING_UNLOCK_DATE_FORM_KEY, validWednesdays[idx]);
        setSliderIndex(idx);
      }

      // Initialize delegate fields based on existing lock
      // Only set delegate fields if delegated to someone other than self
      if (isDelegatedToOther) {
        setValue(LOCKING_DELEGATE_ENABLED_FORM_KEY, true, {
          shouldValidate: true,
        });
        setValue(LOCKING_DELEGATE_ADDRESS_FORM_KEY, lock.delegate.id, {
          shouldValidate: true,
        });
      } else {
        setValue(LOCKING_DELEGATE_ENABLED_FORM_KEY, false, {
          shouldValidate: true,
        });
        setValue(LOCKING_DELEGATE_ADDRESS_FORM_KEY, "", {
          shouldValidate: true,
        });
      }
    } else if (
      !lock &&
      validWednesdays.length > 0 &&
      !hasInitializedRef.current
    ) {
      // Ensure date is set to first valid Wednesday if not already set (only once)
      setValue(LOCKING_UNLOCK_DATE_FORM_KEY, validWednesdays[0], {
        shouldValidate: true,
      });
      setSliderIndex(0);
      hasInitializedRef.current = true;
    }
  }, [lock, validWednesdays, setValue, minSelectableIndex, isDelegatedToOther]);

  const currentDateIndex = useMemo(() => {
    if (!unlockDate || validWednesdays.length === 0) return 0;

    const unlockTime = unlockDate.getTime();
    const exactIndex = validWednesdays.findIndex(
      (date) => date.getTime() === unlockTime,
    );

    if (exactIndex >= 0) return exactIndex;

    let closestIndex = 0;
    let minDiff = Math.abs(validWednesdays[0]!.getTime() - unlockTime);

    for (let i = 1; i < validWednesdays.length; i++) {
      const diff = Math.abs(validWednesdays[i]!.getTime() - unlockTime);
      if (diff < minDiff) {
        minDiff = diff;
        closestIndex = i;
      }
    }

    return closestIndex;
  }, [unlockDate, validWednesdays]);

  useEffect(() => {
    setSliderIndex((prev) => {
      const next = Math.max(currentDateIndex, minSelectableIndex);
      return next !== prev ? next : prev;
    });
  }, [currentDateIndex, minSelectableIndex]);

  const { lockDurationInWeeks, lockDurationDisplay } = useMemo(() => {
    if (!unlockDate)
      return {
        lockDurationInWeeks: 0,
        lockDurationDisplay: "0 weeks",
      };

    const now = new Date();
    const timeDiff = unlockDate.getTime() - now.getTime();
    const daysDiff = Math.ceil(timeDiff / (1000 * 60 * 60 * 24));
    const weeksDiff = Math.ceil(daysDiff / 7);

    const yearsDiff = unlockDate.getFullYear() - now.getFullYear();
    const monthsDiff = unlockDate.getMonth() - now.getMonth();
    const totalMonths = yearsDiff * 12 + monthsDiff;
    const adjustedMonths =
      unlockDate.getDate() >= now.getDate() ? totalMonths : totalMonths - 1;

    const pluralize = (count: number, singular: string, plural: string) => {
      return count === 1 ? `${count} ${singular}` : `${count} ${plural}`;
    };

    const lockDurationDisplay =
      adjustedMonths < 1
        ? pluralize(weeksDiff, "week", "weeks")
        : pluralize(adjustedMonths, "month", "months");

    return {
      lockDurationInWeeks: weeksDiff,
      lockDurationDisplay,
    };
  }, [unlockDate]);

  const slope = useMemo(() => {
    return Math.round(lockDurationInWeeks);
  }, [lockDurationInWeeks]);

  useEffect(() => {
    setValue(LOCKING_DURATION_FORM_KEY, slope as unknown as number, {
      shouldValidate: true,
    });
  }, [slope, setValue]);

  const debouncedAmount = useDebounce(amountToLock || "0", 500);
  const debouncedSlope = useDebounce(slope, 500);

  const { data, isLoading: isCalculating } = useLockCalculation({
    lock: {
      amount: debouncedAmount,
      slope: debouncedSlope,
      cliff: DEFAULT_LOCKING_CLIFF,
    },
  });
  const veMentoReceived = data?.veMentoReceived || 0;

  useEffect(() => {
    onVeMentoCalculated?.(Number(veMentoReceived), isCalculating);
  }, [veMentoReceived, isCalculating, onVeMentoCalculated]);

  const formattedMentoBalance = useMemo(() => {
    if (mentoBalance === undefined) return "not loaded";
    return Number(formatUnits(mentoBalance, 18)).toLocaleString();
  }, [mentoBalance]);

  const handleMaxClick = () => {
    if (mentoBalance === undefined) return;
    setValue(LOCKING_AMOUNT_FORM_KEY, formatUnits(mentoBalance, 18), {
      shouldValidate: true,
    });
  };

  const sliderLabels = useMemo(() => {
    const formatDuration = (targetDate: Date) => {
      const now = new Date();
      const timeDiff = targetDate.getTime() - now.getTime();
      const daysDiff = Math.ceil(timeDiff / (1000 * 60 * 60 * 24));
      const weeksDiff = Math.ceil(daysDiff / 7);

      const yearsDiff = targetDate.getFullYear() - now.getFullYear();
      const monthsDiff = targetDate.getMonth() - now.getMonth();
      const totalMonths = yearsDiff * 12 + monthsDiff;
      const adjustedMonths =
        targetDate.getDate() >= now.getDate() ? totalMonths : totalMonths - 1;

      const pluralize = (count: number, singular: string, plural: string) =>
        count === 1 ? `${count} ${singular}` : `${count} ${plural}`;

      return adjustedMonths >= 1
        ? pluralize(adjustedMonths, "month", "months")
        : pluralize(weeksDiff, "week", "weeks");
    };

    const minIdx = minSelectableIndex;
    const maxIdx = validWednesdays.length - 1;
    const midIdx = Math.floor((minIdx + maxIdx) / 2);

    const minDateLabel = validWednesdays[minIdx];
    const midDate = validWednesdays[midIdx];

    const startLabel =
      minIdx >= 0 && minIdx < validWednesdays.length && minDateLabel
        ? formatDuration(minDateLabel)
        : "1 week";
    const middleLabel =
      midIdx >= 0 && midIdx < validWednesdays.length && midDate
        ? formatDuration(midDate)
        : "1 year";

    return { startLabel, middleLabel, endLabel: "2 years" };
  }, [validWednesdays, minSelectableIndex]);

  return (
    <>
      <div className="maybe-hover:border-border-secondary mb-8 gap-4 p-4 md:grid md:min-h-[120px] flex grid-cols-12 flex-col items-start border border-border bg-incard transition-colors focus-within:!border-primary dark:border-input dark:focus-within:!border-primary">
        <div className="gap-2 col-span-7 flex flex-col">
          <Label>{amountLabel}</Label>
          <CoinInput
            data-testid={amountInputTestId}
            placeholder={amountPlaceholder}
            name={amountRegister.name}
            // A refused insertion goes back to what the form holds
            value={amountToLock ?? ""}
            onBlur={amountRegister.onBlur}
            ref={(e) => {
              amountRegister.ref(e);
              amountInputRef.current = e;
            }}
            onChange={(e) => {
              setValue(LOCKING_AMOUNT_FORM_KEY, e.target.value, {
                shouldValidate: true,
                shouldDirty: true,
              });
            }}
          />
          <div className="gap-1 text-xs flex items-center text-muted-foreground">
            <span>Balance: {formattedMentoBalance}</span>
            <button
              type="button"
              className="p-0 cursor-pointer border-none bg-transparent text-inherit underline"
              onClick={handleMaxClick}
            >
              MAX
            </button>
          </div>

          <div className="mt-3 gap-2 flex flex-col">
            <div className="gap-2 flex items-center">
              <Checkbox
                id={`delegateEnabled-${delegateFieldId}`}
                checked={!!delegateEnabled}
                onCheckedChange={(v) => {
                  setValue(LOCKING_DELEGATE_ENABLED_FORM_KEY, Boolean(v), {
                    shouldValidate: true,
                  });
                  // Clear delegate address when unchecking
                  if (!v) {
                    setValue(LOCKING_DELEGATE_ADDRESS_FORM_KEY, "", {
                      shouldValidate: true,
                    });
                  }
                }}
              />
              <Label htmlFor={`delegateEnabled-${delegateFieldId}`}>
                Delegate
              </Label>
            </div>

            {delegateEnabled && (
              <Input
                data-testid={`delegateAddressInput`}
                placeholder="Delegate Address..."
                maxLength={42}
                name={delegateRegister.name}
                ref={delegateRegister.ref}
                onBlur={delegateRegister.onBlur}
                value={delegateAddress ?? ""}
                onChange={(e) => {
                  const sanitized = e.target.value
                    .replace(/[^a-zA-Z0-9]/g, "")
                    .slice(0, 42);
                  setValue(LOCKING_DELEGATE_ADDRESS_FORM_KEY, sanitized, {
                    shouldValidate: true,
                    shouldDirty: true,
                  });
                }}
                inputMode="text"
                pattern="[A-Za-z0-9]*"
                autoComplete="off"
              />
            )}

            {lock?.delegate?.id && isDelegatedToOther && (
              <span className="text-xs text-muted-foreground">
                Currently delegated to:{" "}
                {`${lock.delegate.id.slice(0, 6)}...${lock.delegate.id.slice(-4)}`}
              </span>
            )}
          </div>
        </div>

        <div className="gap-2 md:items-end col-span-5 flex flex-col justify-end">
          <Label>Lock until</Label>
          <Controller
            control={control}
            name={LOCKING_UNLOCK_DATE_FORM_KEY}
            rules={{ required: "Select a date" }}
            render={({ field }) => (
              <Datepicker
                data-testid={datePickerTestId}
                value={field.value}
                onChange={field.onChange}
                formatter={(date) => date.toLocaleDateString()}
                disabled={isDateDisabled}
                startMonth={minLockDate}
                endMonth={
                  validWednesdays[validWednesdays.length - 1] || maxDate
                }
              />
            )}
          />
        </div>
      </div>

      <div className="mb-8">
        <div className="mb-4 text-sm flex items-center justify-between text-muted-foreground">
          <span>{sliderLabels.startLabel}</span>
          <span className="font-medium text-foreground">
            {lockDurationDisplay}
          </span>
          <span>{sliderLabels.endLabel}</span>
        </div>
        <Slider
          value={[sliderIndex]}
          onValueChange={(value) => {
            const newIndex = value[0];
            if (
              newIndex !== undefined &&
              newIndex >= 0 &&
              newIndex < validWednesdays.length
            ) {
              const clampedIndex = Math.max(newIndex, minSelectableIndex);
              setSliderIndex(clampedIndex);
              setValue(
                LOCKING_UNLOCK_DATE_FORM_KEY,
                validWednesdays[clampedIndex],
                {
                  shouldValidate: true,
                },
              );
            }
          }}
          min={0}
          max={validWednesdays.length - 1}
          step={1}
          className="w-full"
        />
      </div>
    </>
  );
});
