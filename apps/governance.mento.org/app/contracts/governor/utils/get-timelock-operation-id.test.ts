import { describe, expect, it } from "vitest";
import { getTimelockOperationId } from "./get-timelock-operation-id";

// Executed proposals from Celo mainnet. `operationId` is the id the deployed
// TimelockController emitted in `CallScheduled` when each one was queued.
const QUEUED_PROPOSALS = [
  {
    name: "a proposal with one call",
    // https://celoscan.io/tx/0xeeb0b190b3507be26bb8ed9cb7ecbd138dfefe11fc8db8feb1af74d145cf4f27
    targets: ["0x22d9db95E6Ae61c104A7B6F6C78D7993B94ec901"],
    values: [0n],
    calldatas: [
      "0xbb913f41000000000000000000000000c016174b60519bdc24433d4ed2cff6c1efac7881",
    ],
    descriptionHash:
      "0xc18f2de49d374f6945b460337adc92827efc5094ad6e121207efabfbbc910f2c",
    operationId:
      "0xf27528aceab709ebb27a395e69975229667f5ab11cc16f3e35778b10520ad822",
  },
  {
    name: "a proposal with several calls",
    // https://celoscan.io/tx/0xcc7ab83987ae823208d005753406f326a465fdc2d9688259e0d901d9fc75eeab
    targets: [
      "0xefB84935239dAcdecF7c5bA76d8dE40b077B7b33",
      "0xefB84935239dAcdecF7c5bA76d8dE40b077B7b33",
      "0xefB84935239dAcdecF7c5bA76d8dE40b077B7b33",
    ],
    values: [0n, 0n, 0n],
    calldatas: [
      "0xf0ca4adb000000000000000000000000f3caae71eac2da8d78372a62ddb3acddaf3df416000000000000000000000000d5baf8d2072b2db54bed9c4763d591a44c408a98",
      "0xfc20935d000000000000000000000000f3caae71eac2da8d78372a62ddb3acddaf3df4160000000000000000000000000000000000000000000000000000000000000168",
      "0x145d8d18000000000000000000000000d221812de1bd094f35587ee8e174b07b6167d9af000000000000000000000000f3caae71eac2da8d78372a62ddb3acddaf3df416",
    ],
    descriptionHash:
      "0x574f168e703f06cf9145b8b126eae107cb17fa00919ce38cbcb4a0dceb81d03c",
    operationId:
      "0x506717cc8cbc39c5973cb602a704f859fee4967b13469a9d8c9217a0118cab82",
  },
] as const;

describe("getTimelockOperationId", () => {
  it.each(QUEUED_PROPOSALS)(
    "matches the id the timelock emitted for $name",
    ({ targets, values, calldatas, descriptionHash, operationId }) => {
      expect(
        getTimelockOperationId(targets, values, calldatas, descriptionHash),
      ).toBe(operationId);
    },
  );
});
