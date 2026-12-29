// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const address = "0x1111111111111111111111111111111111111111";
const mocks = vi.hoisted(() => ({
  chainId: 42220,
  createProposal: vi.fn(),
  code: "",
  text: "text" as string | null,
}));

vi.mock("@/contracts/governor", () => ({
  useCreateProposalOnChain: () => ({
    createProposal: mocks.createProposal,
    createProposalID: () => "1",
  }),
  useProposals: () => ({ proposalExists: () => false }),
}));
vi.mock("@/governance/use-storage", () => ({
  LocalStorageKeys: { CreateProposal: "draft" },
  useLocalStorage: () => ({
    canUseLocalStorage: true,
    getItem: (key: string) => (key.endsWith("/code") ? mocks.code : mocks.text),
  }),
}));
vi.mock("@mento-protocol/ui", () => ({ toast: {} }));
vi.mock("@repo/web3", () => ({
  ensureChainId: () => 42220,
  isValidAddress: () => true,
  useAccount: () => ({ chainId: mocks.chainId }),
  useBlockNumber: () => ({}),
  useCurrentChain: () => ({}),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("../tx-dialog/tx-dialog", () => ({
  TxDialog: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <p>signing dialog</p> : null,
}));

import {
  CreateProposalProvider,
  CreateProposalStep,
  useCreateProposal,
} from "./create-proposal-provider";

function Submit() {
  const { step, setStep, submitProposal } = useCreateProposal();
  return (
    <>
      <button onClick={() => setStep(CreateProposalStep.preview)}>
        review
      </button>
      <button onClick={submitProposal}>step {step}</button>
    </>
  );
}

beforeEach(() => {
  mocks.createProposal.mockReset();
  Object.assign(mocks, { chainId: 42220, text: "text" });
});
afterEach(cleanup);

const Draft = () => (
  <CreateProposalProvider>
    <Submit />
  </CreateProposalProvider>
);

function submitDraft(data: string) {
  mocks.code = JSON.stringify([{ address, value: 0, data }]);
  const view = render(<Draft />);
  fireEvent.click(screen.getByText("review"));
  fireEvent.click(screen.getByText(`step ${CreateProposalStep.preview}`));
  return view;
}

describe("submitting a proposal draft", () => {
  it("sends the draft's call data unchanged", () => {
    submitDraft("0x1234");
    expect(mocks.createProposal.mock.calls[0]?.[0].transactions).toEqual([
      { address, value: 0, data: "0x1234" },
    ]);
    expect(screen.getByText("signing dialog")).toBeTruthy();
  });

  it("goes back to the execution code instead of signing a broken draft", () => {
    submitDraft("0x12zz");
    expect(mocks.createProposal).not.toHaveBeenCalled();
    expect(screen.queryByText("signing dialog")).toBeNull();
    expect(
      screen.getByText(`step ${CreateProposalStep.execution}`),
    ).toBeTruthy();
  });

  it("does not sign a draft without a title and description", () => {
    mocks.text = null;
    submitDraft("0x1234");
    expect(mocks.createProposal).not.toHaveBeenCalled();
    expect(screen.getByText(`step ${CreateProposalStep.content}`)).toBeTruthy();
  });

  it("closes the signing dialog when another network's draft is loaded", () => {
    const { rerender } = submitDraft("0x1234");
    expect(screen.getByText("signing dialog")).toBeTruthy();

    mocks.chainId = 11142220;
    rerender(<Draft />);

    expect(screen.queryByText("signing dialog")).toBeNull();
    expect(screen.getByText(`step ${CreateProposalStep.content}`)).toBeTruthy();
  });
});
