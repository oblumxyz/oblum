// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {PoseidonT3} from "poseidon-solidity/PoseidonT3.sol";
import {ProofLib} from "contracts/lib/ProofLib.sol";
import {IState} from "interfaces/IState.sol";
import {IPrivacyPool} from "interfaces/IPrivacyPool.sol";
import {OblumExecutor} from "../src/OblumExecutor.sol";
import {OblumOneTime} from "../src/OblumOneTimeFactory.sol";
import {OblumPool} from "../src/OblumPool.sol";
import {OblumVault} from "../src/OblumVault.sol";
import {OblumBase} from "./OblumBase.sol";
import {MockToken} from "./mocks/Mocks.sol";

/// Attempts to take an unfair price, block somebody else's order, or leave without the exit fee.
contract OblumHostileTest is OblumBase {
  function _ready(address asset, uint256 amount) internal returns (Note memory n) {
    n = _depositAs(alice, asset, amount);
    _approve(n);
  }

  function test_hostile_cross_at_an_old_feed_price_is_refused() public {
    Plan memory p = _plan(_ready(address(usdg), 200e6), 200e6, address(nvda), 0, 0);
    Plan memory q = _plan(_ready(address(nvda), 1e18), 1e18, address(usdg), 0, 0);
    fNvda.set(200e8, block.timestamp - 20 hours); // inside the swap band's age limit, far too old to trade at
    vm.expectRevert();
    exec.cross(p.order, q.order);
  }

  function _pair(bool allowA, bool allowB) internal returns (Plan memory p, Plan memory q) {
    Note memory a = _ready(address(usdg), 200e6);
    Note memory b = _ready(address(nvda), 1e18);
    p = _plan(a, 200e6, address(nvda), 0, 0);
    q = _plan(b, 1e18, address(usdg), 0, 0);
    if (!allowA) p = _without(a, p);
    if (!allowB) q = _without(b, q);
  }

  function _without(Note memory n, Plan memory p) internal returns (Plan memory) {
    OblumExecutor.SwapData memory d = abi.decode(p.order.withdrawal.data, (OblumExecutor.SwapData));
    d.allowCross = false;
    return _planWith(n, p.amount, d);
  }

  function test_hostile_crossing_needs_both_traders_to_have_agreed() public {
    (Plan memory p, Plan memory q) = _pair(false, true);
    vm.expectRevert(OblumExecutor.CrossNotAllowed.selector);
    exec.cross(p.order, q.order);
    (p, q) = _pair(true, false);
    vm.expectRevert(OblumExecutor.CrossNotAllowed.selector);
    exec.cross(p.order, q.order);
    // flipping the flag afterwards breaks the proof
    OblumExecutor.SwapData memory d = abi.decode(q.order.withdrawal.data, (OblumExecutor.SwapData));
    d.allowCross = true;
    q.order.withdrawal.data = abi.encode(d);
    vm.expectRevert(IPrivacyPool.ContextMismatch.selector);
    exec.cross(p.order, q.order);
    exec.swap(p.order);
  }

  function test_hostile_crossing_stops_on_weekends_old_prices_and_when_the_pool_disagrees() public {
    (Plan memory p, Plan memory q) = _pair(true, true);
    uint256 monday = block.timestamp;
    while ((monday / 1 days + 4) % 7 != 1) monday += 1 days;
    vm.warp(monday);
    fUsdg.set(1e8, monday - 20 hours); // the dollar feed only speaks once a day when nothing moves
    fNvda.set(200e8, monday - 3_601);
    vm.expectRevert(abi.encodeWithSelector(OblumExecutor.StalePrice.selector, address(nvda), monday - 3_601));
    exec.checkCrossPrice(address(nvda));
    fNvda.set(200e8, monday);
    exec.checkCrossPrice(address(nvda));
    pNvda.setTick(-223_338 + 110); // 1.1% apart
    vm.expectRevert();
    exec.checkCrossPrice(address(nvda));
    pNvda.setTick(-223_338 - 110);
    vm.expectRevert();
    exec.cross(p.order, q.order);
    pNvda.setTick(-223_338);
    for (uint256 d = 5; d < 7; ++d) { // Saturday and Sunday, even with a price a minute old
      vm.warp(monday + d * 1 days);
      fNvda.set(200e8, monday + d * 1 days - 60); fUsdg.set(1e8, monday + d * 1 days - 60);
      vm.expectRevert(abi.encodeWithSelector(OblumExecutor.CrossingClosed.selector, address(nvda)));
      exec.checkCrossPrice(address(nvda));
    }
  }

  function testFuzz_pool_average_matches_a_known_price(uint256 dollars) public {
    // 1.0001^tick against Solidity-independent reference points: tick for 200 and 2,000 dollars, both token orders
    dollars = bound(dollars, 1, 2);
    MockV3Like pool = MockV3Like(address(pNvda));
    pool.setTick(dollars == 1 ? int56(-223_338) : int56(-200_312));
    fNvda.set(dollars == 1 ? int256(200e8) : int256(2_000e8), block.timestamp);
    exec.checkCrossPrice(address(nvda));
  }

  function test_hostile_deadline_and_min_out_hold_when_crossing() public {
    Note memory a = _ready(address(usdg), 200e6);
    Note memory b = _ready(address(nvda), 1e18);
    Plan memory p = _plan(a, 200e6, address(nvda), 1.001e18, 0); // asks for more than the feed price gives
    Plan memory q = _plan(b, 1e18, address(usdg), 0, 0);
    vm.expectRevert();
    exec.cross(p.order, q.order);
    p = _plan(a, 200e6, address(nvda), 0, 0);
    vm.warp(block.timestamp + 601);
    fNvda.set(200e8, block.timestamp);
    vm.expectRevert(OblumExecutor.Expired.selector);
    exec.cross(p.order, q.order);
  }

  function test_hostile_ragequit_cannot_be_blocked() public {
    Plan memory p = _plan(_ready(address(usdg), 400e6), 400e6, address(nvda), 0, 0);
    uint256 out = exec.swap(p.order);
    Note memory got = _settled(p, out);
    ProofLib.RagequitProof memory r = _proveExit(got);
    OblumPool pool = _pool(address(nvda));
    // everything a ragequit could lean on is gone: the fee address is refused by the token, prices and deposits are stopped
    nvda.setBlocked(address(fees));
    nvda.setPaused(true);
    fNvda.set(0, 0);
    vm.startPrank(address(timelock));
    vault.closeDeposits(address(nvda));
    vault.setProcessor(address(exec), false);
    vm.stopPrank();
    vm.etch(address(fees), hex"fe");
    vm.etch(address(timelock), hex"fe");
    vm.prank(got.exitAddress);
    pool.ragequit(r);
    assertEq(nvda.balanceOf(got.exitAddress), out); // the fee could not be paid, so the owner keeps it
  }

  function test_ragequit_of_the_change_of_a_swap_output_pays_and_of_a_deposit_does_not() public {
    Plan memory p = _plan(_ready(address(usdg), 400e6), 100e6, address(nvda), 0, 0);
    Note memory got = _settled(p, exec.swap(p.order));
    Plan memory q = _plan(got, got.value / 4, address(usdg), 0, 0);
    _settled(q, exec.swap(q.order));
    ProofLib.RagequitProof memory r = _proveExit(q.change);
    OblumPool pool = _pool(address(nvda));
    vm.prank(got.exitAddress);
    pool.ragequit(r);
    assertEq(nvda.balanceOf(got.exitAddress), q.change.value - q.change.value * 50 / 10_000);
    r = _proveExit(p.change);
    pool = _pool(address(usdg));
    vm.prank(alice);
    pool.ragequit(r);
    assertEq(usdg.balanceOf(alice), 300e6);
  }

  function _priced(Note memory n, uint256 amount, bytes memory path) internal returns (Plan memory) {
    (uint256 a, uint256 b) = _secrets();
    return _planWith(n, amount, OblumExecutor.SwapData({
      tokenOut: address(nvda), minOut: 0, precommitment: PoseidonT3.hash([a, b]), exitAddress: address(0xE), relayer: address(0),
      relayFee: 0, deadline: block.timestamp + 600, path: path, allowCross: true
    }));
  }

  /// A swap's result joins the private set at once, so nobody may add unchecked money to it. A pool run by a stranger, or a token
  /// that calls back in the middle of the route, could pay far more than the note is worth.
  function test_hostile_outside_money_cannot_enter_through_a_swap() public {
    Note memory n = _ready(address(usdg), 10e6); // worth 0.05 NVDA
    MockToken evil = new MockToken("EVIL", 18);
    bytes memory viaEvil = abi.encodePacked(address(usdg), uint24(500), address(evil), uint24(500), address(nvda));
    bytes memory otherPool = abi.encodePacked(address(usdg), uint24(10_000), address(nvda));
    Plan memory a = _priced(n, 10e6, viaEvil);
    Plan memory b = _priced(n, 10e6, otherPool);
    Plan memory c = _priced(n, 10e6, _path(address(usdg), address(nvda)));
    uint256 before = vault.labelCount();
    vm.expectRevert(OblumExecutor.BadPath.selector);
    exec.swap(a.order);
    vm.expectRevert(OblumExecutor.BadPath.selector);
    exec.swap(b.order);
    router.setRate(address(usdg), address(nvda), 5e27 * 20); // the named pool itself, pushed to pay 1 NVDA instead of 0.05
    vm.expectRevert();
    exec.swap(c.order);
    router.setRate(address(usdg), address(nvda), 5e27 * 104 / 100);
    vm.expectRevert();
    exec.swap(c.order);
    assertEq(vault.labelCount(), before);
    router.setRate(address(usdg), address(nvda), 5e27 * 102 / 100);
    exec.swap(c.order); // an ordinary good fill still settles
    assertEq(vault.labelCount(), before + 1);
  }

  /// The same for the part of a matched pair that goes to Uniswap, also when it is too small for the lower bound.
  function test_hostile_outside_money_cannot_enter_through_a_match() public {
    Plan memory p = _plan(_ready(address(usdg), 400e6), 400e6, address(nvda), 0, 0);
    Plan memory q = _plan(_ready(address(nvda), 1e18), 1e18, address(usdg), 0, 0);
    router.setRate(address(usdg), address(nvda), 5e27 * 20);
    vm.expectRevert();
    exec.cross(p.order, q.order);
    q = _plan(_ready(address(nvda), 1.999e18), 1.999e18, address(usdg), 0, 0); // leaves about 0.05% for the pool
    router.setRate(address(usdg), address(nvda), 5e27 * 1_000);
    vm.expectRevert();
    exec.cross(p.order, q.order);
  }

  /// A one-time address takes money from anyone. Strangers can add to it, never trap it.
  function test_hostile_dust_cannot_trap_a_one_time_deposit() public {
    (uint256 n, uint256 sec) = _secrets();
    uint256 pre = PoseidonT3.hash([n, sec]);
    address at = factory.addressOf(address(usdg), pre, alice);
    usdg.mint(at, 100e6);
    usdg.mint(bob, 2_000e6);
    vm.prank(bob);
    usdg.transfer(at, 1);
    vm.prank(bob); // a stranger can also send the transaction
    factory.collect(address(usdg), pre, alice);
    uint256 label = uint256(keccak256(abi.encodePacked(_pool(address(usdg)).SCOPE(), _pool(address(usdg)).nonce()))) % F;
    Note memory mine = Note(address(usdg), 100e6 + 1, label, n, sec, alice);
    assertFalse(vault.labelApproved(label)); // it waits for the check like every deposit
    // Never approved because of the stranger's money: the owner still leaves with everything, without a fee.
    ProofLib.RagequitProof memory r = _proveExit(mine);
    OblumPool pool = _pool(address(usdg));
    vm.prank(alice);
    pool.ragequit(r);
    assertEq(usdg.balanceOf(alice), 100e6 + 1);
    // More money than one deposit may hold does not pass the limit; the rest belongs to the exit address.
    (n, sec) = _secrets();
    pre = PoseidonT3.hash([n, sec]);
    at = factory.addressOf(address(usdg), pre, alice);
    vm.prank(bob);
    usdg.transfer(at, 1_500e6);
    (, uint256 amount) = factory.collect(address(usdg), pre, alice);
    assertEq(amount, 1_000e6);
    vm.prank(alice);
    OblumOneTime(payable(at)).rescue(address(usdg), alice);
    assertEq(usdg.balanceOf(alice), 100e6 + 1 + 500e6);
  }

  /// Every path that names a relay fee pays exactly that to the named relayer, whoever sends the transaction.
  function test_hostile_a_declared_relay_fee_is_always_paid() public {
    address relayer = address(0x4E1A);
    Note memory a = _ready(address(usdg), 400e6);
    Plan memory p = _plan(a, 200e6, address(nvda), 0, 2e6);
    OblumExecutor.SwapData memory d = abi.decode(p.order.withdrawal.data, (OblumExecutor.SwapData));
    d.relayer = relayer;
    p = _planWith(a, 200e6, d);
    Note memory b = _ready(address(nvda), 1e18);
    Plan memory q = _plan(b, 1e18, address(usdg), 0, 0.01e18);
    d = abi.decode(q.order.withdrawal.data, (OblumExecutor.SwapData));
    d.relayer = relayer;
    q = _planWith(b, 1e18, d);
    uint256 snap = vm.snapshotState();
    exec.swap(p.order);
    assertEq(usdg.balanceOf(relayer), 2e6);
    vm.revertToState(snap);
    exec.cross(p.order, q.order);
    assertEq(usdg.balanceOf(relayer), 2e6);
    assertEq(nvda.balanceOf(relayer), 0.01e18);
    vm.revertToState(snap);
    IPrivacyPool.Withdrawal memory w = IPrivacyPool.Withdrawal({
      processooor: address(vault), data: abi.encode(OblumVault.ExitData(sender, relayer, 3e6, block.timestamp + 600, false))
    });
    (ProofLib.WithdrawProof memory e,) = _prove(a, 100e6, w);
    vm.prank(bob);
    vault.exit(address(usdg), w, e);
    assertEq(usdg.balanceOf(relayer), 3e6);
  }

  /// A stranger copies the victim's precommitment into a deposit of their own: smaller or larger, before or after the victim's.
  function test_hostile_copied_deposits_cost_the_victim_nothing_and_give_the_copier_nothing() public {
    for (uint256 k; k < 4; ++k) {
      uint256 snap = vm.snapshotState();
      _copied(k & 1 == 1 ? 500e6 : 2e6, k & 2 == 2);
      vm.revertToState(snap);
      // the mapping copies of the trees are part of the state, so each case starts clean
    }
  }

  function _copied(uint256 copyAmount, bool copyFirst) internal {
    (uint256 n, uint256 sec) = _secrets();
    Note memory copy; Note memory mine;
    if (copyFirst) copy = _depositSame(bob, copyAmount, n, sec);
    mine = _depositSame(alice, 100e6, n, sec);
    if (!copyFirst) copy = _depositSame(bob, copyAmount, n, sec);
    _approve(copy); _approve(mine);
    assertTrue(copy.label != mine.label && _commitment(copy) != _commitment(mine));

    OblumPool pool = _pool(address(usdg));
    ProofLib.RagequitProof memory quit = _proveExit(mine);
    // Seeing the victim's proof does not help: the copier is not the exit address of that label, and has no proof for the copy.
    vm.prank(bob);
    vm.expectRevert(IPrivacyPool.OnlyOriginalDepositor.selector);
    pool.ragequit(quit);
    ProofLib.RagequitProof memory forged = quit;
    (uint256 value, uint256 commitment, uint256 label) = (quit.pubSignals[2], quit.pubSignals[0], quit.pubSignals[3]);
    forged.pubSignals[2] = copy.value; forged.pubSignals[0] = _commitment(copy); forged.pubSignals[3] = copy.label;
    vm.prank(bob);
    vm.expectRevert(IPrivacyPool.InvalidProof.selector);
    pool.ragequit(forged);
    quit.pubSignals[2] = value; quit.pubSignals[0] = commitment; quit.pubSignals[3] = label;

    // Way out one: a private exit of the whole original note.
    uint256 snap = vm.snapshotState();
    IPrivacyPool.Withdrawal memory w = IPrivacyPool.Withdrawal({
      processooor: address(vault), data: abi.encode(OblumVault.ExitData(sender, address(0), 0, block.timestamp + 600, false))
    });
    (ProofLib.WithdrawProof memory e,) = _prove(mine, 100e6, w);
    vault.exit(address(usdg), w, e);
    assertEq(usdg.balanceOf(sender), 99.5e6);
    // After it the copy is dead for everyone, the copier included, and its money stays in the pool.
    ProofLib.RagequitProof memory late = _proveExit(copy);
    vm.prank(bob);
    vm.expectRevert(IState.NullifierAlreadySpent.selector);
    pool.ragequit(late);
    assertEq(usdg.balanceOf(address(pool)), copyAmount);
    vm.revertToState(snap);

    // Way out two: ragequit of the whole original note, with no fee.
    vm.prank(alice);
    pool.ragequit(quit);
    assertEq(usdg.balanceOf(alice), 100e6);
    assertEq(usdg.balanceOf(bob), 0);
  }

  function _depositSame(address who, uint256 amount, uint256 n, uint256 sec) internal returns (Note memory) {
    usdg.mint(who, amount);
    vm.startPrank(who);
    usdg.approve(address(vault), amount);
    (uint256 c, uint256 l) = vault.deposit(address(usdg), amount, PoseidonT3.hash([n, sec]), who);
    vm.stopPrank();
    leaves[address(usdg)].push(c);
    return Note(address(usdg), amount, l, n, sec, who);
  }

  function test_only_the_vault_marks_swap_outputs() public {
    OblumPool pool = _pool(address(usdg));
    vm.expectRevert();
    pool.markSwapOutput(1);
  }

  function test_hostile_public_deposit_cannot_block_a_pending_swap() public {
    Plan memory p = _plan(_ready(address(usdg), 400e6), 400e6, address(nvda), 0, 0);
    uint256 pre = PoseidonT3.hash([p.next.nullifier, p.next.secret]);
    nvda.mint(bob, 1e18);
    vm.startPrank(bob);
    nvda.approve(address(vault), 1e18);
    vault.deposit(address(nvda), 0.005e18, pre, bob); // the smallest deposit allowed, with the victim's precommitment
    vm.stopPrank();
    exec.swap(p.order);
  }

  function test_hostile_swap_cannot_block_a_pending_swap_and_the_real_note_stays_spendable() public {
    Plan memory p = _plan(_ready(address(usdg), 400e6), 400e6, address(nvda), 0, 0);
    Note memory evil = _ready(address(usdg), 10e6);
    Plan memory q = _plan(evil, 10e6, address(nvda), 0, 0);
    // the attacker copies precommitment and exit address into an order of their own
    q.next.nullifier = p.next.nullifier; q.next.secret = p.next.secret; q.next.exitAddress = p.next.exitAddress;
    Plan memory r = _copyOutput(evil, q, p);
    Note memory dust = _settled(r, exec.swap(r.order));
    uint256 out = exec.swap(p.order);
    Note memory real = _settled(p, out);
    assertTrue(dust.label != real.label && _commitment(dust) != _commitment(real));

    // both notes share one nullifier, so only one can be spent: the owner takes the larger one
    IPrivacyPool.Withdrawal memory w = IPrivacyPool.Withdrawal({
      processooor: address(vault), data: abi.encode(OblumVault.ExitData(bob, address(0), 0, block.timestamp + 600, false))
    });
    (ProofLib.WithdrawProof memory e,) = _prove(real, out, w);
    uint256 paid = vault.exit(address(nvda), w, e);
    assertEq(nvda.balanceOf(bob), paid);
    assertGt(paid, out * 994 / 1000);
  }

  function test_hostile_relay_fee_to_yourself_still_pays_the_exit_fee() public {
    Note memory n = _ready(address(usdg), 500e6);
    Plan memory p = _plan(n, 500e6, address(nvda), 0, 497e6); // nearly everything leaves as a relay fee
    uint256 before = usdg.balanceOf(address(fees));
    vm.prank(bob);
    exec.swap(p.order);
    assertEq(usdg.balanceOf(bob), 497e6);
    assertGe(usdg.balanceOf(address(fees)) - before, uint256(497e6) * 50 / 10_000);
  }

  function test_hostile_ragequit_of_a_swap_output_pays_the_exit_fee() public {
    Plan memory p = _plan(_ready(address(usdg), 400e6), 400e6, address(nvda), 0, 0);
    uint256 out = exec.swap(p.order);
    Note memory got = _settled(p, out);
    ProofLib.RagequitProof memory r = _proveExit(got);
    OblumPool pool = _pool(address(nvda));
    vm.prank(got.exitAddress);
    pool.ragequit(r);
    uint256 fee = out * 50 / 10_000;
    assertEq(nvda.balanceOf(address(fees)), fee);
    assertEq(nvda.balanceOf(got.exitAddress), out - fee);
  }

  function _copyOutput(Note memory n, Plan memory own, Plan memory victim) internal returns (Plan memory r) {
    (r) = _planSame(n, own, victim);
    r.next = own.next;
  }
}

interface MockV3Like { function setTick(int56 t) external; }
