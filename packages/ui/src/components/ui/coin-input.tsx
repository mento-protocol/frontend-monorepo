import * as React from "react";
import { toast } from "sonner";

import {
  type PastedAmount,
  parsePastedAmount,
} from "@/lib/parse-pasted-amount.js";
import { cn } from "@/lib/utils.js";

const AMOUNT_TOAST_ID = "coin-input-amount";

/**
 * Returns text that entered the field in one piece (autofill, or a paste that
 * a phone keyboard reports as typing), or null when the user is typing,
 * deleting or undoing. Only such text may contain thousands separators: in the
 * whole field they look the same as a decimal point the user typed.
 */
function getInsertedText(event: Event, fieldValue: string): string | null {
  const { inputType = "", data } = event as InputEvent;
  const isTyping =
    /^(insertText|insertCompositionText|delete|history)/.test(inputType) &&
    !(inputType === "insertText" && data && data.length > 1);
  return isTyping ? null : (data ?? fieldValue);
}

function refuseAmount(
  text: string,
  refusal: Exclude<PastedAmount, { status: "ok" }>,
) {
  toast.error(
    refusal.status === "ambiguous"
      ? `"${text.trim()}" could mean ${refusal.readings[0]} or ${refusal.readings[1]}. Please type the amount.`
      : "That is not a plain number. Please type the amount.",
    { id: AMOUNT_TOAST_ID },
  );
}

/** Replaces the selection as if the user had typed `text`. */
function typeText(input: HTMLInputElement, text: string) {
  // Deprecated, but the only way that keeps the browser's undo history
  if (document.execCommand?.("insertText", false, text)) return;

  input.setRangeText(
    text,
    input.selectionStart ?? input.value.length,
    input.selectionEnd ?? input.value.length,
    "end",
  );
  input.dispatchEvent(
    new InputEvent("input", {
      bubbles: true,
      data: text,
      inputType: "insertText",
    }),
  );
}

/**
 * Amount field. Pasted text that cannot be read for certain is refused with a
 * toast, so the app has to render `Toaster` for the user to see why.
 */
