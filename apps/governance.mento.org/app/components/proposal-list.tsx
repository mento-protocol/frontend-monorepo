"use client";
import { NumbersService, useTokens } from "@repo/web3";
import { ProposalState } from "@/graphql/subgraph/generated/subgraph";
import { useProposals, useProposalThreshold } from "@/contracts/governor";
import {
  Button,
  Checkbox,
  IconChevron,
  IconLoading,
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
  ProposalCard,
  ProposalCardBody,
  ProposalCardHeader,
  ProposalListItem,
  ProposalListItemBody,
  ProposalListItemIndex,
  ProposalStatus,
} from "@mento-protocol/ui";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { formatUnits } from "viem";

const ITEMS_PER_PAGE = 10;
const DOTS = "...";

const range = (start: number, end: number) => {
  const length = end - start + 1;
  return Array.from({ length }, (_, idx) => idx + start);
};

const usePagination = ({
  totalPages,
  siblingCount = 1,
  currentPage,
}: {
  totalPages: number;
  siblingCount?: number;
  currentPage: number;
}) => {
  const paginationRange = useMemo(() => {
    const totalPageNumbers = siblingCount + 5;

    if (totalPageNumbers >= totalPages) {
      return range(1, totalPages);
    }

    const leftSiblingIndex = Math.max(currentPage - siblingCount, 1);
    const rightSiblingIndex = Math.min(currentPage + siblingCount, totalPages);

    const shouldShowLeftDots = leftSiblingIndex > 2;
    const shouldShowRightDots = rightSiblingIndex < totalPages - 2;

    const firstPageIndex = 1;
    const lastPageIndex = totalPages;

    if (!shouldShowLeftDots && shouldShowRightDots) {
      const leftItemCount = 3 + 2 * siblingCount;
      const leftRange = range(1, leftItemCount);
      return [...leftRange, DOTS, totalPages];
    }

    if (shouldShowLeftDots && !shouldShowRightDots) {
      const rightItemCount = 3 + 2 * siblingCount;
      const rightRange = range(totalPages - rightItemCount + 1, totalPages);
      return [firstPageIndex, DOTS, ...rightRange];
    }

    if (shouldShowLeftDots && shouldShowRightDots) {
      const middleRange = range(leftSiblingIndex, rightSiblingIndex);
      return [firstPageIndex, DOTS, ...middleRange, DOTS, lastPageIndex];
    }
    return range(1, totalPages);
  }, [totalPages, siblingCount, currentPage]);

  return paginationRange;
};

