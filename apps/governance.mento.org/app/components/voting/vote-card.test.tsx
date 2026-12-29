import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Proposal, ProposalState } from "@/graphql/subgraph/generated/subgraph";

const mocks = vi.hoisted(() => ({
  captureException: vi.fn(),
  castVote: vi.fn(),
  castVoteError: undefined as unknown,
  castVoteVariables: { args: [1n, 2] },
  executeProposal: vi.fn(),
  queueProposal: vi.fn(),
  quorumNeeded: 0n as bigint | undefined,
  cancelProposal: vi.fn(),
  cancelProposalAsProposer: vi.fn(),
  refetchVoteReceipt: vi.fn(),
  voteCardContent: vi.fn<(props: Record<string, unknown>) => null>(() => null),
  voteReceiptData: { hasVoted: true, support: 1 },
}));

vi.mock("@/components/voting/vote-card-content", () => ({
  VoteCardContent: mocks.voteCardContent,
}));

vi.mock("@/components/voting/use-delayed-vote-card-refire", () => ({
  useDelayedVoteCardRefire: vi.fn(),
}));

vi.mock("@/config", () => ({
  getWatchdogMultisigAddress: () =>
    "0x1111111111111111111111111111111111111111",
}));

vi.mock("@/contracts", () => ({
  useLocksByAccount: () => ({ locks: [] }),
}));

vi.mock("@/contracts/governor", () => ({
  useCancelProposalAsProposer: () => ({
    cancelProposalAsProposer: mocks.cancelProposalAsProposer,
    isAwaitingUserSignature: false,
    isConfirming: false,
    isConfirmed: false,
  }),
  useCancelProposalAsWatchdog: () => ({
    hash: undefined,
    cancelProposal: mocks.cancelProposal,
    isAwaitingUserSignature: false,
    isConfirming: false,
    error: undefined,
  }),
  useCastVote: () => ({
    hash: undefined,
    castVote: mocks.castVote,
    variables: mocks.castVoteVariables,
    isAwaitingUserSignature: false,
    isConfirming: false,
    isConfirmed: false,
    error: mocks.castVoteError,
  }),
  useExecuteProposal: () => ({
    hash: undefined,
    executeProposal: mocks.executeProposal,
    isAwaitingUserSignature: false,
    isConfirming: false,
    error: undefined,
  }),
  useIsWatchdog: () => ({
    isWatchdog: false,
    isWatchdogSafe: false,
  }),
  usePendingMultisigCancellation: () => ({
    hasPendingCancellation: false,
    isStatusUnavailable: false,
    signaturesCollected: 0,
    signaturesRequired: 0,
  }),
  useQueueProposal: () => ({
    hash: undefined,
    queueProposal: mocks.queueProposal,
    isAwaitingUserSignature: false,
    isConfirming: false,
    isConfirmed: false,
    error: undefined,
  }),
  useQuorum: () => ({ quorumNeeded: mocks.quorumNeeded }),
  useVoteReceipt: () => ({
    data: mocks.voteReceiptData,
    isLoading: false,
    refetch: mocks.refetchVoteReceipt,
  }),
}));

vi.mock("@/hooks/use-ve-mento-delegation-summary", () => ({
  useVeMentoDelegationSummary: () => ({ ownVe: 0, receivedVe: 0 }),
}));

vi.mock("@repo/web3", () => ({
  NumbersService: {
    parseNumericValue: (value: string) => value,
  },
}));

vi.mock("@repo/web3/wagmi", () => ({
  useAccount: () => ({
    address: undefined,
    isConnecting: false,
    isConnected: false,
  }),
  useChainId: () => 42220,
}));

vi.mock("@sentry/nextjs", () => ({
  captureException: mocks.captureException,
}));

const { VoteCard } = await import("./vote-card");

const proposal = {
  calls: [],
  description: "",
  proposalCanceled: [],
  proposalExecuted: [],
  proposalId: 1n,
  proposalQueued: [],
  proposer: { id: "0x3333333333333333333333333333333333333333" },
  startBlock: 1n,
  state: ProposalState.Executed,
  votes: undefined,
} as unknown as Proposal;