function CoinInput({
  className,
  type = "text",
  onChange,
  onDragStart,
  onDragEnd,
  ...props
}: React.ComponentProps<"input">) {
  // What the field showed before the current edit. An uncontrolled field has no
  // `value` prop to go back to, and blanking it would hide the amount that its
  // form still holds.
  const valueBeforeEdit = React.useRef("");
  const isDraggingOwnText = React.useRef(false);
  const rememberValue = (e: React.SyntheticEvent<HTMLInputElement>) => {
    valueBeforeEdit.current = e.currentTarget.value;
  };

  // For invalid input, keep the previous valid value by setting it back
  const restorePreviousValue = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.preventDefault();
    const previousValue = props.value?.toString() ?? valueBeforeEdit.current;
    if (e.target instanceof HTMLInputElement) {
      // Use setTimeout to ensure this happens after React's synthetic event handling
      setTimeout(() => {
        e.target.value = previousValue;
      }, 0);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let currentValue = e.target.value;

    // Allow empty string
    if (currentValue === "") {
      onChange?.(e);
      valueBeforeEdit.current = "";
      return;
    }

    // Limit input length to prevent excessive processing
    if (currentValue.length > 100) {
      restorePreviousValue(e);
      return;
    }

    let eventForCallback = e; // By default, pass the original event

    const insertedText = getInsertedText(e.nativeEvent, currentValue);
    if (insertedText !== null) {
      const amount = parsePastedAmount(insertedText);
      if (amount.status !== "ok") {
        restorePreviousValue(e);
        refuseAmount(insertedText, amount);
        return;
      }
      if (insertedText === currentValue && amount.value !== currentValue) {
        currentValue = amount.value;
        eventForCallback = {
          ...e,
          target: { ...e.target, value: currentValue },
          currentTarget: { ...e.currentTarget, value: currentValue },
        };
      }
    }

    // From here on a comma is the decimal separator, and there can be only one
    if (currentValue.includes(",")) {
      currentValue = currentValue.replace(/,/g, ".");
      eventForCallback = {
        ...e,
        target: { ...e.target, value: currentValue },
        currentTarget: { ...e.currentTarget, value: currentValue },
      };
    }

    // If input starts with '.' or ',', prepend '0'
    if (currentValue.startsWith(".")) {
      currentValue = "0" + currentValue;
      eventForCallback = {
        ...e,
        target: { ...e.target, value: currentValue },
        currentTarget: { ...e.currentTarget, value: currentValue },
      };
    }

    // Use a more efficient regex pattern that avoids catastrophic backtracking
    // Pattern: optional digits, optional dot, optional digits after dot
    const numericRegex = /^\d*\.?\d*$/;

    // Check if the currentValue matches the pattern and doesn't have multiple dots
    if (
      numericRegex.test(currentValue) &&
      (currentValue.match(/\./g) || []).length <= 1
    ) {
      // Note: Multiple leading zeros are now allowed, matching Uniswap's behavior
      onChange?.(eventForCallback); // Pass the appropriate event object
      valueBeforeEdit.current = currentValue;
    } else {
      restorePreviousValue(e);
    }
  };

  // Read pasted or dropped text before it joins the text in the field.
  // Afterwards a decimal point that was typed looks the same as a separator.
  const insertAmount = (
    e: React.SyntheticEvent<HTMLInputElement>,
    text: string | undefined,
    { replaceAll }: { replaceAll: boolean },
  ) => {
    const input = e.currentTarget;
    if (input.readOnly || !text) return;

    rememberValue(e);
    const amount = parsePastedAmount(text);
    if (amount.status !== "ok") {
      e.preventDefault();
      refuseAmount(text, amount);
      return;
    }
    // A number input reports no caret, so the text cannot be put in its place.
    // The browser inserts it there itself.
    if (input.selectionStart === null) {
      // It would insert the original text, whose separators it reads its own way
      if (amount.value !== text.trim()) {
        e.preventDefault();
        refuseAmount(text, { status: "invalid" });
      }
      return;
    }
    e.preventDefault();
    if (replaceAll) {
      input.focus();
      input.select();
    }
    typeText(input, amount.value);
  };

  // Add keydown handler to prevent entering invalid characters
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // Allow navigation keys, deletion keys, and number keys
    const allowedKeys = [
      "Backspace",
      "Delete",
      "ArrowLeft",
      "ArrowRight",
      "Tab",
      "Home",
      "End",
      "0",
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
      ".",
      ",",
    ];

    // Allow copy/paste and selection operations
    if (
      (e.ctrlKey || e.metaKey) &&
      ["a", "c", "v", "x"].includes(e.key.toLowerCase())
    ) {
      return;
    }

    if (!allowedKeys.includes(e.key)) {
      e.preventDefault();
    }

    // Prevent multiple decimal points (both dot and comma)
    if (
      (e.key === "." || e.key === ",") &&
      (e.currentTarget.value.includes(".") ||
        e.currentTarget.value.includes(","))
    ) {
      e.preventDefault();
    }
  };

  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-9 min-w-0 text-base flex w-full rounded-none bg-transparent transition-[color,box-shadow] outline-none",
        "text-[32px] placeholder:text-[inherit] placeholder:text-muted-foreground",
        "selection:bg-primary/20 selection:text-primary-foreground",
        "file:h-7 file:text-sm file:font-medium file:inline-flex file:bg-transparent file:text-foreground",
        "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
        "aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40",
        "px-0 py-1",
        className,
      )}
      onChange={handleChange}
      onFocusCapture={rememberValue}
      onKeyDownCapture={rememberValue}
      onPaste={(e) =>
        insertAmount(e, e.clipboardData?.getData("text"), { replaceAll: false })
      }
      // The caret does not follow the pointer, so a dropped amount replaces all
      onDrop={(e) => {
        // Part of this amount, dragged by accident: leave the amount alone
        if (isDraggingOwnText.current) e.preventDefault();
        else
          insertAmount(e, e.dataTransfer?.getData("text"), {
            replaceAll: true,
          });
      }}
      onDragStart={(e) => {
        onDragStart?.(e);
        // No drag, and no end of it, once the caller has cancelled it
        isDraggingOwnText.current = !e.defaultPrevented;
      }}
      onDragEnd={(e) => {
        isDraggingOwnText.current = false;
        onDragEnd?.(e);
      }}
      onKeyDown={handleKeyDown}
      inputMode="decimal"
      {...props}
    />
  );
}

export { CoinInput };
