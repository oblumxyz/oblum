// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {TimelockController} from "@oz/governance/TimelockController.sol";

/**
 * @title OblumTimelock
 * @notice Every change to the vault, the executor and the fee router waits here in public for six hours. The owner can
 *         propose and cancel; once the wait is over anyone can execute. There is no other admin.
 */
contract OblumTimelock is TimelockController {
  uint256 public constant FIXED_DELAY = 6 hours;

  error DelayIsFixed();

  constructor(address owner) TimelockController(FIXED_DELAY, _one(owner), _one(address(0)), address(0)) {}

  /// @dev The wait is six hours for good: not even a proposal that waited can change it.
  function updateDelay(uint256) external pure override {
    revert DelayIsFixed();
  }

  function _one(address a) private pure returns (address[] memory list) {
    list = new address[](1);
    list[0] = a;
  }
}
