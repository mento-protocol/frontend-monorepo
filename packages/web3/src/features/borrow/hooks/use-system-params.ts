import { useQuery } from "@tanstack/react-query";
import type { SystemParams } from "../types";
import { useChainId } from "wagmi";
import { useBorrowService } from "./use-borrow-service";

export function useSystemParams(symbol = "GBPm") {
  const chainId = useChainId();
  const sdk = useBorrowService();

  return useQuery<SystemParams>({
    // Never refetched, so another chain must not find these limits
    queryKey: ["borrow", "systemParams", symbol, chainId],
    queryFn: () => sdk!.getSystemParams(symbol),
    enabled: !!sdk,
    staleTime: Infinity,
  });
}
