// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@oz/token/ERC20/IERC20.sol";
import {CommitmentVerifier} from "contracts/verifiers/CommitmentVerifier.sol";
import {WithdrawalVerifier} from "contracts/verifiers/WithdrawalVerifier.sol";
import {ProofLib} from "contracts/lib/ProofLib.sol";
import {IPrivacyPool} from "interfaces/IPrivacyPool.sol";
import {IOblumVault, ISwapRouter02} from "../src/IOblum.sol";
import {OblumExecutor} from "../src/OblumExecutor.sol";
import {OblumFeeRouter} from "../src/OblumFeeRouter.sol";
import {OblumOneTimeFactory} from "../src/OblumOneTimeFactory.sol";
import {OblumPool} from "../src/OblumPool.sol";
import {OblumTimelock} from "../src/OblumTimelock.sol";
import {OblumVault} from "../src/OblumVault.sol";
import {OblumBase} from "./OblumBase.sol";
import {MockToken, MockWeth} from "./mocks/Mocks.sol";

/// The whole system on a fork of Robinhood Chain: the real tokens, Chainlink feeds, Uniswap pools and Poseidon libraries.
/// Run with RH_FORK_URL set; skipped otherwise.
contract OblumForkTest is OblumBase {
  struct A { address token; address feed; uint24 fee; address pool; uint256 min; uint256 max; uint256 cap; bool stock; }

  address constant ROUTER = 0xCaf681a66D020601342297493863E78C959E5cb2;
  A[] list;
  bool forked;

  function setUp() public override {
    string memory url = vm.envOr("RH_FORK_URL", string(""));
    if (bytes(url).length == 0) return;
    vm.createSelectFork(url);
    forked = true;
    assertEq(block.chainid, 4663);
    usdg = MockToken(payable(0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168));
    weth = MockWeth(payable(0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73));
    nvda = MockToken(payable(0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC));
    list.push(A(address(usdg), 0x61B7e5650328764B076A108EFF5fa7282a1B9aD2, 0, 0x52e65B17fB6E5BA00Ed806f37Afcd2DaA50271Ca, 1e6, 500e6, 25_000e6, false));
    list.push(A(address(weth), 0x78F3556b67E17Df817D51Ef5a990cDaF09E8d3A9, 100, 0x52e65B17fB6E5BA00Ed806f37Afcd2DaA50271Ca, 0.0007e18, 0.35e18, 17.5e18, false));
    list.push(A(address(nvda), 0x379EC4f7C378F34a1B47E4F3cbeBCbAC3E8E9F15, 500, 0xd4EB21209C4D6093f80B5b84f5C45cc093EA14a3, 0.0075e18, 3.7e18, 185e18, true));
    list.push(A(0xc0D6457C16Cc70d6790Dd43521C899C87ce02f35, 0x7C38C00C30BEe9378381E7B6135d7283356D71b1, 500, 0xBFEB2e8aDC8AD18878cB4c625e24030B9671E44D, 0.0015e18, 0.7e18, 35e18, true));
    list.push(A(0xdF0992E440dD0be65BD8439b609d6D4366bf1CB5, 0x6652eDf64bA3731C4F2D3ce821A0Fb1f1f6b482a, 3000, 0x654E4143e82a5824445Ade0824351C2A9ACD95a8, 0.025e18, 11.5e18, 575e18, true));
    list.push(A(0x12f190a9F9d7D37a250758b26824B97CE941bF54, 0xD5a1508ceD74c084eBf3cBe853e2C968fB2a651C, 3000, 0x8AC92DA74AB5F3b1d024Dc1943Ad7e15Dc4179Ef, 0.004e18, 1.9e18, 95e18, true));
    list.push(A(0x4a0E65A3EcceC6dBe60AE065F2e7bb85Fae35eEa, 0xB265810950ba6c5C0Ff821c9963014a56fD8Bffb, 500, 0xc61284332117c3FB23A2A56cceFFD07F7aF60029, 0.007e18, 3.3e18, 165e18, true));

    timelock = new OblumTimelock(owner);
    fees = new OblumFeeRouter(address(timelock), insurance, treasury);
    vault = new OblumVault(address(timelock), address(fees), address(weth), publisher);
    address wv = address(new WithdrawalVerifier()); address cv = address(new CommitmentVerifier());
    OblumExecutor.FeedInit[] memory fi = new OblumExecutor.FeedInit[](list.length);
    OblumVault.AssetInit[] memory a = new OblumVault.AssetInit[](list.length);
    for (uint256 i; i < list.length; ++i) {
      A memory x = list[i];
      fi[i] = OblumExecutor.FeedInit(x.token, x.feed, 90_000, x.stock, i == 0 ? 90_000 : 3_600, i == 0 ? address(0) : x.pool);
      a[i] = OblumVault.AssetInit(x.token, new OblumPool(address(vault), wv, cv, x.token), x.min, x.max, x.cap);
    }
    exec = new OblumExecutor(IOblumVault(address(vault)), address(fees), address(timelock), ISwapRouter02(ROUTER), fi);
    factory = new OblumOneTimeFactory(IOblumVault(address(vault)));
    address[] memory p = new address[](1);
    p[0] = address(exec);
    vault.launch(a, p);
  }

  /// Tokens come from the Uniswap pool that holds them, by a plain transfer, so every transfer rule of the token applies.
  function _fund(address who, uint256 i, uint256 amount) internal {
    vm.prank(list[i].pool);
    IERC20(list[i].token).transfer(who, amount);
  }

  function test_fork_every_asset_round_trip() public {
    if (!forked) { vm.skip(true); return; }
    for (uint256 i = 1; i < list.length; ++i) {
      (,,, uint256 updated,) = _feed(list[i].feed);
      if (block.timestamp - updated > 90_000) { emit log_named_address("feed closed, asset skipped", list[i].token); continue; }
      _fund(alice, 0, 100e6);
      Note memory n = _depositHeld(alice, address(usdg), 100e6);
      _approve(n);
      OblumExecutor.SwapData memory d;
      Plan memory p = _plan(n, 60e6, list[i].token, 0, 0);
      (n.nullifier, n.secret) = (n.nullifier, n.secret);
      // the same order with the asset's own pool fee
      d = abi.decode(p.order.withdrawal.data, (OblumExecutor.SwapData));
      d.path = abi.encodePacked(address(usdg), list[i].fee, list[i].token);
      Note memory next = p.next;
      p = _planWith(n, 60e6, d); p.next = next;
      uint256 expected = exec.quote(address(usdg), list[i].token, 60e6);
      uint256 g = gasleft();
      uint256 out = exec.swap(p.order);
      emit log_named_uint("swap gas", g - gasleft());
      emit log_named_uint("out vs feed, bps", out * 10_000 / expected);
      Note memory got = _settled(p, out);
      assertEq(IERC20(list[i].token).balanceOf(address(_pool(list[i].token))), out);
      assertEq(IERC20(list[i].token).balanceOf(address(exec)), 0);

      // half leaves to a fresh address with the private proof, the change note leaves by ragequit
      IPrivacyPool.Withdrawal memory w = IPrivacyPool.Withdrawal({
        processooor: address(vault), data: abi.encode(OblumVault.ExitData(bob, address(0), 0, block.timestamp + 600, false))
      });
      (ProofLib.WithdrawProof memory e, Note memory change) = _prove(got, out / 2, w);
      uint256 paid = vault.exit(list[i].token, w, e);
      leaves[list[i].token].push(e.pubSignals[0]);
      assertEq(IERC20(list[i].token).balanceOf(bob), paid);
      ProofLib.RagequitProof memory r = _proveExit(change);
      OblumPool pool = _pool(list[i].token);
      vm.prank(change.exitAddress);
      pool.ragequit(r);
      assertEq(IERC20(list[i].token).balanceOf(change.exitAddress), change.value - change.value * 50 / 10_000);
      assertEq(IERC20(list[i].token).balanceOf(address(pool)), 0);
    }
  }

  function test_fork_cross_usdg_against_nvda() public {
    if (!forked) { vm.skip(true); return; }
    (,,, uint256 updated,) = _feed(list[2].feed);
    if (block.timestamp - updated > 90_000) { vm.skip(true); return; }
    // The pool averages are the real ones. Only the age of the price is moved when the fork was taken in a quiet hour.
    _freshen(list[0].feed); _freshen(list[2].feed);
    _fund(alice, 0, 200e6); _fund(bob, 2, 0.5e18);
    Note memory a = _depositHeld(alice, address(usdg), 200e6); Note memory b = _depositHeld(bob, address(nvda), 0.5e18);
    _approve(a); _approve(b);
    Plan memory p = _plan(a, 200e6, address(nvda), 0, 0);
    Plan memory q = _plan(b, 0.5e18, address(usdg), 0, 0);
    uint256 g = gasleft();
    (uint256 outA, uint256 outB) = exec.cross(p.order, q.order);
    emit log_named_uint("cross gas", g - gasleft());
    assertEq(nvda.balanceOf(address(_pool(address(nvda)))), outA);
    assertEq(usdg.balanceOf(address(_pool(address(usdg)))), outB);
    assertEq(usdg.balanceOf(address(exec)) + nvda.balanceOf(address(exec)), 0);
  }

  function _freshen(address feed) internal {
    (uint80 r, int256 a, uint256 s, uint256 u, uint80 q) = _feed(feed);
    if (block.timestamp - u <= 3_600) return;
    emit log_named_uint("price age moved, seconds", block.timestamp - u);
    vm.mockCall(feed, abi.encodeCall(IFeed.latestRoundData, ()), abi.encode(r, a, s, block.timestamp - 60, q));
  }

  function test_fork_pool_averages_agree_with_the_feeds() public {
    if (!forked) { vm.skip(true); return; }
    for (uint256 i; i < list.length; ++i) {
      _freshen(list[i].feed);
      exec.checkCrossPrice(list[i].token);
    }
  }

  function test_fork_one_time_address_with_the_real_token() public {
    if (!forked) { vm.skip(true); return; }
    address at = factory.addressOf(address(usdg), 99, alice);
    _fund(at, 0, 50e6);
    factory.collect(address(usdg), 99, alice);
    assertEq(usdg.balanceOf(address(_pool(address(usdg)))), 50e6);
  }

  function _feed(address f) internal view returns (uint80, int256, uint256, uint256, uint80) { return IFeed(f).latestRoundData(); }
}

interface IFeed { function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80); }