beforeEach(() => {
  mocks.quorumNeeded = 0n;
  mocks.castVoteError = undefined;
  mocks.castVoteVariables = { args: [1n, 2] };
  mocks.voteReceiptData = { hasVoted: true, support: 1 };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("VoteCard", () => {
  it("passes pending and recorded vote support to the extracted content separately", () => {
    render(<VoteCard proposal={proposal} votingDeadline={undefined} />);

    const contentProps = mocks.voteCardContent.mock.calls.at(-1)?.[0] as
      | {
          pendingVoteSupport: number | undefined;
          recordedVoteSupport: number | undefined;
        }
      | undefined;

    expect(contentProps).toMatchObject({
      pendingVoteSupport: 2,
      recordedVoteSupport: 1,
    });
  });

  it("reports voting power, not the number of voters", () => {
    const voter = { id: "voter" };
    const votes = {
      // Three small wallets for, one large wallet against
      for: { total: "30", participants: [voter, voter, voter] },
      against: { total: "500", participants: [voter] },
      abstain: { total: "70", participants: [voter, voter] },
    };
    mocks.quorumNeeded = 100n;
    render(
      <VoteCard
        proposal={
          {
            ...proposal,
            state: ProposalState.Defeated,
            votes,
          } as unknown as Proposal
        }
        votingDeadline={undefined}
      />,
    );

    expect(mocks.voteCardContent.mock.calls.at(-1)?.[0]).toMatchObject({
      forVotes: 30n,
      againstVotes: 500n,
      abstainVotes: 70n,
      // 600 votes were cast, but the governor counts only the 30 for
      hasQuorum: false,
    });
  });

  it("passes an unread quorum on as unknown, not as zero", () => {
    mocks.quorumNeeded = undefined;
    render(<VoteCard proposal={proposal} votingDeadline={undefined} />);

    const props = mocks.voteCardContent.mock.calls.at(-1)?.[0];
    expect(props).toMatchObject({
      hasQuorum: undefined,
      quorumNeededFormatted: undefined,
    });
  });

  it("treats a quorum of zero as known and met", () => {
    mocks.quorumNeeded = 0n;
    render(<VoteCard proposal={proposal} votingDeadline={undefined} />);

    expect(mocks.voteCardContent.mock.calls.at(-1)?.[0]).toMatchObject({
      hasQuorum: true,
      quorumNeededFormatted: "0",
    });
  });

  it("cancels the queued operation of a proposal that sends CELO", () => {
    const sendsCelo = {
      ...proposal,
      calls: [
        {
          target: { id: "0x4444444444444444444444444444444444444444" },
          // The subgraph reports whole CELO, not wei.
          value: "0.5",
          calldata: "0x",
        },
      ],
      description: "Send 0.5 CELO",
      state: ProposalState.Queued,
    } as unknown as Proposal;
    render(<VoteCard proposal={sendsCelo} votingDeadline={undefined} />);

    const contentProps = mocks.voteCardContent.mock.calls.at(-1)?.[0] as
      | { onWatchdogCancel: () => void }
      | undefined;
    contentProps?.onWatchdogCancel();

    // Returned by hashOperationBatch on the deployed TimelockController.
    expect(mocks.cancelProposal.mock.calls.at(-1)?.[0]).toBe(
      "0xab901648ae7f53a991d5a49ed02518d280a4faa7ac9e27ba71543150ddb996d7",
    );
  });

  it("captures a cast-vote hook error only once per error object", () => {
    const voteError = new Error("execution reverted");
    mocks.castVoteError = voteError;

    const { rerender } = render(
      <VoteCard proposal={proposal} votingDeadline={undefined} />,
    );

    expect(mocks.captureException).toHaveBeenCalledOnce();
    expect(mocks.captureException).toHaveBeenCalledWith(voteError);

    mocks.castVoteError = undefined;
    rerender(<VoteCard proposal={proposal} votingDeadline={undefined} />);
    mocks.castVoteError = voteError;
    rerender(<VoteCard proposal={proposal} votingDeadline={undefined} />);

    expect(mocks.captureException).toHaveBeenCalledOnce();
  });

  it("does not capture a rejected cast-vote request", () => {
    mocks.castVoteError = new Error("User rejected request");

    render(<VoteCard proposal={proposal} votingDeadline={undefined} />);

    expect(mocks.captureException).not.toHaveBeenCalled();
  });

  it("does not capture a rejected execute request", () => {
    const rejection = new Error("User rejected the request.");
    render(<VoteCard proposal={proposal} votingDeadline={undefined} />);

    const contentProps = mocks.voteCardContent.mock.calls.at(-1)?.[0] as
      | { onExecute: () => void }
      | undefined;
    contentProps?.onExecute();
    const onError = mocks.executeProposal.mock.calls.at(-1)?.[2] as
      | ((error: Error) => void)
      | undefined;
    onError?.(rejection);

    expect(mocks.captureException).not.toHaveBeenCalled();
  });

  it("captures a generic request-rejected execute failure", () => {
    const executionError = new Error("Request rejected by upstream");
    render(<VoteCard proposal={proposal} votingDeadline={undefined} />);

    const contentProps = mocks.voteCardContent.mock.calls.at(-1)?.[0] as
      | { onExecute: () => void }
      | undefined;
    contentProps?.onExecute();
    const onError = mocks.executeProposal.mock.calls.at(-1)?.[2] as
      | ((error: Error) => void)
      | undefined;
    onError?.(executionError);

    expect(mocks.captureException).toHaveBeenCalledOnce();
    expect(mocks.captureException).toHaveBeenCalledWith(executionError);
  });
});
