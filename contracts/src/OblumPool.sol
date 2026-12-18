// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20, SafeERC20} from "@oz/token/ERC20/utils/SafeERC20.sol";
import {PrivacyPool} from "contracts/PrivacyPool.sol";
import {ProofLib} from "contracts/lib/ProofLib.sol";
import {IPrivacyPool} from "interfaces/IPrivacyPool.sol";
import {IOblumVault} from "./IOblum.sol";

/**
 * @title OblumPool
 * @notice Holds one ERC-20 and the note tree for it. All note logic (deposit, withdraw, ragequit) is the upstream PrivacyPool
 *         (0xbow privacy-pools-core, Apache-2.0); this contract only says how tokens move in and out.
 * @dev Two rules are added. A deposit must deliver exactly the amount recorded, and a private withdrawal must go through a
 *      processor the vault lists, which is where the exit fee and the swap checks live. Ragequit has no such rule: the address
 *      recorded for a note can always take it back here without any role.
 *
 *      Ragequit of an original deposit is free. A note that came out of a swap pays the same exit fee as a normal exit, because
 *      otherwise ragequit would simply be the free way out after trading. That fee can never stop the ragequit: it is one plain
 *      token transfer, and if the token refuses it, the owner gets the whole amount.
 */
contract OblumPool is PrivacyPool {
  using SafeERC20 for IERC20;

  uint256 public constant EXIT_FEE_BPS = 50;

  address public immutable FEE_ROUTER;

  /// @notice Labels of notes made by a swap. Their change notes keep the label and so the rule.
  mapping(uint256 label => bool) public isSwapOutput;

  event RagequitFee(uint256 indexed label, uint256 fee);

  error NotAProcessor();
  error EtherNotAccepted();
  error AmountMismatch();

  constructor(address vault, address withdrawalVerifier, address ragequitVerifier, address asset)
    PrivacyPool(vault, withdrawalVerifier, ragequitVerifier, asset)
  {
    FEE_ROUTER = IOblumVault(vault).FEE_ROUTER();
  }

  /// @notice Called by the vault in the same transaction that deposits a swap's result.
  function markSwapOutput(uint256 label) external onlyEntrypoint {
    isSwapOutput[label] = true;
  }

  function _pull(address sender, uint256 amount) internal override {
    if (msg.value != 0) revert EtherNotAccepted();
    IERC20 token = IERC20(ASSET);
    uint256 before = token.balanceOf(address(this));
    token.safeTransferFrom(sender, address(this), amount);
    if (token.balanceOf(address(this)) != before + amount) revert AmountMismatch();
  }

  function _push(address recipient, uint256 amount) internal override {
    // msg.sig is the entry point that was called: withdraw (recipient = the processor) or ragequit (recipient = the depositor).
    if (msg.sig == IPrivacyPool.withdraw.selector) {
      if (!IOblumVault(address(ENTRYPOINT)).isProcessor(recipient)) revert NotAProcessor();
    } else {
      uint256 label = ProofLib.label(abi.decode(msg.data[4:], (ProofLib.RagequitProof)));
      if (isSwapOutput[label]) amount -= _ragequitFee(label, amount);
    }
    IERC20(ASSET).safeTransfer(recipient, amount);
  }

  /// @dev Returns what was really taken: zero when the token refuses the transfer.
  function _ragequitFee(uint256 label, uint256 amount) internal returns (uint256 fee) {
    fee = (amount * EXIT_FEE_BPS) / 10_000;
    if (fee == 0) return 0;
    (bool ok, bytes memory result) = ASSET.call(abi.encodeCall(IERC20.transfer, (FEE_ROUTER, fee)));
    if (!ok || (result.length != 0 && (result.length < 32 || abi.decode(result, (uint256)) != 1))) return 0;
    emit RagequitFee(label, fee);
  }
}
