// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ProofLib} from "contracts/lib/ProofLib.sol";
import {IPrivacyPool} from "interfaces/IPrivacyPool.sol";
import {OblumPool} from "../src/OblumPool.sol";
import {OblumVault} from "../src/OblumVault.sol";
import {OblumBase} from "./OblumBase.sol";

/// Random deposits, swaps, crosses, exits and ragequits with real proofs, all against one ledger of open notes.
contract OblumHandler is OblumBase {
  Note[] public open;
  uint256 public swaps; uint256 public crosses; uint256 public exits; uint256 public ragequits; uint256 public failures;

  constructor() { super.setUp(); }
  function setUp() public override {}

  function count() external view returns (uint256) { return open.length; }
  function noteSum(address asset) external view returns (uint256 s) {
    for (uint256 i; i < open.length; ++i) if (open[i].asset == asset) s += open[i].value;
  }
  function sys() external view returns (address v, address e, address f, address u, address n) {
    return (address(vault), address(exec), address(fees), address(usdg), address(nvda));
  }

  function _add(Note memory n) internal { if (n.value != 0) open.push(n); }
  function _remove(uint256 i) internal returns (Note memory n) { n = open[i]; open[i] = open[open.length - 1]; open.pop(); }
  function _pick(uint256 seed, address asset) internal view returns (bool ok, uint256 i) {
    for (uint256 k; k < open.length; ++k) {
      i = (seed % open.length + k) % open.length;
      if (open[i].asset == asset && open[i].value > 1_000) return (true, i);
    }
  }

  function deposit(uint256 amount, bool stock) public {
    Note memory n = stock ? _depositAs(alice, address(nvda), bound(amount, 0.005e18, 5e18)) : _depositAs(alice, address(usdg), bound(amount, 1e6, 1_000e6));
    _approve(n);
    _add(n);
  }

  function swap(uint256 seed, uint256 part, bool stock) public {
    address i = stock ? address(nvda) : address(usdg); address o = stock ? address(usdg) : address(nvda);
    (bool ok, uint256 k) = _pick(seed, i);
    if (!ok) return deposit(part, stock);
    Note memory n = open[k];
    uint256 amount = bound(part, n.value / 2, n.value);
    Plan memory p = _plan(n, amount, o, 0, 0);
    try exec.swap(p.order) returns (uint256 out) {
      _remove(k);
      _add(p.change); _add(_settled(p, out)); ++swaps;
    } catch { ++failures; }
  }

  function cross(uint256 s1, uint256 s2) public {
    (bool a, uint256 i) = _pick(s1, address(usdg));
    (bool b, uint256 j) = _pick(s2, address(nvda));
    if (!a) return deposit(s1, false);
    if (!b) return deposit(s2, true);
    Note memory x = open[i]; Note memory y = open[j];
    Plan memory p = _plan(x, x.value, address(nvda), 0, 0);
    Plan memory q = _plan(y, y.value, address(usdg), 0, 0);
    try exec.cross(p.order, q.order) returns (uint256 outA, uint256 outB) {
      (uint256 hi, uint256 lo) = i > j ? (i, j) : (j, i);
      _remove(hi); _remove(lo);
      leaves[address(usdg)].push(p.order.proof.pubSignals[0]);
      leaves[address(nvda)].push(q.order.proof.pubSignals[0]);
      Note memory na = p.next; na.value = outA; na.label = _label(address(nvda));
      Note memory nb = q.next; nb.value = outB; nb.label = _label(address(usdg));
      leaves[address(nvda)].push(_commitment(na)); leaves[address(usdg)].push(_commitment(nb));
      labels.push(na.label); labels.push(nb.label);
      _add(na); _add(nb); ++crosses;
    } catch { ++failures; }
  }

  function leave(uint256 seed, uint256 part, bool stock) public {
    (bool ok, uint256 k) = _pick(seed, stock ? address(nvda) : address(usdg));
    if (!ok) return;
    Note memory n = open[k];
    uint256 amount = bound(part, n.value / 2 + 1, n.value);
    IPrivacyPool.Withdrawal memory w = IPrivacyPool.Withdrawal({
      processooor: address(vault), data: abi.encode(OblumVault.ExitData(bob, address(0), 0, block.timestamp + 600, false))
    });
    (ProofLib.WithdrawProof memory p, Note memory change) = _prove(n, amount, w);
    try vault.exit(n.asset, w, p) { _remove(k); leaves[n.asset].push(p.pubSignals[0]); _add(change); ++exits; } catch { ++failures; }
  }

  function ragequit(uint256 seed, bool stock) public {
    (bool ok, uint256 k) = _pick(seed, stock ? address(nvda) : address(usdg));
    if (!ok) return;
    Note memory n = _remove(k);
    ProofLib.RagequitProof memory p = _proveExit(n);
    OblumPool pool = _pool(n.asset);
    uint256 before = MockLike(n.asset).balanceOf(n.exitAddress);
    vm.prank(n.exitAddress);
    pool.ragequit(p);
    assertEq(MockLike(n.asset).balanceOf(n.exitAddress) - before, n.value - (pool.isSwapOutput(n.label) ? n.value * 50 / 10_000 : 0));
    ++ragequits;
  }

  function _label(address asset) internal view returns (uint256) {
    OblumPool p = _pool(asset);
    return uint256(keccak256(abi.encodePacked(p.SCOPE(), p.nonce()))) % F;
  }
}

interface MockLike { function balanceOf(address) external view returns (uint256); }

contract OblumInvariantTest is OblumBase {
  OblumHandler h;

  function setUp() public override {
    h = new OblumHandler();
    h.deposit(400e6, false);
    h.deposit(2e18, true);
    targetContract(address(h));
    bytes4[] memory s = new bytes4[](5);
    s[0] = h.deposit.selector; s[1] = h.swap.selector; s[2] = h.cross.selector; s[3] = h.leave.selector; s[4] = h.ragequit.selector;
    targetSelector(FuzzSelector(address(h), s));
  }

  /// forge-config: default.invariant.runs = 10
  /// forge-config: default.invariant.depth = 25
  function invariant_pools_hold_exactly_the_open_notes_and_nothing_sits_elsewhere() public view {
    (address v, address e, address f, address u, address n) = h.sys();
    OblumVault vt = OblumVault(payable(v));
    assertEq(MockLike(u).balanceOf(vt.poolOf(u)), h.noteSum(u));
    assertEq(MockLike(n).balanceOf(vt.poolOf(n)), h.noteSum(n));
    assertEq(MockLike(u).balanceOf(e) + MockLike(n).balanceOf(e), 0);
    assertEq(MockLike(u).balanceOf(v) + MockLike(n).balanceOf(v), 0);
    assertTrue(f != address(0));
    assertEq(h.failures(), 0);
  }

  function afterInvariant() public view {
    assertGt(h.swaps() + h.crosses() + h.exits() + h.ragequits(), 0);
  }
}
