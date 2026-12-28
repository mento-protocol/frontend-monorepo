import {
  encodeAbiParameters,
  keccak256,
  parseAbiParameters,
  zeroHash,
} from "viem";

/**
 * Calculate the operation ID the TimelockController assigns to a queued proposal.
 *
 * Mirrors `hashOperationBatch(targets, values, payloads, predecessor, salt)`.
 * The Governor queues every proposal without a predecessor (zero) and uses the
 * description hash as the salt.
 *
 * @param targets - Array of target contract addresses
 * @param values - Array of ETH values to send
 * @param calldatas - Array of encoded function call data
 * @param descriptionHash - Hash of the proposal description
 * @returns The operation ID (bytes32)
 */
export function getTimelockOperationId(
  targets: readonly string[],
  values: readonly bigint[],
  calldatas: readonly `0x${string}`[],
  descriptionHash: `0x${string}`,
): `0x${string}` {
  return keccak256(
    encodeAbiParameters(
      parseAbiParameters("address[], uint256[], bytes[], bytes32, bytes32"),
      [
        targets as readonly `0x${string}`[],
        values,
        calldatas,
        zeroHash,
        descriptionHash,
      ],
    ),
  );
}
