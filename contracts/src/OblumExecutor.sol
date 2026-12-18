// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20, SafeERC20} from "@oz/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuardTransient} from "@oz/utils/ReentrancyGuardTransient.sol";
import {ProofLib} from "contracts/lib/ProofLib.sol";
import {IPrivacyPool} from "interfaces/IPrivacyPool.sol";
import {IAggregatorV3, IERC20Decimals, IOblumVault, IStockToken, ISwapRouter02, IUniswapV3Pool} from "./IOblum.sol";

/**
 * @title OblumExecutor
 * @notice The one account that trades for every OBLUM user. A private withdrawal pays it, it swaps on Uniswap, and the result goes
 *         back into the vault as a new note, all in one transaction.
 * @dev Everything the trader chooses sits in SwapData, which is hashed into the proof, so whoever sends the transaction can only
 *      send it or not. The executor keeps no balance: anything left of either token goes to the fee router at the end.
 *
 *      cross() settles two opposite orders against each other at the Chainlink price and sends only the difference to Uniswap.
 *      Nothing is escrowed for that: until the one transaction happens, both notes stay in their owners' hands. Both traders must
 *      have allowed it inside their proof, the prices must be recent, the stock market open, and the ten-minute average of the
 *      Uniswap pool must agree with the feed; each side's own minOut and deadline hold as in a normal swap.
 */
