// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20, SafeERC20} from "@oz/token/ERC20/utils/SafeERC20.sol";
import {IOblumVault} from "./IOblum.sol";

/**
 * @title OblumOneTime
 * @notice A deposit address made for one note. Whatever is sent to it can go to exactly two places: into the vault as that note, or
 *         to the note's exit address.
 */
contract OblumOneTime {
  using SafeERC20 for IERC20;

  IOblumVault public immutable VAULT;
  address public immutable ASSET;
  uint256 public immutable PRECOMMITMENT;
  address public immutable EXIT_ADDRESS;

  error NotExitAddress();
  error EtherTransferFailed();

  constructor(IOblumVault vault, address asset, uint256 precommitment, address exitAddress) {
    VAULT = vault;
    ASSET = asset;
    PRECOMMITMENT = precommitment;
    EXIT_ADDRESS = exitAddress;
  }

  receive() external payable {}

  /// @notice Turns the balance, up to the vault's limit for one deposit, into the note. Anyone can send this.
  function collect() external returns (uint256 amount) {
    amount = IERC20(ASSET).balanceOf(address(this));
    uint256 most = VAULT.maxDepositOf(ASSET);
    if (amount > most) amount = most;
    IERC20(ASSET).forceApprove(address(VAULT), amount);
    VAULT.deposit(ASSET, amount, PRECOMMITMENT, EXIT_ADDRESS);
  }

  /// @notice Takes back anything that did not become the note: a second transfer, an amount over the limit, another token.
  function rescue(address token, address to) external {
    if (msg.sender != EXIT_ADDRESS) revert NotExitAddress();
    if (token == address(0)) {
      (bool ok,) = to.call{value: address(this).balance}("");
      if (!ok) revert EtherTransferFailed();
    } else {
      IERC20(token).safeTransfer(to, IERC20(token).balanceOf(address(this)));
    }
  }
}

/**
 * @title OblumOneTimeFactory
 * @notice Gives every note its own deposit address, known before anything is deployed, so tokens can be sent straight from an
 *         exchange or a wallet with a plain transfer and no approval.
 */
contract OblumOneTimeFactory {
  IOblumVault public immutable VAULT;

  event Opened(address indexed oneTime, address indexed asset, uint256 precommitment, address exitAddress);

  constructor(IOblumVault vault) {
    VAULT = vault;
  }

  function addressOf(address asset, uint256 precommitment, address exitAddress) public view returns (address) {
    bytes32 code = keccak256(abi.encodePacked(type(OblumOneTime).creationCode, abi.encode(VAULT, asset, precommitment, exitAddress)));
    return address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), address(this), bytes32(0), code)))));
  }

  /// @notice Deploys the address if needed and turns what it received into the note.
  function collect(address asset, uint256 precommitment, address exitAddress) external returns (address oneTime, uint256 amount) {
    oneTime = open(asset, precommitment, exitAddress);
    amount = OblumOneTime(payable(oneTime)).collect();
  }

  /// @notice Deploys the address without depositing, so the exit address can rescue from it.
  function open(address asset, uint256 precommitment, address exitAddress) public returns (address oneTime) {
    oneTime = addressOf(asset, precommitment, exitAddress);
    if (oneTime.code.length == 0) {
      new OblumOneTime{salt: bytes32(0)}(VAULT, asset, precommitment, exitAddress);
      emit Opened(oneTime, asset, precommitment, exitAddress);
    }
  }
}
