// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20, SafeERC20} from "@oz/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuardTransient} from "@oz/utils/ReentrancyGuardTransient.sol";

/**
 * @title OblumFeeRouter
 * @notice Receives the fees of the vault and the executor, in whatever asset they were paid. Half is kept for burning OBLUM, a
 *         quarter goes to the insurance fund and a quarter to the treasury. Anyone can call split() and buy().
 * @dev The burn half is sold for OBLUM, and the OBLUM is sent to the dead address: the price of the whole lot falls over a day from
 *      its start to a floor, and the first caller to pay takes it. No oracle, no route, no operator. Until the OBLUM address is set
 *      (once, through the timelock) the burn half simply waits here.
 */
contract OblumFeeRouter is ReentrancyGuardTransient {
  using SafeERC20 for IERC20;

  struct Sale {
    uint256 startPrice;
    uint256 startTime;
  }

  address public constant DEAD = 0x000000000000000000000000000000000000dEaD;
  uint256 public constant SALE_LENGTH = 1 days;

  address public immutable TIMELOCK;
  address public immutable INSURANCE;
  address public immutable TREASURY;

  IERC20 public token;
  uint256 public tokenSetAt;
  uint256 public floorPrice;
  uint256 public firstPrice;
  mapping(address asset => uint256) public burnLot;
  mapping(address asset => Sale) public sales;
  uint256 public totalBurned;

  event Funded(address indexed asset, uint256 toBurn, uint256 toInsurance, uint256 toTreasury);
  event Burned(address indexed asset, address indexed buyer, uint256 lot, uint256 burned);
  event TokenSet(address token, uint256 firstPrice, uint256 floorPrice);
  event FloorChanged(uint256 floorPrice);

  error NotTimelock();
  error ZeroAddress();
  error TokenAlreadySet();
  error TokenNotSet();
  error BadPrices();
  error NothingToSell();
  error PriceMoved(uint256 price);
  error Expired();
  error IsTheToken();

  modifier onlyTimelock() {
    if (msg.sender != TIMELOCK) revert NotTimelock();
    _;
  }

  constructor(address timelock, address insurance, address treasury) {
    if (timelock == address(0) || insurance == address(0) || treasury == address(0)) revert ZeroAddress();
    TIMELOCK = timelock;
    INSURANCE = insurance;
    TREASURY = treasury;
  }

  /// @notice Names the OBLUM token. Works once.
  function setToken(address token_, uint256 firstPrice_, uint256 floorPrice_) external onlyTimelock {
    if (address(token) != address(0)) revert TokenAlreadySet();
    if (token_ == address(0)) revert ZeroAddress();
    if (floorPrice_ == 0 || firstPrice_ < floorPrice_) revert BadPrices();
    token = IERC20(token_);
    tokenSetAt = block.timestamp;
    firstPrice = firstPrice_;
    floorPrice = floorPrice_;
    emit TokenSet(token_, firstPrice_, floorPrice_);
  }

  function setFloor(uint256 floorPrice_) external onlyTimelock {
    if (floorPrice_ == 0) revert BadPrices();
    floorPrice = floorPrice_;
    emit FloorChanged(floorPrice_);
  }

  /// @notice Shares out everything that arrived since the last call.
  function split(address asset) public returns (uint256 fresh) {
    fresh = IERC20(asset).balanceOf(address(this)) - burnLot[asset];
    if (fresh < 4) return 0;
    uint256 quarter = fresh / 4;
    uint256 toBurn = fresh - 2 * quarter;
    burnLot[asset] += toBurn;
    IERC20(asset).safeTransfer(INSURANCE, quarter);
    IERC20(asset).safeTransfer(TREASURY, quarter);
    emit Funded(asset, toBurn, quarter, quarter);
  }

  /// @notice OBLUM asked for the whole burn lot of one asset right now.
  function price(address asset) public view returns (uint256) {
    if (address(token) == address(0)) revert TokenNotSet();
    Sale memory s = sales[asset];
    uint256 start = s.startTime == 0 ? firstPrice : s.startPrice;
    uint256 since = block.timestamp - (s.startTime == 0 ? tokenSetAt : s.startTime);
    if (since >= SALE_LENGTH || start <= floorPrice) return floorPrice;
    return floorPrice + ((start - floorPrice) * (SALE_LENGTH - since)) / SALE_LENGTH;
  }

  /// @notice Burns OBLUM from the caller and gives the lot for it.
  function buy(address asset, uint256 maxPay, uint256 minLot, uint256 deadline, address recipient) external nonReentrant returns (uint256 lot) {
    if (block.timestamp > deadline) revert Expired();
    if (asset == address(token)) revert IsTheToken();
    if (recipient == address(0)) revert ZeroAddress();
    uint256 pay = price(asset);
    if (pay > maxPay) revert PriceMoved(pay);
    split(asset);
    lot = burnLot[asset];
    if (lot == 0 || lot < minLot) revert NothingToSell();
    burnLot[asset] = 0;
    sales[asset] = Sale({startPrice: pay * 2, startTime: block.timestamp});
    totalBurned += pay;
    token.safeTransferFrom(msg.sender, DEAD, pay);
    IERC20(asset).safeTransfer(recipient, lot);
    emit Burned(asset, msg.sender, lot, pay);
  }
}