contract OblumExecutor is ReentrancyGuardTransient {
  using SafeERC20 for IERC20;

  struct SwapData {
    address tokenOut;
    uint256 minOut; // least tokenOut the new note may hold
    uint256 precommitment; // of the new note
    address exitAddress; // who can ragequit the new note
    address relayer; // paid relayFee; zero means whoever sends the transaction
    uint256 relayFee; // in tokenIn
    uint256 deadline;
    bytes path; // Uniswap v3 path, tokenIn first, tokenOut last
    bool allowCross; // false: this order may only be swapped, never matched with another order
  }

  struct Order {
    address tokenIn;
    IPrivacyPool.Withdrawal withdrawal;
    ProofLib.WithdrawProof proof;
  }

  struct Feed {
    IAggregatorV3 feed;
    uint32 maxAge;
    uint8 feedDecimals;
    uint8 tokenDecimals;
    bool stock;
    uint32 crossMaxAge;
    IUniswapV3Pool twapPool; // the one pool this token is traded in, against the dollar token; zero for the dollar token itself
  }

  struct FeedInit {
    address token;
    address feed;
    uint32 maxAge; // for the sanity band of swaps
    bool stock;
    uint32 crossMaxAge; // for orders settled at the price itself; zero: this token is never crossed
    address twapPool;
  }

  uint256 public constant SWAP_FEE_CENTI_BPS = 250; // 0.025%, in hundredths of a basis point
  uint256 public constant MAX_DEVIATION_BPS = 300; // a pool fill may not be more than 3% away from the Chainlink price, either way
  uint256 public constant MAX_HOPS = 2; // every named pool is against the dollar token
  uint256 public constant EXIT_FEE_BPS = 50; // on the relay fee: it leaves the vault like any other exit
  uint32 public constant TWAP_WINDOW = 600;
  uint256 public constant MAX_TWAP_GAP_BPS = 100; // feed and pool average may differ by 1% when crossing

  IOblumVault public immutable VAULT;
  address public immutable FEE_ROUTER;
  address public immutable TIMELOCK;
  ISwapRouter02 public immutable ROUTER;

  mapping(address token => Feed) public feeds;

  event Swapped(
    address indexed tokenIn, address indexed tokenOut, uint256 amountIn, uint256 amountOut, uint256 nullifierHash, uint256 commitmentOut
  );
  event Crossed(address indexed tokenA, address indexed tokenB, uint256 amountA, uint256 amountB);
  event FeedSet(address indexed token, address feed, uint32 maxAge, bool stock);

  error NotTimelock();
  error ZeroAddress();
  error Expired();
  error UnknownAsset();
  error SameToken();
  error NotOpposite();
  error BadPath();
  error FeesTooHigh();
  error TooLittleOut(uint256 got, uint256 wanted);
  error TooMuchOut(uint256 got, uint256 most);
  error NoFeed(address token);
  error StalePrice(address token, uint256 updatedAt);
  error PricePaused(address token);
  error BadPrice(address token);
  error CrossNotAllowed();
  error CrossingClosed(address token);
  error PoolDisagrees(address token, uint256 feedPrice, uint256 poolPrice);

  constructor(IOblumVault vault, address feeRouter, address timelock, ISwapRouter02 router, FeedInit[] memory list) {
    if (address(vault) == address(0) || feeRouter == address(0) || timelock == address(0) || address(router) == address(0)) {
      revert ZeroAddress();
    }
    VAULT = vault;
    FEE_ROUTER = feeRouter;
    TIMELOCK = timelock;
    ROUTER = router;
    for (uint256 i; i < list.length; ++i) _setFeed(list[i]);
  }

  /// @notice Adds or replaces the price source of one token. A trader's own minOut always applies as well.
  function setFeed(FeedInit calldata init) external {
    if (msg.sender != TIMELOCK) revert NotTimelock();
    _setFeed(init);
  }

  function _setFeed(FeedInit memory init) internal {
    if (init.token == address(0) || init.feed == address(0) || init.maxAge == 0) revert ZeroAddress();
    if (init.crossMaxAge > init.maxAge) revert BadPrice(init.token);
    if (init.twapPool != address(0)) {
      IUniswapV3Pool p = IUniswapV3Pool(init.twapPool);
      if (p.token0() != init.token && p.token1() != init.token) revert BadPrice(init.token);
    }
    feeds[init.token] = Feed({
      feed: IAggregatorV3(init.feed),
      maxAge: init.maxAge,
      feedDecimals: IAggregatorV3(init.feed).decimals(),
      tokenDecimals: IERC20Decimals(init.token).decimals(),
      stock: init.stock,
      crossMaxAge: init.crossMaxAge,
      twapPool: IUniswapV3Pool(init.twapPool)
    });
    emit FeedSet(init.token, init.feed, init.maxAge, init.stock);
  }

  // ------------------------------------------------------------------ trading

  /// @notice Swaps part or all of a note into a new note of another asset.
  function swap(Order calldata order) external nonReentrant returns (uint256 out) {
    SwapData memory d = abi.decode(order.withdrawal.data, (SwapData));
    uint256 net = _take(order, d);
    out = _pool(order.tokenIn, d.tokenOut, net, net, d.path);
    _give(order, d, out);
    _sweep(order.tokenIn);
    _sweep(d.tokenOut);
  }

  /// @notice Settles two opposite orders with each other at the Chainlink price; Uniswap only sees the difference.
  function cross(Order calldata a, Order calldata b) external nonReentrant returns (uint256 outA, uint256 outB) {
    SwapData memory da = abi.decode(a.withdrawal.data, (SwapData));
    SwapData memory db = abi.decode(b.withdrawal.data, (SwapData));
    if (a.tokenIn != db.tokenOut || b.tokenIn != da.tokenOut) revert NotOpposite();
    if (!da.allowCross || !db.allowCross) revert CrossNotAllowed();
    checkCrossPrice(a.tokenIn);
    checkCrossPrice(b.tokenIn);
    uint256 netA = _take(a, da);
    uint256 netB = _take(b, db);

    uint256 aInB = quote(a.tokenIn, b.tokenIn, netA); // what A's side is worth in B's token
    uint256 usedA = netA;
    uint256 usedB = aInB;
    if (aInB > netB) {
      usedB = netB;
      usedA = quote(b.tokenIn, a.tokenIn, netB);
      if (usedA > netA) usedA = netA;
    }
    outA = usedB;
    outB = usedA;
    if (netA > usedA) outA += _pool(a.tokenIn, b.tokenIn, netA - usedA, netA, da.path);
    if (netB > usedB) outB += _pool(b.tokenIn, a.tokenIn, netB - usedB, netB, db.path);

    emit Crossed(a.tokenIn, b.tokenIn, usedA, usedB);
    _give(a, da, outA);
    _give(b, db, outB);
    _sweep(a.tokenIn);
    _sweep(b.tokenIn);
  }

  /// @dev Withdraws the note's amount to this contract and takes the fees. Returns what is left to trade.
  function _take(Order calldata order, SwapData memory d) internal returns (uint256 net) {
    if (block.timestamp > d.deadline) revert Expired();
    if (order.tokenIn == d.tokenOut) revert SameToken();
    address pool = VAULT.poolOf(order.tokenIn);
    if (pool == address(0) || VAULT.poolOf(d.tokenOut) == address(0)) revert UnknownAsset();

    VAULT.pinRoot(order.proof.pubSignals[5]);
    IPrivacyPool(pool).withdraw(order.withdrawal, order.proof);
    VAULT.pinRoot(0);

    uint256 amount = order.proof.pubSignals[2];
    // The relay fee leaves the vault, so it pays the exit fee too; otherwise paying oneself as relayer would be a free way out.
    uint256 fee = (amount * SWAP_FEE_CENTI_BPS + 999_999) / 1_000_000 + (d.relayFee * EXIT_FEE_BPS + 9_999) / 10_000;
    if (d.relayFee >= amount || fee + d.relayFee >= amount) revert FeesTooHigh();
    net = amount - fee - d.relayFee;
    IERC20 token = IERC20(order.tokenIn);
    token.safeTransfer(FEE_ROUTER, fee);
    if (d.relayFee != 0) token.safeTransfer(d.relayer == address(0) ? msg.sender : d.relayer, d.relayFee);
  }

  /// @dev Puts the result back into the vault as the note the trader asked for.
  function _give(Order calldata order, SwapData memory d, uint256 out) internal {
    if (out < d.minOut) revert TooLittleOut(out, d.minOut);
    IERC20(d.tokenOut).forceApprove(address(VAULT), out);
    (uint256 commitment,) = VAULT.depositOutput(d.tokenOut, out, d.precommitment, d.exitAddress);
    emit Swapped(order.tokenIn, d.tokenOut, order.proof.pubSignals[2], out, order.proof.pubSignals[1], commitment);
  }

  /**
   * @dev Trades `amount`, a part of `whole`, and holds the fill to the Chainlink price on both sides.
   *      The upper side keeps unchecked money out: the result joins the private set at once and skips the deposit limits, so a
   *      pool that pays far more than the note is worth would be a way in for anybody's money. Orders outside the band fail and
   *      the note stays as it was.
   *      A remainder under 0.1% of the order is below what the lower side can judge (Uniswap rounds its fee up); minOut still holds.
   */
  function _pool(address tokenIn, address tokenOut, uint256 amount, uint256 whole, bytes memory path) internal returns (uint256 out) {
    _checkPath(tokenIn, tokenOut, path);
    uint256 fair = quote(tokenIn, tokenOut, amount);
    uint256 floor = amount * 1_000 < whole ? 0 : (fair * (10_000 - MAX_DEVIATION_BPS)) / 10_000;
    uint256 most = (fair * (10_000 + MAX_DEVIATION_BPS)) / 10_000 + 1;
    uint256 before = IERC20(tokenOut).balanceOf(address(this));
    IERC20(tokenIn).forceApprove(address(ROUTER), amount);
    ROUTER.exactInput(ISwapRouter02.ExactInputParams({path: path, recipient: address(this), amountIn: amount, amountOutMinimum: floor}));
    IERC20(tokenIn).forceApprove(address(ROUTER), 0);
    out = IERC20(tokenOut).balanceOf(address(this)) - before;
    if (out < floor) revert TooLittleOut(out, floor);
    if (out > most) revert TooMuchOut(out, most);
  }

  function _sweep(address token) internal {
    uint256 left = IERC20(token).balanceOf(address(this));
    if (left != 0) IERC20(token).safeTransfer(FEE_ROUTER, left);
  }

  /// @dev Every hop must use the pool named for one of its two tokens. No other pool and no other token can be part of a route.
  function _checkPath(address tokenIn, address tokenOut, bytes memory path) internal view {
    uint256 n = path.length;
    if (n < 43 || (n - 20) % 23 != 0 || (n - 20) / 23 > MAX_HOPS) revert BadPath();
    address from = _addressAt(path, 0);
    if (from != tokenIn) revert BadPath();
    for (uint256 at = 20; at < n; at += 23) {
      uint24 fee;
      assembly ("memory-safe") {
        fee := shr(232, mload(add(add(path, 32), at)))
      }
      address to = _addressAt(path, at + 3);
      if (!_named(feeds[from].twapPool, from, to, fee) && !_named(feeds[to].twapPool, from, to, fee)) revert BadPath();
      from = to;
    }
    if (from != tokenOut) revert BadPath();
  }

  function _addressAt(bytes memory path, uint256 at) internal pure returns (address a) {
    assembly ("memory-safe") {
      a := shr(96, mload(add(add(path, 32), at)))
    }
  }

  function _named(IUniswapV3Pool pool, address a, address b, uint24 fee) internal view returns (bool) {
    if (address(pool) == address(0) || pool.fee() != fee) return false;
    (address zero, address one) = (pool.token0(), pool.token1());
    return (zero == a && one == b) || (zero == b && one == a);
  }

  // ------------------------------------------------------------------ prices

  /// @notice Value of `amount` of tokenIn in tokenOut at the two Chainlink prices. Reverts when either is stale or paused.
  function quote(address tokenIn, address tokenOut, uint256 amount) public view returns (uint256) {
    (uint256 pIn, uint256 unitIn) = _price(tokenIn);
    (uint256 pOut, uint256 unitOut) = _price(tokenOut);
    return (amount * pIn * unitOut) / (pOut * unitIn);
  }

  /**
   * @notice Reverts unless `token` may be settled at its feed price right now: a recent price, the stock market open, and the
   *         ten-minute average of its Uniswap pool within 1% of the feed.
   * @dev Saturday and Sunday (UTC) are closed for stocks; outside market hours on other days the feed stops and fails the age check.
   */
  function checkCrossPrice(address token) public view {
    Feed memory f = feeds[token];
    (uint256 price, uint256 unit) = _price(token);
    (,,, uint256 updatedAt,) = f.feed.latestRoundData();
    if (f.crossMaxAge == 0) revert CrossingClosed(token);
    if (block.timestamp - updatedAt > f.crossMaxAge) revert StalePrice(token, updatedAt);
    if (f.stock) {
      uint256 weekday = (block.timestamp / 1 days + 4) % 7; // 0 = Sunday
      if (weekday == 0 || weekday == 6) revert CrossingClosed(token);
    }
    if (address(f.twapPool) == address(0)) return;
    uint256 pool = _poolAverage(token, unit, f.twapPool);
    uint256 gap = pool > price ? pool - price : price - pool;
    if (gap * 10_000 > price * MAX_TWAP_GAP_BPS) revert PoolDisagrees(token, price, pool);
  }

  /// @dev Ten-minute average price of one token, with 18 decimals, through the feed of the pool's other token.
  function _poolAverage(address token, uint256 unit, IUniswapV3Pool pool) internal view returns (uint256) {
    uint32[] memory ago = new uint32[](2);
    ago[0] = TWAP_WINDOW;
    (int56[] memory c,) = pool.observe(ago);
    int256 tick = (int256(c[1]) - int256(c[0])) / int256(uint256(TWAP_WINDOW));
    address zero = pool.token0();
    if (token != zero) tick = -tick;
    (uint256 otherPrice, uint256 otherUnit) = _price(token == zero ? pool.token1() : zero);
    uint256 ratio = _pow(tick < 0 ? uint256(-tick) : uint256(tick));
    uint256 other = tick < 0 ? (unit << 64) / ratio : (unit * ratio) >> 64;
    return (other * otherPrice) / otherUnit;
  }

  /// @dev 1.0001^n with 64 fractional bits. Ticks beyond 400,000 (a price ratio of 2^57) do not occur for these tokens.
  function _pow(uint256 n) internal pure returns (uint256 r) {
    if (n > 400_000) revert BadPrice(address(0));
    r = 1 << 64;
    uint256 b = 18448588748116922571; // 1.0001 * 2^64
    for (; n != 0; n >>= 1) {
      if (n & 1 == 1) r = (r * b) >> 64;
      b = (b * b) >> 64;
    }
  }

  /// @return price with 18 decimals, unit the token's one whole unit
  function _price(address token) internal view returns (uint256 price, uint256 unit) {
    Feed memory f = feeds[token];
    if (address(f.feed) == address(0)) revert NoFeed(token);
    if (f.stock && IStockToken(token).oraclePaused()) revert PricePaused(token);
    (, int256 answer,, uint256 updatedAt,) = f.feed.latestRoundData();
    if (answer <= 0) revert BadPrice(token);
    if (updatedAt > block.timestamp || block.timestamp - updatedAt > f.maxAge) revert StalePrice(token, updatedAt);
    price = uint256(answer) * 10 ** (18 - f.feedDecimals);
    unit = 10 ** f.tokenDecimals;
  }
}
