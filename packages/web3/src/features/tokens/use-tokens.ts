"use client";
import { CELO_BLOCK_TIME } from "@/config/constants";
import { useEnsureChainId } from "@/config/use-ensure-chain-id";
import { useContracts } from "@/features/contracts";
import type { TokenBalance } from "@/types";
import { useMemo } from "react";
import { erc20Abi, formatUnits } from "viem";
import { useAccount, useReadContracts } from "wagmi";

const formatUnitsWithRadix = (value: bigint, decimals: number, radix: number) =>
  parseFloat(formatUnits(value, decimals)).toFixed(radix);

export const useTokens = () => {
  const {
    Locking: { address: veTokenAddress },
    MentoToken: { address: mentoAddress },
  } = useContracts();

  const { isConnected, address } = useAccount();

  const ensuredChainId = useEnsureChainId();

  const { data: tokenData } = useReadContracts({
    allowFailure: false,
    contracts: [
      // mento
      {
        address: mentoAddress,
        abi: erc20Abi,
        functionName: "decimals",
        chainId: ensuredChainId,
      },
      {
        address: mentoAddress,
        abi: erc20Abi,
        functionName: "name",
        chainId: ensuredChainId,
      },
      {
        address: mentoAddress,
        abi: erc20Abi,
        functionName: "symbol",
        chainId: ensuredChainId,
      },
      {
        address: mentoAddress,
        abi: erc20Abi,
        functionName: "totalSupply",
        chainId: ensuredChainId,
      },
      // veMento
      {
        address: veTokenAddress,
        abi: erc20Abi,
        functionName: "decimals",
        chainId: ensuredChainId,
      },
      {
        address: veTokenAddress,
        abi: erc20Abi,
        functionName: "name",
        chainId: ensuredChainId,
      },
      {
        address: veTokenAddress,
        abi: erc20Abi,
        functionName: "symbol",
        chainId: ensuredChainId,
      },
      {
        address: veTokenAddress,
        abi: erc20Abi,
        functionName: "totalSupply",
        chainId: ensuredChainId,
      },
    ],
  });

  const { mentoContractData, veMentoContractData } = useMemo(() => {
    // TODO: consider if fetch is valid since we know this should never change, total supply is nice though
    if (tokenData) {
      const [
        mentoDecimal,
        mentoName,
        mentoSymbol,
        mentoTotalSupply,
        veMentoDecimal,
        veMentoName,
        veMentoSymbol,
        veMentoTotalSupply,
      ] = tokenData;
      return {
        mentoContractData: {
          decimals: mentoDecimal,
          name: mentoName,
          symbol: mentoSymbol,
          totalSupply: mentoTotalSupply,
        },
        veMentoContractData: {
          decimals: veMentoDecimal,
          name: veMentoName,
          symbol: veMentoSymbol,
          totalSupply: veMentoTotalSupply,
        },
      };
    } else {
      return {
        mentoContractData: {
          decimals: 18,
          symbol: "MENTO",
          totalSupply: 610839491208273437600000000n,
          name: "MENTO",
        },
        veMentoContractData: {
          decimals: 18,
          symbol: "veMENTO",
          totalSupply: 0n,
          name: "veMENTO",
        },
      };
    }
  }, [tokenData]);

  const {
    data: balanceData,
    errorUpdateCount: balanceErrorCount,
    refetch: refetchBalances,
  } = useReadContracts({
    allowFailure: false,
    contracts: [
      {
        abi: erc20Abi,
        address: mentoAddress,
        functionName: "balanceOf",
        args: [address!],
        chainId: ensuredChainId,
      },
      {
        abi: erc20Abi,
        address: veTokenAddress,
        functionName: "balanceOf",
        args: [address!],
        chainId: ensuredChainId,
      },
    ],
    scopeKey: "token-hook",
    query: {
      refetchInterval: CELO_BLOCK_TIME * 10,
      enabled: isConnected && !!address,
    },
  });

  const {
    mentoBalance,
    veMentoBalance,
  }: {
    mentoBalance: TokenBalance;
    veMentoBalance: TokenBalance;
  } = useMemo(() => {
    // Keep showing the last good balances when a background refresh fails
    if (balanceData) {
      const [mentoData, veMentoData] = balanceData;
      return {
        mentoBalance: {
          decimals: mentoContractData.decimals,
          symbol: mentoContractData.symbol,
          value: mentoData,
          formatted: formatUnitsWithRadix(
            mentoData,
            mentoContractData.decimals,
            2,
          ),
        },
        veMentoBalance: {
          decimals: veMentoContractData.decimals,
          symbol: veMentoContractData.symbol,
          value: veMentoData,
          formatted: formatUnitsWithRadix(
            veMentoData,
            veMentoContractData.decimals,
            2,
          ),
        },
      };
    } else {
      return {
        mentoBalance: {
          decimals: mentoContractData.decimals,
          symbol: mentoContractData.symbol,
          value: 0n,
          formatted: "0",
        },
        veMentoBalance: {
          decimals: veMentoContractData.decimals,
          symbol: veMentoContractData.symbol,
          value: 0n,
          formatted: "0",
        },
      };
    }
  }, [
    balanceData,
    mentoContractData.decimals,
    mentoContractData.symbol,
    veMentoContractData.decimals,
    veMentoContractData.symbol,
  ]);

  const isBalanceMissing = isConnected && !!address && !balanceData;
  // Each new attempt sets the query back to pending and clears its error. The
  // count stays, so a failing read does not look new every few seconds.
  const isBalanceError = isBalanceMissing && balanceErrorCount > 0;

  return {
    isBalanceLoading: isBalanceMissing && !isBalanceError,
    isBalanceError,
    /**
     * The balances are not known (yet), so the zeros below are placeholders and
     * say nothing about the wallet. Check this before you show or compare them.
     */
    isBalanceUnknown: isBalanceMissing,
    veMentoBalance,
    mentoBalance,
    mentoContractData,
    veMentoContractData,
    refetchBalances,
  };
};
