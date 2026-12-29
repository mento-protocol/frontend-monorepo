import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { error: toastError } }));

import { CoinInput } from "./coin-input.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  toastError.mockReset();
});

function paste(input: HTMLElement, text: string) {
  fireEvent.paste(input, { clipboardData: { getData: () => text } });
}

describe("CoinInput", () => {
  it.each([
    ["", ""],
    ["12", "12"],
    ["0012", "0012"],
    ["12.5", "12.5"],
    ["12,5", "12.5"],
    [".5", "0.5"],
    [",5", "0.5"],
  ])("accepts %s as %s", (enteredValue, callbackValue) => {
    const onChange = vi.fn();
    render(
      <CoinInput
        aria-label="Amount"
        defaultValue={enteredValue === "" ? "1" : undefined}
        onChange={onChange}
      />,
    );

    fireEvent.change(screen.getByLabelText("Amount"), {
      target: { value: enteredValue },
    });

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0]?.[0].target.value).toBe(callbackValue);
  });

  it.each(["1.2.3", "1,2,3", "12x", "-"])(
    "rejects invalid value %s",
    (enteredValue) => {
      vi.useFakeTimers();
      const onChange = vi.fn();
      render(
        <CoinInput
          aria-label="Amount"
          value="7"
          onChange={onChange}
          readOnly
        />,
      );
      const input = screen.getByLabelText<HTMLInputElement>("Amount");

      fireEvent.change(input, { target: { value: enteredValue } });
      vi.runAllTimers();

      expect(onChange).not.toHaveBeenCalled();
      expect(input.value).toBe("7");
    },
  );

  it("rejects values longer than 100 characters", () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    render(
      <CoinInput aria-label="Amount" value="9" onChange={onChange} readOnly />,
    );
    const input = screen.getByLabelText<HTMLInputElement>("Amount");

    fireEvent.change(input, { target: { value: "1".repeat(101) } });
    vi.runAllTimers();

    expect(onChange).not.toHaveBeenCalled();
    expect(input.value).toBe("9");
  });

  it("allows editing keys and clipboard shortcuts", () => {
    render(<CoinInput aria-label="Amount" defaultValue="12" />);
    const input = screen.getByLabelText("Amount");

    for (const key of [
      "Backspace",
      "Delete",
      "ArrowLeft",
      "ArrowRight",
      "Tab",
      "Home",
      "End",
      "0",
      "9",
      ".",
      ",",
    ]) {
      expect(fireEvent.keyDown(input, { key })).toBe(true);
    }
    for (const key of ["a", "c", "v", "x"]) {
      expect(fireEvent.keyDown(input, { key, ctrlKey: true })).toBe(true);
      expect(fireEvent.keyDown(input, { key, metaKey: true })).toBe(true);
    }
  });

  it("blocks invalid keys and a second decimal separator", () => {
    render(<CoinInput aria-label="Amount" defaultValue="1.2" />);
    const input = screen.getByLabelText("Amount");

    expect(fireEvent.keyDown(input, { key: "e" })).toBe(false);
    expect(fireEvent.keyDown(input, { key: "." })).toBe(false);
    expect(fireEvent.keyDown(input, { key: "," })).toBe(false);
  });

  it("supports a custom input type and omitted change callback", () => {
    render(<CoinInput aria-label="Amount" type="number" />);
    const input = screen.getByLabelText<HTMLInputElement>("Amount");

    fireEvent.change(input, { target: { value: "1" } });

    expect(input.type).toBe("number");
  });

  it.each([
    ["1,234.56", "1234.56"],
    ["1.234,56", "1234.56"],
    ["1,234,567", "1234567"],
    [" 1234.5 ", "1234.5"],
    [",5", "0.5"],
  ])("reads pasted %s as %s", (pasted, amount) => {
    const onChange = vi.fn();
    render(<CoinInput aria-label="Amount" onChange={onChange} />);

    paste(screen.getByLabelText("Amount"), pasted);

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0]?.[0].target.value).toBe(amount);
  });

  it("shows the amount it reported, also in an uncontrolled field", () => {
    render(<CoinInput aria-label="Amount" defaultValue="" />);
    const input = screen.getByLabelText<HTMLInputElement>("Amount");

    paste(input, "1.234,56");

    expect(input.value).toBe("1234.56");
  });

  it.each(["1,234", "1.234"])("does not guess what pasted %s means", (text) => {
    const onChange = vi.fn();
    render(
      <CoinInput aria-label="Amount" defaultValue="7" onChange={onChange} />,
    );
    const input = screen.getByLabelText<HTMLInputElement>("Amount");

    paste(input, text);

    expect(onChange).not.toHaveBeenCalled();
    expect(input.value).toBe("7");
    expect(toastError).toHaveBeenCalledWith(
      expect.stringContaining("could mean 1234 or 1.234"),
      expect.anything(),
    );
  });

  it.each([
    [".567", ".567"],
    ["1,234.56", "1234.56"],
    // Unclear, so the amount stays
    ["1,234", "1.234"],
  ])("shows the right amount after %s is dropped on 1.234", (text, value) => {
    render(<CoinInput aria-label="Amount" defaultValue="1.234" />);
    const input = screen.getByLabelText<HTMLInputElement>("Amount");

    fireEvent.drop(input, { dataTransfer: { getData: () => text } });

    expect(input.value).toBe(value);
  });

  it("keeps the amount when part of it is dragged within the field", () => {
    const onDrag = vi.fn();
    render(
      <CoinInput
        aria-label="Amount"
        defaultValue="1000.50"
        onDragStart={onDrag}
        onDragEnd={onDrag}
      />,
    );
    const input = screen.getByLabelText<HTMLInputElement>("Amount");
    const drop = () =>
      fireEvent.drop(input, { dataTransfer: { getData: () => "50" } });

    fireEvent.dragStart(input);
    expect(drop()).toBe(false);
    expect(input.value).toBe("1000.50");

    fireEvent.dragEnd(input);
    drop();
    expect(input.value).toBe("50");
    expect(onDrag).toHaveBeenCalledTimes(2);
  });

  it("still takes a drop after the caller cancelled a drag", () => {
    render(
      <CoinInput
        aria-label="Amount"
        defaultValue="5"
        onDragStart={(e) => e.preventDefault()}
      />,
    );
    const input = screen.getByLabelText<HTMLInputElement>("Amount");

    fireEvent.dragStart(input);
    fireEvent.drop(input, { dataTransfer: { getData: () => "50" } });

    expect(input.value).toBe("50");
  });

  it("goes back to an amount that a form wrote into the field", () => {
    vi.useFakeTimers();
    render(<CoinInput aria-label="Amount" defaultValue="5" />);
    const input = screen.getByLabelText<HTMLInputElement>("Amount");
    fireEvent.keyDown(input, { key: "1" });
    input.value = "1000";

    // Autofill comes without a key press
    fireEvent.focus(input);
    fireEvent.input(input, { target: { value: "1,234" } });
    vi.runAllTimers();

    expect(input.value).toBe("1000");
  });

  it("leaves a read-only field alone", () => {
    const onChange = vi.fn();
    render(
      <CoinInput aria-label="Amount" value="7" onChange={onChange} readOnly />,
    );
    const input = screen.getByLabelText<HTMLInputElement>("Amount");

    paste(input, "42");

    expect(onChange).not.toHaveBeenCalled();
    expect(input.value).toBe("7");
  });

  it("lets the browser paste into a number input, which has no caret", () => {
    render(<CoinInput aria-label="Amount" type="number" />);

    const isLeftToBrowser = (text: string) =>
      fireEvent.paste(screen.getByLabelText("Amount"), {
        clipboardData: { getData: () => text },
      });

    expect(isLeftToBrowser("42")).toBe(true);
    expect(isLeftToBrowser("1.234")).toBe(false);
    // The browser would read the comma its own way
    expect(isLeftToBrowser("12,5")).toBe(false);
    expect(toastError).toHaveBeenCalledTimes(2);
  });

  it("does not take a typed decimal point for a pasted separator", () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    render(<CoinInput aria-label="Amount" value="1.234" onChange={onChange} />);
    const input = screen.getByLabelText<HTMLInputElement>("Amount");
    input.setSelectionRange(5, 5);

    paste(input, ".567");
    vi.runAllTimers();

    expect(onChange).not.toHaveBeenCalled();
    expect(input.value).toBe("1.234");
  });

  it.each([
    ["insertFromDrop", undefined],
    // What some phone keyboards send for a paste from their clipboard
    ["insertText", "1,234"],
  ])("does not guess what 1,234 means after %s", (inputType, data) => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    render(<CoinInput aria-label="Amount" value="7" onChange={onChange} />);
    const input = screen.getByLabelText<HTMLInputElement>("Amount");

    fireEvent.input(input, { target: { value: "1,234" }, inputType, data });
    vi.runAllTimers();

    expect(onChange).not.toHaveBeenCalled();
    expect(input.value).toBe("7");
    expect(toastError).toHaveBeenCalledOnce();
  });

  it.each([
    ["234.567", "1.234.567"],
    [".567", "1.234.567"],
    ["1,234.56", "51,234.56"],
  ])(
    "never reads a separator into the joined text when a keyboard inserts %s",
    (data, joined) => {
      vi.useFakeTimers();
      const onChange = vi.fn();
      render(<CoinInput aria-label="Amount" value="1" onChange={onChange} />);
      const input = screen.getByLabelText<HTMLInputElement>("Amount");

      fireEvent.input(input, {
        target: { value: joined },
        inputType: "insertText",
        data,
      });
      vi.runAllTimers();

      expect(onChange).not.toHaveBeenCalled();
      expect(input.value).toBe("1");
    },
  );

  it("still reads a typed comma as the decimal separator", () => {
    const onChange = vi.fn();
    render(<CoinInput aria-label="Amount" onChange={onChange} />);

    fireEvent.input(screen.getByLabelText("Amount"), {
      target: { value: "1,234" },
      inputType: "insertText",
      data: "4",
    });

    expect(onChange.mock.calls[0]?.[0].target.value).toBe("1.234");
    expect(toastError).not.toHaveBeenCalled();
  });

  it("puts the previous amount back into an uncontrolled field", () => {
    vi.useFakeTimers();
    render(<CoinInput aria-label="Amount" defaultValue="5" />);
    const input = screen.getByLabelText<HTMLInputElement>("Amount");

    fireEvent.keyDown(input, { key: "Tab" });
    fireEvent.input(input, {
      target: { value: "1,234" },
      inputType: "insertFromDrop",
    });
    vi.runAllTimers();

    expect(input.value).toBe("5");
  });
});
