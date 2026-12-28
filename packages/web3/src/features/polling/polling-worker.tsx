"use client";

import { logger } from "@/utils/logger";
import { useInterval } from "@/utils/timeout";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import { useAccount, useChainId } from "wagmi";

const FAST_INTERVAL = 15_000; // 15 seconds, block time

export function PollingWorker() {
  const queryClient = useQueryClient();
  const { address, isConnected, status } = useAccount();
  const chainId = useChainId();

  // TODO debounce toast errors

  const onPoll = useCallback(async () => {
    if (status !== "connected" || !chainId) return;

    logger.debug("Polling for balances");

    // This can fail if the user disconnects or RPC has issues
    if (address && isConnected && chainId) {
      try {
        await queryClient.invalidateQueries({
          queryKey: ["accountBalances", { address, chainId }],
        });
      } catch (error) {
        logger.warn("Balance refresh invalidation failed", { error });
      }
    }
  }, [address, isConnected, chainId, queryClient, status]);

  useEffect(() => {
    onPoll();
  }, [onPoll]);

  useInterval(onPoll, FAST_INTERVAL);

  return null;
}
