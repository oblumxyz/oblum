// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Constants} from "contracts/lib/Constants.sol";
import {ProofLib} from "contracts/lib/ProofLib.sol";
import {IPrivacyPool} from "interfaces/IPrivacyPool.sol";
import {IState} from "interfaces/IState.sol";
import {OblumExecutor} from "../src/OblumExecutor.sol";
import {OblumPool} from "../src/OblumPool.sol";
import {OblumVault} from "../src/OblumVault.sol";
import {OblumBase} from "./OblumBase.sol";

contract OblumSwapTest is OblumBase {
  function _ready(uint256 amount) internal returns (Note memory n) {
    n = _depositAs(alice, address(usdg), amount);
    _approve(n);
  }

  function test_swap_turns_a_note_into_a_note_of_another_asset() public {
    Note memory n = _ready(500e6);
    Plan memory p = _plan(n, 400e6, address(nvda), 1.9e18, 1e6);
    vm.prank(sender);
    uint256 out = exec.swap(p.order);
    // 400 - 0.1 fee - 1 relay - 0.005 exit fee on the relay = 398.895 USDG at 0.005
    assertEq(out, 398.895e6 * 5e27 / 1e18);
    assertEq(usdg.balanceOf(sender), 1e6);
    assertEq(usdg.balanceOf(address(fees)), 0.105e6);
    assertEq(nvda.balanceOf(address(_pool(address(nvda)))), out);
    assertEq(usdg.balanceOf(address(_pool(address(usdg)))), 100e6);
    _assertExecutorEmpty();
    // the new note is spendable at once: no publisher step
    Note memory got = _settled(p, out);
    assertTrue(vault.labelApproved(got.label));
    assertEq(_pool(address(nvda)).depositors(got.label), got.exitAddress);
    _exitAll(got, bob, 0);
    assertEq(nvda.balanceOf(bob), out - (out * 50 + 9_999) / 10_000);
  }

  function test_change_note_keeps_the_rest_and_can_be_spent() public {
    Note memory n = _ready(500e6);
    Plan memory p = _plan(n, 400e6, address(nvda), 0, 0);
    uint256 out = exec.swap(p.order);
    _settled(p, out);
    _exitAll(p.change, bob, 0);
    assertEq(usdg.balanceOf(bob), 99.5e6);
  }

  function test_back_to_usdg_round_trip() public {
    Note memory n = _ready(500e6);
    Plan memory p = _plan(n, 500e6, address(nvda), 0, 0);
    Note memory stock = _settled(p, exec.swap(p.order));
    Plan memory q = _plan(stock, stock.value, address(usdg), 0, 0);
    uint256 out = exec.swap(q.order);
    assertApproxEqAbs(out, 499.75e6, 0.01e6);
    _assertExecutorEmpty();
  }

  // ---------------------------------------------------------------- what the sender cannot do

  function _swapData(Plan memory p) internal pure returns (OblumExecutor.SwapData memory) {
    return abi.decode(p.order.withdrawal.data, (OblumExecutor.SwapData));
  }

  function _expectContext(Plan memory p, OblumExecutor.SwapData memory d) internal {
    p.order.withdrawal.data = abi.encode(d);
    vm.expectRevert(IPrivacyPool.ContextMismatch.selector);
    exec.swap(p.order);
  }

  function test_changing_any_field_of_the_order_reverts() public {
    Note memory n = _ready(500e6);
    Plan memory p = _plan(n, 400e6, address(nvda), 1.9e18, 1e6);
    OblumExecutor.SwapData memory d;
    d = _swapData(p); d.tokenOut = address(weth); d.path = _path(address(usdg), address(weth)); _expectContext(p, d);
    p = _plan(n, 400e6, address(nvda), 1.9e18, 1e6);
    OblumExecutor.SwapData memory o = _swapData(p);
    d = _copy(o); d.minOut = 0; _expectContext(p, d);
    d = _copy(o); d.precommitment += 1; _expectContext(p, d);
    d = _copy(o); d.exitAddress = sender; _expectContext(p, d);
    d = _copy(o); d.relayer = sender; _expectContext(p, d);
    d = _copy(o); d.relayFee = 50e6; _expectContext(p, d);
    d = _copy(o); d.deadline += 1; _expectContext(p, d);
    d = _copy(o); d.path = abi.encodePacked(address(usdg), uint24(3000), address(nvda)); _expectContext(p, d);
    p.order.withdrawal.data = abi.encode(o);
    exec.swap(p.order);
  }

  function _copy(OblumExecutor.SwapData memory d) internal pure returns (OblumExecutor.SwapData memory) {
    return abi.decode(abi.encode(d), (OblumExecutor.SwapData));
  }

  function test_changing_any_public_signal_reverts() public {
    Note memory n = _ready(500e6);
    Plan memory p = _plan(n, 400e6, address(nvda), 0, 0);
    for (uint256 i; i < 8; ++i) {
      uint256 was = p.order.proof.pubSignals[i];
      p.order.proof.pubSignals[i] = was + 1;
      vm.expectRevert();
      exec.swap(p.order);
      p.order.proof.pubSignals[i] = was;
    }
    p.order.proof.pA[0] ^= 1;
    vm.expectRevert(IPrivacyPool.InvalidProof.selector);
    exec.swap(p.order);
    p.order.proof.pA[0] ^= 1;
    exec.swap(p.order);
  }

  function test_proof_for_another_processor_or_pool_is_refused() public {
    Note memory n = _ready(500e6);
    Plan memory p = _plan(n, 400e6, address(nvda), 0, 0);
    // Sent to the vault instead, with instructions the vault can read: the proof still names the executor.
    IPrivacyPool.Withdrawal memory w = p.order.withdrawal;
    w = IPrivacyPool.Withdrawal({
      processooor: w.processooor, data: abi.encode(OblumVault.ExitData(bob, address(0), 0, block.timestamp + 600, false))
    });
    vm.expectRevert(IPrivacyPool.InvalidProcessooor.selector);
    vault.exit(address(usdg), w, p.order.proof);
    p.order.tokenIn = address(weth);
    vm.expectRevert(IPrivacyPool.ContextMismatch.selector);
    exec.swap(p.order);
  }

  function test_double_spend_reverts() public {
    Note memory n = _ready(500e6);
    Plan memory p = _plan(n, 200e6, address(nvda), 0, 0);
    Plan memory q = _plan(n, 200e6, address(nvda), 0, 0);
    exec.swap(p.order);
    vm.expectRevert(IState.NullifierAlreadySpent.selector);
    exec.swap(p.order);
    vm.expectRevert(IState.NullifierAlreadySpent.selector);
    exec.swap(q.order);
  }

  function test_old_state_root_expires_after_64_inserts() public {
    Note memory n = _ready(500e6);
    Plan memory p = _plan(n, 200e6, address(nvda), 0, 0);
    uint256 snap = vm.snapshotState();
    for (uint256 i; i < 63; ++i) _depositAs(bob, address(usdg), 1e6);
    exec.swap(p.order);
    vm.revertToState(snap);
    for (uint256 i; i < 64; ++i) _depositAs(bob, address(usdg), 1e6);
    vm.expectRevert(IPrivacyPool.UnknownStateRoot.selector);
    exec.swap(p.order);
  }

  function test_old_association_root_stays_good() public {
    Note memory n = _ready(500e6);
    Plan memory p = _plan(n, 200e6, address(nvda), 0, 0);
    for (uint256 i; i < 5; ++i) _approve(_depositAs(bob, address(usdg), 1e6));
    assertTrue(vault.labelRoot() != p.order.proof.pubSignals[5]);
    exec.swap(p.order);
  }

  function test_unapproved_note_cannot_be_spent_privately() public {
    Note memory n = _depositAs(alice, address(usdg), 500e6);
    Note memory other = _depositAs(bob, address(usdg), 10e6);
    _approve(other);
    labels.push(n.label); // a root the publisher never made
    Plan memory p = _plan(n, 200e6, address(nvda), 0, 0);
    vm.expectRevert(OblumVault.UnknownRoot.selector);
    exec.swap(p.order);
  }

  // ---------------------------------------------------------------- price limits

  function test_fill_below_min_out_reverts_and_keeps_the_note() public {
    Note memory n = _ready(500e6);
    Plan memory p = _plan(n, 400e6, address(nvda), 2.1e18, 0);
    vm.expectRevert(abi.encodeWithSelector(OblumExecutor.TooLittleOut.selector, 1.9995e18, 2.1e18));
    exec.swap(p.order);
    assertFalse(_pool(address(usdg)).nullifierHashes(p.order.proof.pubSignals[1]));
  }

  function test_fill_worse_than_the_feed_band_reverts_even_if_the_trader_set_no_limit() public {
    Note memory n = _ready(500e6);
    Plan memory p = _plan(n, 400e6, address(nvda), 0, 0);
    router.setRate(address(usdg), address(nvda), 4.8e27); // 4% under
    vm.expectRevert();
    exec.swap(p.order);
    router.setRate(address(usdg), address(nvda), 4.86e27); // 2.8% under
    exec.swap(p.order);
  }

  function test_stale_paused_or_broken_price_stops_the_swap() public {
    Note memory n = _ready(500e6);
    Plan memory p = _plan(n, 400e6, address(nvda), 0, 0);
    uint256 t = block.timestamp;
    fNvda.set(200e8, t - 90_001);
    vm.expectRevert(abi.encodeWithSelector(OblumExecutor.StalePrice.selector, address(nvda), t - 90_001));
    exec.swap(p.order);
    fNvda.set(200e8, t + 1);
    vm.expectRevert(abi.encodeWithSelector(OblumExecutor.StalePrice.selector, address(nvda), t + 1));
    exec.swap(p.order);
    fNvda.set(0, t);
    vm.expectRevert(abi.encodeWithSelector(OblumExecutor.BadPrice.selector, address(nvda)));
    exec.swap(p.order);
    fNvda.set(200e8, t);
    nvda.setPaused(true);
    vm.expectRevert(abi.encodeWithSelector(OblumExecutor.PricePaused.selector, address(nvda)));
    exec.swap(p.order);
    nvda.setPaused(false);
    fUsdg.set(1e8, t - 90_001);
    vm.expectRevert(abi.encodeWithSelector(OblumExecutor.StalePrice.selector, address(usdg), t - 90_001));
    exec.swap(p.order);
    fUsdg.set(1e8, t - 90_000);
    exec.swap(p.order);
  }

  function test_deadline_path_and_fee_checks() public {
    Note memory n = _ready(500e6);
    Plan memory p = _plan(n, 400e6, address(nvda), 0, 0);
    vm.warp(block.timestamp + 601);
    vm.expectRevert(OblumExecutor.Expired.selector);
    exec.swap(p.order);
    vm.warp(block.timestamp - 601);

    OblumExecutor.SwapData memory d = _swapData(p);
    d.path = _path(address(usdg), address(weth));
    Plan memory q = _planWith(n, 400e6, d);
    vm.expectRevert(OblumExecutor.BadPath.selector);
    exec.swap(q.order);
    d.path = abi.encodePacked(address(usdg), address(nvda));
    q = _planWith(n, 400e6, d);
    vm.expectRevert(OblumExecutor.BadPath.selector);
    exec.swap(q.order);
    d.path = _path(address(usdg), address(nvda)); d.relayFee = 400e6;
    q = _planWith(n, 400e6, d);
    vm.expectRevert(OblumExecutor.FeesTooHigh.selector);
    exec.swap(q.order);
    d.relayFee = 0; d.tokenOut = address(usdg);
    q = _planWith(n, 400e6, d);
    vm.expectRevert(OblumExecutor.SameToken.selector);
    exec.swap(q.order);
    d.tokenOut = address(router);
    q = _planWith(n, 400e6, d);
    vm.expectRevert(OblumExecutor.UnknownAsset.selector);
    exec.swap(q.order);
  }

  function test_nothing_stays_in_the_executor_even_when_the_router_leaves_some() public {
    Note memory n = _ready(500e6);
    nvda.mint(address(exec), 0.3e18); // somebody sent it tokens
    router.setKeep(5e6);
    Plan memory p = _plan(n, 400e6, address(nvda), 0, 0);
    uint256 out = exec.swap(p.order);
    assertEq(out, 399.9e6 * 5e27 / 1e18);
    _assertExecutorEmpty();
    assertEq(nvda.balanceOf(address(fees)), 0.3e18);
  }

  // ---------------------------------------------------------------- crossing

  function test_cross_settles_two_orders_at_the_feed_price() public {
    Note memory a = _ready(800e6);
    Note memory b = _depositAs(bob, address(nvda), 3e18);
    _approve(b);
    Plan memory pa = _plan(a, 800e6, address(nvda), 3.9e18, 0);
    Plan memory pb = _plan(b, 3e18, address(usdg), 590e6, 0);
    uint256 routerBefore = usdg.balanceOf(address(router));
    (uint256 outA, uint256 outB) = exec.cross(pa.order, pb.order);
    uint256 netB = 2.99925e18;
    uint256 netA = 799.8e6;
    assertEq(outB, netB * 200e6 / 1e18);
    assertEq(outA, netB + (netA - outB) * 5e27 / 1e18);
    assertEq(usdg.balanceOf(address(router)) - routerBefore, netA - outB); // only the difference reached the pool
    _assertExecutorEmpty();
    _settled(pa, outA);
  }

  function test_cross_the_other_way_round_and_the_notes_stay_spendable() public {
    Note memory a = _ready(200e6);
    Note memory b = _depositAs(bob, address(nvda), 3e18);
    _approve(b);
    Plan memory pa = _plan(a, 200e6, address(nvda), 0, 0);
    Plan memory pb = _plan(b, 2e18, address(usdg), 0, 0);
    (uint256 outA, uint256 outB) = exec.cross(pa.order, pb.order);
    assertGt(outA, 0.99e18);
    assertGt(outB, 399e6);
    _assertExecutorEmpty();
    // local trees, in the order the contract inserted them
    leaves[address(usdg)].push(pa.order.proof.pubSignals[0]);
    leaves[address(nvda)].push(pb.order.proof.pubSignals[0]);
    Note memory na = pa.next; na.value = outA; na.label = _labelAt(address(nvda), _pool(address(nvda)).nonce());
    Note memory nb = pb.next; nb.value = outB; nb.label = _labelAt(address(usdg), _pool(address(usdg)).nonce());
    leaves[address(nvda)].push(_commitment(na)); leaves[address(usdg)].push(_commitment(nb));
    labels.push(na.label); labels.push(nb.label);
    _exitAll(na, makeAddr("x"), 0);
    _exitAll(nb, makeAddr("y"), 0);
  }

  function test_cross_refuses_orders_that_are_not_opposite_or_miss_their_limit() public {
    Note memory a = _ready(200e6);
    Note memory b = _ready(200e6);
    Plan memory pa = _plan(a, 200e6, address(nvda), 0, 0);
    Plan memory pb = _plan(b, 200e6, address(nvda), 0, 0);
    vm.expectRevert(OblumExecutor.NotOpposite.selector);
    exec.cross(pa.order, pb.order);
    Note memory c = _depositAs(bob, address(nvda), 1e18);
    _approve(c);
    Plan memory pc = _plan(c, 1e18, address(usdg), 201e6, 0);
    vm.expectRevert();
    exec.cross(pa.order, pc.order);
    assertFalse(_pool(address(nvda)).nullifierHashes(pc.order.proof.pubSignals[1]));
  }

  function _labelAt(address asset, uint256 nonce) internal view returns (uint256) {
    return uint256(keccak256(abi.encodePacked(_pool(asset).SCOPE(), nonce))) % F;
  }

  function _assertExecutorEmpty() internal view {
    assertEq(usdg.balanceOf(address(exec)), 0);
    assertEq(nvda.balanceOf(address(exec)), 0);
    assertEq(weth.balanceOf(address(exec)), 0);
    assertEq(usdg.allowance(address(exec), address(router)), 0);
  }

  function _exitAll(Note memory n, address to, uint256 relayFee) internal {
    IPrivacyPool.Withdrawal memory w = IPrivacyPool.Withdrawal({
      processooor: address(vault),
      data: abi.encode(OblumVault.ExitData(to, address(0), relayFee, block.timestamp + 600, false))
    });
    (ProofLib.WithdrawProof memory p,) = _prove(n, n.value, w);
    vault.exit(n.asset, w, p);
    leaves[n.asset].push(p.pubSignals[0]);
  }
}