export const ProposalList = () => {
  const { proposals, isLoading, error, refetchProposals } = useProposals();
  const { veMentoBalance, isBalanceLoading, isBalanceError } = useTokens();
  const { proposalThreshold, isLoadingProposalThreshold } =
    useProposalThreshold();

  const [currentPage, setCurrentPage] = useState(1);
  const [showCanceled, setShowCanceled] = useState(false);

  const canCreateProposal = useMemo(() => {
    if (isBalanceLoading || isLoadingProposalThreshold) return false;
    // Unknown is not zero. The create page explains it and offers a retry.
    if (isBalanceError) return true;

    return veMentoBalance.value >= proposalThreshold;
  }, [
    isBalanceLoading,
    isBalanceError,
    isLoadingProposalThreshold,
    veMentoBalance.value,
    proposalThreshold,
  ]);

  // Sort proposals in descending order by timestamp (newest first)
  const sortedProposals = useMemo(() => {
    return [...proposals].sort(
      (a, b) =>
        Number(b.proposalCreated[0]?.timestamp) -
        Number(a.proposalCreated[0]?.timestamp),
    );
  }, [proposals]);

  const filteredProposals = useMemo(() => {
    if (showCanceled) return sortedProposals;
    return sortedProposals.filter(
      (proposal) => proposal.state !== ProposalState.Canceled,
    );
  }, [sortedProposals, showCanceled]);

  const totalPages = Math.ceil(filteredProposals.length / ITEMS_PER_PAGE);
  const paginatedProposals = filteredProposals.slice(
    (currentPage - 1) * ITEMS_PER_PAGE,
    currentPage * ITEMS_PER_PAGE,
  );

  const handlePageChange = (page: number) => {
    if (page >= 1 && page <= totalPages) {
      setCurrentPage(page);
    }
  };

  useEffect(() => {
    if (totalPages === 0 && currentPage !== 1) {
      setCurrentPage(1);
      return;
    }

    if (totalPages > 0 && currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const paginationRange = usePagination({
    currentPage,
    totalPages,
  });

  return (
    <ProposalCard>
      <ProposalCardHeader className="lg:items-center">
        <div className="lg:w-auto flex w-full items-center justify-between">
          <h2 className="text-2xl font-semibold">Proposals</h2>
          {canCreateProposal && (
            <Link href="/create-proposal" className="lg:hidden">
              <Button clipped="lg" size="md">
                Create New Proposal <IconChevron />
              </Button>
            </Link>
          )}
        </div>
        <div className="gap-4 flex items-center">
          <label className="gap-2 text-sm text-white/70 flex cursor-pointer items-center">
            <Checkbox
              checked={showCanceled}
              onCheckedChange={(checked) => {
                setShowCanceled(checked === true);
                setCurrentPage(1);
              }}
            />
            Show Canceled
          </label>
          {canCreateProposal && (
            <Link href="/create-proposal" className="lg:block hidden">
              <Button clipped="lg" size="md">
                Create New Proposal <IconChevron />
              </Button>
            </Link>
          )}
        </div>
      </ProposalCardHeader>
      <ProposalCardBody className="min-h-40 relative flex flex-col">
        {isLoading ? (
          <div className="gap-4 absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center">
            <IconLoading />
          </div>
        ) : error && proposals.length === 0 ? (
          <div className="gap-3 max-w-xs px-6 absolute top-1/2 left-1/2 flex w-full -translate-x-1/2 -translate-y-1/2 flex-col items-center text-center">
            <span className="font-medium text-white">
              Could not load proposals.
            </span>
            <Button type="button" onClick={() => void refetchProposals()}>
              Retry
            </Button>
          </div>
        ) : filteredProposals.length === 0 ? (
          <div className="gap-2 text-sm text-white/70 absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center text-center">
            <span className="font-medium text-white">
              {showCanceled
                ? "No proposals yet."
                : "No proposals match this filter."}
            </span>
            {!showCanceled && (
              <span>Try enabling canceled proposals to see more results.</span>
            )}
          </div>
        ) : (
          paginatedProposals.map((proposal, index) => {
            const { proposalId, metadata, votes, state } = proposal;

            const getStatusVariant = () => {
              if (!state) return "active";

              switch (state) {
                case ProposalState.Pending:
                  return "pending";
                case ProposalState.Active:
                  return "active";
                case ProposalState.Succeeded:
                  return "succeeded";
                case ProposalState.Defeated:
                  return "defeated";
                case ProposalState.Queued:
                  return "queued";
                case ProposalState.Executed:
                  return "executed";
                case ProposalState.Canceled:
                  return "canceled";
                case ProposalState.Expired:
                  return "default";
                default:
                  return "active";
              }
            };

            return (
              <ProposalListItem key={index}>
                <ProposalListItemIndex
                  index={
                    filteredProposals.length -
                    1 -
                    ((currentPage - 1) * ITEMS_PER_PAGE + index)
                  }
                />
                <ProposalListItemBody>
                  <ProposalStatus variant={getStatusVariant()} />
                  <Link href={`/proposals/${proposalId}`}>
                    <h3
                      className="text-lg leading-5 text-white"
                      data-testid={`proposal_${metadata.title}`}
                    >
                      {metadata.title}
                    </h3>
                  </Link>
                  <div className="xl:ml-auto xl:max-w-[192px] w-full">
                    <div className="gap-2 grid grid-cols-3">
                      <div className="gap-2 py-1 text-sm leading-5 xl:h-8 xl:text-sm flex flex-row items-center justify-center bg-[var(--dark-background)]">
                        <span className="h-1 w-1 block bg-[var(--approved)]"></span>
                        {NumbersService.parseNumericValue(
                          Number(formatUnits(votes.for.total, 18)),
                        )}
                      </div>
                      <div className="gap-2 py-1 text-sm leading-5 xl:h-8 xl:text-sm flex flex-row items-center justify-center bg-[var(--dark-background)]">
                        <span className="h-1 w-1 block bg-[var(--rejected)]"></span>
                        {NumbersService.parseNumericValue(
                          Number(formatUnits(votes.against.total, 18)),
                        )}
                      </div>
                      <div className="gap-2 py-1 text-sm leading-5 xl:h-8 xl:text-sm flex flex-row items-center justify-center bg-[var(--dark-background)]">
                        <span className="h-1 w-1 block bg-[var(--abstained)]"></span>
                        {NumbersService.parseNumericValue(
                          Number(formatUnits(votes.abstain.total, 18)),
                        )}
                      </div>
                    </div>
                  </div>
                </ProposalListItemBody>
              </ProposalListItem>
            );
          })
        )}
        {totalPages > 1 && (
          <Pagination className="mt-4">
            <PaginationContent>
              <PaginationItem>
                <PaginationPrevious
                  href="#"
                  onClick={(e) => {
                    e.preventDefault();
                    handlePageChange(currentPage - 1);
                  }}
                  className={
                    currentPage === 1 ? "pointer-events-none opacity-50" : ""
                  }
                />
              </PaginationItem>
              {paginationRange.map((pageNumber, index) => {
                if (pageNumber === DOTS) {
                  return (
                    <PaginationItem key={`${pageNumber}-${index}`}>
                      <span className="h-10 w-10 flex items-center justify-center">
                        ...
                      </span>
                    </PaginationItem>
                  );
                }

                return (
                  <PaginationItem key={pageNumber}>
                    <PaginationLink
                      href="#"
                      onClick={(e) => {
                        e.preventDefault();
                        handlePageChange(pageNumber as number);
                      }}
                      isActive={currentPage === pageNumber}
                    >
                      {pageNumber}
                    </PaginationLink>
                  </PaginationItem>
                );
              })}
              <PaginationItem>
                <PaginationNext
                  href="#"
                  onClick={(e) => {
                    e.preventDefault();
                    handlePageChange(currentPage + 1);
                  }}
                  className={
                    currentPage === totalPages
                      ? "pointer-events-none opacity-50"
                      : ""
                  }
                />
              </PaginationItem>
            </PaginationContent>
          </Pagination>
        )}
      </ProposalCardBody>
    </ProposalCard>
  );
};
