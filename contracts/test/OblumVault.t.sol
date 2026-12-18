// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ProofLib} from "contracts/lib/ProofLib.sol";
import {IPrivacyPool} from "interfaces/IPrivacyPool.sol";
import {IState} from "interfaces/IState.sol";
import {OblumExecutor} from "../src/OblumExecutor.sol";
import {OblumFeeRouter} from "../src/OblumFeeRouter.sol";
import {OblumOneTime} from "../src/OblumOneTimeFactory.sol";
import {OblumPool} from "../src/OblumPool.sol";
import {OblumTimelock} from "../src/OblumTimelock.sol";
import {OblumVault} from "../src/OblumVault.sol";
import {OblumBase} from "./OblumBase.sol";
import {MockFeed, MockToken} from "./mocks/Mocks.sol";

contract OblumVaultTest is OblumBase {
  function _exit(Note memory n, uint256 amount, OblumVault.ExitData memory d)
    internal
    returns (IPrivacyPool.Withdrawal memory w, ProofLib.WithdrawProof memory p, Note memory change)
  {
    w = IPrivacyPool.Withdrawal({processooor: address(vault), data: abi.encode(d)});
    (p, change) = _prove(n, amount, w);
  }

  function _to(address r) internal view returns (OblumVault.ExitData memory) {
    return OblumVault.ExitData(r, address(0), 0, block.timestamp + 600, false);
  }

  // ---------------------------------------------------------------- exits

  function test_exit_pays_recipient_fee_and_relayer() public {
    Note memory n = _depositAs(alice, address(usdg), 100e6);
    _approve(n);
    OblumVault.ExitData memory d = _to(bob);
    d.relayer = sender; d.relayFee = 2e6;
    (IPrivacyPool.Withdrawal memory w, ProofLib.WithdrawProof memory p,) = _exit(n, 40e6, d);
    vault.exit(address(usdg), w, p);
    assertEq(usdg.balanceOf(bob), 37.8e6);
    assertEq(usdg.balanceOf(sender), 2e6);
    assertEq(usdg.balanceOf(address(fees)), 0.2e6);
    assertEq(usdg.balanceOf(address(vault)), 0);
  }

  function test_exit_changing_any_field_reverts() public {
    Note memory n = _depositAs(alice, address(usdg), 100e6);
    _approve(n);
    (IPrivacyPool.Withdrawal memory w, ProofLib.WithdrawProof memory p,) = _exit(n, 40e6, _to(bob));
    OblumVault.ExitData memory d;
    for (uint256 i; i < 4; ++i) {
      d = _to(bob);
      if (i == 0) d.recipient = sender;
      if (i == 1) d.relayer = sender;
      if (i == 2) d.relayFee = 1e6;
      if (i == 3) d.deadline += 1;
      w.data = abi.encode(d);
      vm.expectRevert(IPrivacyPool.ContextMismatch.selector);
      vault.exit(address(usdg), w, p);
    }
    d = _to(bob); d.unwrap = true; w.data = abi.encode(d);
    vm.expectRevert(OblumVault.NotWeth.selector);
    vault.exit(address(usdg), w, p);
  }

  function test_exit_unwraps_weth() public {
    vm.deal(alice, 1 ether);
    vm.prank(alice);
    weth.deposit{value: 0.4 ether}();
    Note memory n = _depositHeld(alice, address(weth), 0.4 ether);
    _approve(n);
    OblumVault.ExitData memory d = _to(bob); d.unwrap = true;
    (IPrivacyPool.Withdrawal memory w, ProofLib.WithdrawProof memory p,) = _exit(n, 0.4 ether, d);
    vault.exit(address(weth), w, p);
    assertEq(bob.balance, 0.398 ether);
    (bool ok,) = address(vault).call{value: 1}("");
    assertFalse(ok);
  }

  function test_exit_rejects_expired_zero_and_fee_eating() public {
    Note memory n = _depositAs(alice, address(usdg), 100e6);
    _approve(n);
    OblumVault.ExitData memory d = _to(bob); d.relayFee = 39.8e6;
    (IPrivacyPool.Withdrawal memory w, ProofLib.WithdrawProof memory p,) = _exit(n, 40e6, d);
    vm.expectRevert(OblumVault.FeesTooHigh.selector);
    vault.exit(address(usdg), w, p);
    (w, p,) = _exit(n, 0, _to(bob));
    vm.expectRevert(OblumVault.NothingToExit.selector);
    vault.exit(address(usdg), w, p);
    (w, p,) = _exit(n, 40e6, _to(bob));
    vm.warp(block.timestamp + 601);
    vm.expectRevert(OblumVault.Expired.selector);
    vault.exit(address(usdg), w, p);
  }

  function test_pool_cannot_be_used_directly_to_skip_the_fee() public {
    Note memory n = _depositAs(alice, address(usdg), 100e6);
    _approve(n);
    IPrivacyPool.Withdrawal memory w = IPrivacyPool.Withdrawal({processooor: alice, data: ""});
    (ProofLib.WithdrawProof memory p,) = _prove(n, 40e6, w);
    OblumPool pool = _pool(address(usdg));
    vm.prank(alice);
    vm.expectRevert(OblumPool.NotAProcessor.selector);
    pool.withdraw(w, p);
    vm.expectRevert(IState.OnlyEntrypoint.selector);
    pool.deposit(alice, 1, 1);
    vm.expectRevert(IState.OnlyEntrypoint.selector);
    pool.windDown();
  }

  // ---------------------------------------------------------------- ragequit

  function test_ragequit_needs_no_publisher_no_fee_and_only_the_exit_address() public {
    Note memory n = _depositAs(alice, address(usdg), 100e6);
    ProofLib.RagequitProof memory p = _proveExit(n);
    OblumPool pool = _pool(address(usdg));
    vm.prank(bob);
    vm.expectRevert(IPrivacyPool.OnlyOriginalDepositor.selector);
    pool.ragequit(p);
    vm.prank(alice);
    pool.ragequit(p);
    assertEq(usdg.balanceOf(alice), 100e6);
    vm.prank(alice);
    vm.expectRevert(IState.NullifierAlreadySpent.selector);
    pool.ragequit(p);
  }

  function test_ragequit_of_a_swapped_note_and_of_its_change() public {
    Note memory n = _depositAs(alice, address(usdg), 500e6);
    _approve(n);
    Plan memory pl = _plan(n, 200e6, address(nvda), 0, 0);
    uint256 out = exec.swap(pl.order);
    Note memory got = _settled(pl, out);
    ProofLib.RagequitProof memory p = _proveExit(got);
    OblumPool pool = _pool(address(nvda));
    vm.prank(alice); // the old owner address has no right to the new note
    vm.expectRevert(IPrivacyPool.OnlyOriginalDepositor.selector);
    pool.ragequit(p);
    vm.prank(got.exitAddress);
    pool.ragequit(p);
    assertEq(nvda.balanceOf(got.exitAddress), out - out * 50 / 10_000); // a swap output pays the exit fee
    p = _proveExit(pl.change);
    pool = _pool(address(usdg));
    vm.prank(alice);
    pool.ragequit(p);
    assertEq(usdg.balanceOf(alice), 300e6);
  }

  function test_ragequit_works_after_deposits_close_and_processors_are_removed() public {
    Note memory n = _depositAs(alice, address(usdg), 100e6);
    vm.startPrank(address(timelock));
    vault.closeDeposits(address(usdg));
    vault.setProcessor(address(exec), false);
    vm.stopPrank();
    usdg.mint(bob, 10e6);
    vm.startPrank(bob);
    usdg.approve(address(vault), 10e6);
    vm.expectRevert(IState.PoolIsDead.selector);
    vault.deposit(address(usdg), 10e6, 77, bob);
    vm.stopPrank();
    ProofLib.RagequitProof memory p = _proveExit(n);
    OblumPool pool = _pool(address(usdg));
    vm.prank(alice);
    pool.ragequit(p);
    assertEq(usdg.balanceOf(alice), 100e6);
  }

  function test_fake_ragequit_proofs_fail() public {
    Note memory n = _depositAs(alice, address(usdg), 100e6);
    OblumPool pool = _pool(address(usdg));
    Note memory big = n; big.value = 1_000_000e6; // claims more than the note holds
    ProofLib.RagequitProof memory p = _proveExit(big);
    vm.prank(alice);
    vm.expectRevert(IPrivacyPool.InvalidCommitment.selector);
    pool.ragequit(p);
    p.pubSignals[2] = 100e6;
    vm.prank(alice);
    vm.expectRevert(IPrivacyPool.InvalidProof.selector);
    pool.ragequit(p);
  }

  // ---------------------------------------------------------------- deposits and limits

  function test_deposit_limits() public {
    usdg.mint(alice, 100_000e6);
    vm.startPrank(alice);
    usdg.approve(address(vault), type(uint256).max);
    vm.expectRevert(OblumVault.BelowMinimum.selector);
    vault.deposit(address(usdg), 1e6 - 1, 1, alice);
    vm.expectRevert(OblumVault.AboveMaximum.selector);
    vault.deposit(address(usdg), 1_000e6 + 1, 1, alice);
    vm.expectRevert(OblumVault.ZeroAddress.selector);
    vault.deposit(address(usdg), 10e6, 1, address(0));
    vm.expectRevert(OblumVault.UnknownAsset.selector);
    vault.deposit(address(this), 0, 1, alice);
    vault.deposit(address(usdg), 10e6, 1, alice);
    vm.expectRevert(OblumVault.PrecommitmentUsed.selector);
    vault.deposit(address(usdg), 10e6, 1, alice);
    vm.stopPrank();
    usdg.mint(address(_pool(address(usdg))), 49_985e6);
    vm.prank(alice);
    vm.expectRevert(OblumVault.PoolCapReached.selector);
    vault.deposit(address(usdg), 10e6, 2, alice);
  }

  function test_token_that_skims_is_refused() public {
    usdg.mint(alice, 100e6);
    usdg.setSkim(1);
    vm.startPrank(alice);
    usdg.approve(address(vault), 100e6);
    vm.expectRevert();
    vault.deposit(address(usdg), 10e6, 1, alice);
    vm.stopPrank();
  }

  function test_token_callback_cannot_reenter() public {
    usdg.mint(alice, 100e6);
    vm.startPrank(alice);
    usdg.approve(address(vault), 100e6);
    usdg.setHook(address(vault), abi.encodeCall(OblumVault.deposit, (address(usdg), 10e6, 5, alice)));
    vm.expectRevert(bytes4(keccak256("ReentrancyGuardReentrantCall()")));
    vault.deposit(address(usdg), 10e6, 1, alice);
    vm.stopPrank();
  }

  function test_issuer_burning_pool_tokens_leaves_the_last_note_short() public {
    // Stock tokens have an issuer who can burn any balance. This pins down what happens: first come, first served.
    Note memory a = _depositAs(alice, address(nvda), 1e18);
    Note memory b = _depositAs(bob, address(nvda), 1e18);
    OblumPool pool = _pool(address(nvda));
    nvda.adminBurn(address(pool), 0.5e18);
    ProofLib.RagequitProof memory pa = _proveExit(a);
    ProofLib.RagequitProof memory pb = _proveExit(b);
    vm.prank(alice);
    pool.ragequit(pa);
    vm.prank(bob);
    vm.expectRevert();
    pool.ragequit(pb);
  }

  // ---------------------------------------------------------------- association set

  function test_publisher_can_only_add_labels_of_real_deposits() public {
    Note memory n = _depositAs(alice, address(usdg), 10e6);
    uint256[] memory l = new uint256[](1);
    l[0] = n.label;
    vm.expectRevert(OblumVault.NotPublisher.selector);
    vault.approveLabels(address(usdg), l);
    vm.startPrank(publisher);
    vm.expectRevert(OblumVault.UnknownLabel.selector);
    vault.approveLabels(address(nvda), l);
    vm.expectRevert(OblumVault.UnknownAsset.selector);
    vault.approveLabels(address(this), l);
    vm.expectRevert(OblumVault.TooMany.selector);
    vault.approveLabels(address(usdg), new uint256[](0));
    vm.expectRevert(OblumVault.NoRoot.selector);
    vault.latestRoot();
    vault.approveLabels(address(usdg), l);
    vm.expectRevert();
    vault.approveLabels(address(usdg), l); // once only
    vm.stopPrank();
    assertEq(vault.labelCount(), 1);
    vm.expectRevert(OblumVault.NotProcessor.selector);
    vault.pinRoot(0);
    vm.expectRevert(OblumVault.NotProcessor.selector);
    vault.depositOutput(address(usdg), 1, 9, alice);
  }

  /// forge-config: default.fuzz.runs = 24
  function testFuzz_the_on_chain_root_matches_an_independent_tree(uint8 a, uint8 b) public {
    uint256 n = bound(a, 1, 12); uint256 m = bound(b, 1, 12);
    uint256[] memory first = new uint256[](n); uint256[] memory second = new uint256[](m);
    uint256[] memory all = new uint256[](n + m);
    for (uint256 i; i < n; ++i) all[i] = first[i] = _depositAs(alice, address(usdg), 1e6).label;
    for (uint256 i; i < m; ++i) all[n + i] = second[i] = _depositAs(alice, address(usdg), 1e6).label;
    vm.startPrank(publisher);
    vault.approveLabels(address(usdg), first);
    uint256 r1 = vault.labelRoot();
    vault.approveLabels(address(usdg), second);
    vm.stopPrank();
    assertEq(r1, _root(first));
    assertEq(vault.labelRoot(), _root(all));
    assertTrue(vault.knownRoot(r1) && vault.knownRoot(vault.labelRoot()));
    assertEq(_pool(address(usdg)).currentRoot(), _root(leaves[address(usdg)]));
  }

  function _root(uint256[] memory v) internal returns (uint256) {
    string[] memory cmd = new string[](4);
    cmd[0] = "node"; cmd[1] = "test/ffi/prove.mjs"; cmd[2] = "root"; cmd[3] = _csv(v);
    return abi.decode(vm.ffi(cmd), (uint256));
  }

  // ---------------------------------------------------------------- one-time addresses

  function test_one_time_address_receives_a_plain_transfer_and_becomes_the_note() public {
    (uint256 nn, uint256 s) = _secrets();
    uint256 pre = _t2(nn, s);
    address at = factory.addressOf(address(usdg), pre, alice);
    usdg.mint(at, 250e6);
    vm.prank(sender);
    (address made, uint256 amount) = factory.collect(address(usdg), pre, alice);
    assertEq(made, at); assertEq(amount, 250e6);
    OblumPool pool = _pool(address(usdg));
    uint256 label = uint256(keccak256(abi.encodePacked(pool.SCOPE(), pool.nonce()))) % F;
    assertEq(pool.depositors(label), alice);
    leaves[address(usdg)].push(_t4(250e6, label, pre));
    Note memory n = Note(address(usdg), 250e6, label, nn, s, alice);
    _approve(n);
    (IPrivacyPool.Withdrawal memory w, ProofLib.WithdrawProof memory p,) = _exit(n, 250e6, _to(bob));
    vault.exit(address(usdg), w, p);
    assertEq(usdg.balanceOf(bob), 248.75e6);
  }

  function test_one_time_leftovers_go_only_to_the_exit_address() public {
    address at = factory.addressOf(address(usdg), 42, alice);
    usdg.mint(at, 1_500e6); // above the 1,000 limit
    factory.collect(address(usdg), 42, alice);
    assertEq(usdg.balanceOf(at), 500e6);
    vm.expectRevert(OblumVault.PrecommitmentUsed.selector);
    factory.collect(address(usdg), 42, alice);
    vm.prank(bob);
    vm.expectRevert(OblumOneTime.NotExitAddress.selector);
    OblumOneTime(payable(at)).rescue(address(usdg), bob);
    vm.prank(alice);
    OblumOneTime(payable(at)).rescue(address(usdg), alice);
    assertEq(usdg.balanceOf(alice), 500e6);
    vm.deal(at, 1 ether);
    vm.prank(alice);
    OblumOneTime(payable(at)).rescue(address(0), alice);
    assertEq(alice.balance, 1 ether);
  }

  function test_one_time_address_someone_fills_first_is_still_rescuable() public {
    address at = factory.addressOf(address(usdg), 43, alice);
    usdg.mint(at, 1e6); // a stranger sends the minimum and collects
    vm.prank(bob);
    factory.collect(address(usdg), 43, alice);
    usdg.mint(at, 300e6); // the real transfer lands later
    vm.prank(alice);
    OblumOneTime(payable(at)).rescue(address(usdg), alice);
    assertEq(usdg.balanceOf(alice), 300e6);
  }

  // ---------------------------------------------------------------- powers

  function test_deployer_has_no_power_after_launch() public {
    OblumVault.AssetInit[] memory a; address[] memory p;
    vm.expectRevert(OblumVault.AlreadyLaunched.selector);
    vault.launch(a, p);
    vm.prank(alice);
    vm.expectRevert(OblumVault.NotDeployer.selector);
    vault.launch(a, p);
    vm.expectRevert(OblumVault.NotTimelock.selector);
    vault.setLimits(address(usdg), 1, 2, 3);
    vm.expectRevert(OblumVault.NotTimelock.selector);
    vault.setPublisher(alice);
    vm.expectRevert(OblumVault.NotTimelock.selector);
    vault.setProcessor(alice, true);
    vm.expectRevert(OblumVault.NotTimelock.selector);
    vault.closeDeposits(address(usdg));
    vm.expectRevert(OblumExecutor.NotTimelock.selector);
    exec.setFeed(OblumExecutor.FeedInit(address(usdg), address(fUsdg), 1, false, 0, address(0)));
    vm.expectRevert(OblumFeeRouter.NotTimelock.selector);
    fees.setToken(address(usdg), 2, 1);
    vm.expectRevert(OblumFeeRouter.NotTimelock.selector);
    fees.setFloor(1);
  }

  function test_no_deposit_before_launch() public {
    OblumVault v = new OblumVault(address(timelock), address(fees), address(weth), publisher);
    vm.expectRevert(OblumVault.NotLaunched.selector);
    v.deposit(address(usdg), 0, 1, alice);
  }

  function test_timelock_waits_six_hours_and_the_wait_is_fixed() public {
    assertEq(timelock.getMinDelay(), 6 hours);
    bytes memory data = abi.encodeCall(OblumVault.setLimits, (address(usdg), 2e6, 2_000e6, 60_000e6));
    vm.prank(alice);
    vm.expectRevert();
    timelock.schedule(address(vault), 0, data, 0, 0, 6 hours);
    vm.startPrank(owner);
    vm.expectRevert();
    timelock.schedule(address(vault), 0, data, 0, 0, 6 hours - 1);
    timelock.schedule(address(vault), 0, data, 0, 0, 6 hours);
    vm.stopPrank();
    vm.expectRevert();
    timelock.execute(address(vault), 0, data, 0, 0);
    vm.warp(block.timestamp + 6 hours);
    vm.prank(bob); // anyone
    timelock.execute(address(vault), 0, data, 0, 0);
    (, uint256 mn, uint256 mx, uint256 cap) = vault.assetConfig(address(usdg));
    assertEq(mn, 2e6); assertEq(mx, 2_000e6); assertEq(cap, 60_000e6);
    vm.prank(address(timelock));
    vm.expectRevert(OblumTimelock.DelayIsFixed.selector);
    timelock.updateDelay(0);
    assertFalse(timelock.hasRole(timelock.DEFAULT_ADMIN_ROLE(), owner));
  }

  function test_timelock_functions_check_their_input() public {
    vm.startPrank(address(timelock));
    vm.expectRevert(OblumVault.BadLimits.selector);
    vault.setLimits(address(usdg), 0, 2, 3);
    vm.expectRevert(OblumVault.BadLimits.selector);
    vault.setLimits(address(usdg), 3, 2, 3);
    vm.expectRevert(OblumVault.UnknownAsset.selector);
    vault.setLimits(address(this), 1, 2, 3);
    vm.expectRevert(OblumVault.ZeroAddress.selector);
    vault.setProcessor(address(vault), false);
    vm.expectRevert(OblumVault.ZeroAddress.selector);
    vault.setPublisher(address(0));
    OblumPool pool = _pool(address(usdg));
    vm.expectRevert(OblumVault.AssetExists.selector);
    vault.openAsset(OblumVault.AssetInit(address(usdg), pool, 1, 2, 3));
    MockToken t = new MockToken("T", 18);
    vm.expectRevert(OblumVault.PoolMismatch.selector);
    vault.openAsset(OblumVault.AssetInit(address(t), pool, 1, 2, 3));
    vault.setPublisher(bob);
    assertEq(vault.publisher(), bob);
    vm.stopPrank();
  }

  // ---------------------------------------------------------------- fees and burning

  function test_fee_split_and_burn_sale() public {
    MockToken token = new MockToken("OBLUM", 18);
    usdg.mint(address(fees), 100e6 + 3);
    fees.split(address(usdg));
    assertEq(usdg.balanceOf(insurance), 25e6); assertEq(usdg.balanceOf(treasury), 25e6);
    assertEq(fees.burnLot(address(usdg)), 50e6 + 3);
    assertEq(fees.split(address(usdg)), 0);
    vm.expectRevert(OblumFeeRouter.TokenNotSet.selector);
    fees.price(address(usdg));
    vm.expectRevert(OblumFeeRouter.TokenNotSet.selector);
    fees.buy(address(usdg), 1, 0, block.timestamp, bob);

    vm.prank(address(timelock));
    fees.setToken(address(token), 1_000e18, 10e18);
    vm.prank(address(timelock));
    vm.expectRevert(OblumFeeRouter.TokenAlreadySet.selector);
    fees.setToken(address(usdg), 1_000e18, 10e18);

    assertEq(fees.price(address(usdg)), 1_000e18);
    vm.warp(block.timestamp + 12 hours);
    assertEq(fees.price(address(usdg)), 505e18);
    token.mint(bob, 2_000e18);
    vm.startPrank(bob);
    token.approve(address(fees), type(uint256).max);
    vm.expectRevert(abi.encodeWithSelector(OblumFeeRouter.PriceMoved.selector, 505e18));
    fees.buy(address(usdg), 504e18, 0, block.timestamp, bob);
    vm.expectRevert(OblumFeeRouter.NothingToSell.selector);
    fees.buy(address(usdg), 505e18, 51e6, block.timestamp, bob);
    uint256 lot = fees.buy(address(usdg), 505e18, 50e6, block.timestamp, bob);
    assertEq(lot, 50e6 + 3);
    assertEq(token.balanceOf(fees.DEAD()), 505e18);
    assertEq(fees.totalBurned(), 505e18);
    assertEq(fees.price(address(usdg)), 1_010e18);
    vm.expectRevert(OblumFeeRouter.IsTheToken.selector);
    fees.buy(address(token), 1e30, 0, block.timestamp, bob);
    vm.stopPrank();
    vm.warp(block.timestamp + 2 days);
    assertEq(fees.price(address(usdg)), 10e18);
  }

  function testFuzz_fee_split_never_loses_or_invents(uint96[6] calldata amounts) public {
    uint256 sum;
    for (uint256 i; i < 6; ++i) {
      usdg.mint(address(fees), amounts[i]);
      sum += amounts[i];
      fees.split(address(usdg));
      assertEq(usdg.balanceOf(address(fees)) + usdg.balanceOf(insurance) + usdg.balanceOf(treasury), sum);
      assertLe(fees.burnLot(address(usdg)), usdg.balanceOf(address(fees)));
      assertGe(fees.burnLot(address(usdg)) + 4, usdg.balanceOf(insurance) * 2);
    }
  }

  function testFuzz_quote_round_trip_never_gains(uint96 amount, uint64 pNvda) public {
    uint256 a = bound(amount, 1, 1e24);
    fNvda.set(int256(bound(pNvda, 1e6, 1e13)), block.timestamp);
    uint256 u = exec.quote(address(nvda), address(usdg), a);
    assertLe(exec.quote(address(usdg), address(nvda), u), a);
  }

  function _t2(uint256 a, uint256 b) internal pure returns (uint256) { return T3.hash([a, b]); }
}

import {PoseidonT3 as T3} from "poseidon-solidity/PoseidonT3.sol";
