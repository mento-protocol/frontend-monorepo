// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const address = "0x1111111111111111111111111111111111111111";
const mocks = vi.hoisted(() => ({ createProposal: vi.fn(), code: "" }));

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
    getItem: (key: string) => (key.endsWith("/code") ? mocks.code : "text"),
  }),
}));
vi.mock("@mento-protocol/ui", () => ({ toast: {} }));
vi.mock("@repo/web3", () => ({
  ensureChainId: () => 42220,
  isValidAddress: () => true,
  useAccount: () => ({ chainId: 42220 }),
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
  const { step, submitProposal } = useCreateProposal();
  return <button onClick={submitProposal}>step {step}</button>;
}

beforeEach(() => mocks.createProposal.mockReset().mockReturnThis());
afterEach(cleanup);

function submitDraft(data: string) {
  mocks.code = JSON.stringify([{ address, value: 0, data }]);
  render(
    <CreateProposalProvider>
      <Submit />
    </CreateProposalProvider>,
  );
  fireEvent.click(screen.getByRole("button"));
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
});
