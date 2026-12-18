// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {PoseidonT3} from "poseidon-solidity/PoseidonT3.sol";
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
import {MockFeed, MockRouter, MockToken, MockV3Pool, MockWeth} from "./mocks/Mocks.sol";

/// Deploys the whole system on mock tokens and keeps a copy of every tree, so real proofs can be made for it.
abstract contract OblumBase is Test {
  uint256 constant F = 21888242871839275222246405745257275088548364400416034343698204186575808495617;

  struct Note { address asset; uint256 value; uint256 label; uint256 nullifier; uint256 secret; address exitAddress; }

  MockToken usdg; MockToken nvda; MockWeth weth;
  MockFeed fUsdg; MockFeed fNvda; MockFeed fWeth;
  MockRouter router;
  MockV3Pool pNvda; MockV3Pool pWeth;
  OblumTimelock timelock; OblumFeeRouter fees; OblumVault vault; OblumExecutor exec; OblumOneTimeFactory factory;
  address owner = makeAddr("owner"); address publisher = makeAddr("publisher");
  address insurance = makeAddr("insurance"); address treasury = makeAddr("treasury");
  address alice = makeAddr("alice"); address bob = makeAddr("bob"); address sender = makeAddr("sender");

  mapping(address => uint256[]) leaves; // state tree per asset
  uint256[] labels; // association tree
  uint256 seq;

  function _poseidonLibs() internal {
    // The libraries are linked at their canonical Robinhood Chain addresses; put the compiled code there.
    vm.etch(0x3333333C0A88F9BE4fd23ed0536F9B6c427e3B93, vm.getDeployedCode("PoseidonT3.sol:PoseidonT3"));
    vm.etch(0x4443338EF595F44e0121df4C21102677B142ECF0, vm.getDeployedCode("PoseidonT4.sol:PoseidonT4"));
  }

  function setUp() public virtual {
    vm.warp(1_790_000_000);
    _poseidonLibs();
    usdg = new MockToken("USDG", 6); nvda = new MockToken("NVDA", 18); weth = new MockWeth();
    fUsdg = new MockFeed(1e8); fNvda = new MockFeed(200e8); fWeth = new MockFeed(2000e8);
    router = new MockRouter();
    pNvda = new MockV3Pool(address(nvda), address(usdg)); pNvda.setTick(-223_338); // 200 USDG
    pWeth = new MockV3Pool(address(weth), address(usdg)); pWeth.setTick(-200_312); // 2,000 USDG
    router.setRate(address(usdg), address(nvda), 5e27); // 1 USDG = 0.005 NVDA
    router.setRate(address(nvda), address(usdg), 200e6);
    timelock = new OblumTimelock(owner);
    fees = new OblumFeeRouter(address(timelock), insurance, treasury);
    vault = new OblumVault(address(timelock), address(fees), address(weth), publisher);
    address wv = address(new WithdrawalVerifier()); address cv = address(new CommitmentVerifier());
    OblumExecutor.FeedInit[] memory fi = new OblumExecutor.FeedInit[](3);
    fi[0] = OblumExecutor.FeedInit(address(usdg), address(fUsdg), 90_000, false, 90_000, address(0));
    fi[1] = OblumExecutor.FeedInit(address(nvda), address(fNvda), 90_000, true, 3_600, address(pNvda));
    fi[2] = OblumExecutor.FeedInit(address(weth), address(fWeth), 90_000, false, 3_600, address(pWeth));
    exec = new OblumExecutor(IOblumVault(address(vault)), address(fees), address(timelock), ISwapRouter02(address(router)), fi);
    factory = new OblumOneTimeFactory(IOblumVault(address(vault)));
    OblumVault.AssetInit[] memory a = new OblumVault.AssetInit[](3);
    a[0] = OblumVault.AssetInit(address(usdg), new OblumPool(address(vault), wv, cv, address(usdg)), 1e6, 1_000e6, 50_000e6);
    a[1] = OblumVault.AssetInit(address(nvda), new OblumPool(address(vault), wv, cv, address(nvda)), 0.005e18, 5e18, 250e18);
    a[2] = OblumVault.AssetInit(address(weth), new OblumPool(address(vault), wv, cv, address(weth)), 0.0005e18, 0.5e18, 25e18);
    address[] memory p = new address[](1);
    p[0] = address(exec);
    vault.launch(a, p);
  }

  function _pool(address asset) internal view returns (OblumPool) { return OblumPool(vault.poolOf(asset)); }

  function _secrets() internal returns (uint256 n, uint256 s) {
    n = uint256(keccak256(abi.encode("n", ++seq))) % F;
    s = uint256(keccak256(abi.encode("s", seq))) % F;
  }

  function _depositAs(address who, address asset, uint256 amount) internal returns (Note memory note) {
    MockToken(payable(asset)).mint(who, amount);
    note = _depositHeld(who, asset, amount);
  }

  function _depositHeld(address who, address asset, uint256 amount) internal returns (Note memory note) {
    (uint256 n, uint256 s) = _secrets();
    vm.startPrank(who);
    MockToken(payable(asset)).approve(address(vault), amount);
    (uint256 c, uint256 l) = vault.deposit(asset, amount, PoseidonT3.hash([n, s]), who);
    vm.stopPrank();
    leaves[asset].push(c);
    note = Note(asset, amount, l, n, s, who);
  }

  function _approve(Note memory n) internal {
    uint256[] memory one = new uint256[](1);
    one[0] = n.label;
    vm.prank(publisher);
    vault.approveLabels(n.asset, one);
    labels.push(n.label);
  }

  function _csv(uint256[] memory v) internal pure returns (string memory s) {
    for (uint256 i; i < v.length; ++i) s = string.concat(s, i == 0 ? "" : ",", vm.toString(v[i]));
  }

  function _context(IPrivacyPool.Withdrawal memory w, address asset) internal view returns (uint256) {
    return uint256(keccak256(abi.encode(w, _pool(asset).SCOPE()))) % F;
  }

  /// Returns the proof and the change note. `change` secrets are fresh.
  function _prove(Note memory n, uint256 amount, IPrivacyPool.Withdrawal memory w)
    internal
    returns (ProofLib.WithdrawProof memory p, Note memory change)
  {
    (uint256 n2, uint256 s2) = _secrets();
    string[] memory cmd = new string[](13);
    cmd[0] = "node"; cmd[1] = "test/ffi/prove.mjs"; cmd[2] = "withdraw";
    cmd[3] = vm.toString(n.value); cmd[4] = vm.toString(n.label); cmd[5] = vm.toString(n.nullifier); cmd[6] = vm.toString(n.secret);
    cmd[7] = vm.toString(amount); cmd[8] = vm.toString(n2); cmd[9] = vm.toString(s2); cmd[10] = vm.toString(_context(w, n.asset));
    cmd[11] = _csv(leaves[n.asset]); cmd[12] = _csv(labels);
    (p.pA, p.pB, p.pC, p.pubSignals) = abi.decode(vm.ffi(cmd), (uint256[2], uint256[2][2], uint256[2], uint256[8]));
    change = Note(n.asset, n.value - amount, n.label, n2, s2, n.exitAddress);
  }

  function _proveExit(Note memory n) internal returns (ProofLib.RagequitProof memory p) {
    string[] memory cmd = new string[](7);
    cmd[0] = "node"; cmd[1] = "test/ffi/prove.mjs"; cmd[2] = "commitment";
    cmd[3] = vm.toString(n.value); cmd[4] = vm.toString(n.label); cmd[5] = vm.toString(n.nullifier); cmd[6] = vm.toString(n.secret);
    (p.pA, p.pB, p.pC, p.pubSignals) = abi.decode(vm.ffi(cmd), (uint256[2], uint256[2][2], uint256[2], uint256[4]));
  }

  function _path(address i, address o) internal pure returns (bytes memory) { return abi.encodePacked(i, uint24(500), o); }

  struct Plan { OblumExecutor.Order order; Note change; Note next; uint256 amount; }

  /// Builds a whole swap order for `amount` of a note; the output note gets its own exit address.
  function _plan(Note memory n, uint256 amount, address tokenOut, uint256 minOut, uint256 relayFee) internal returns (Plan memory r) {
    (uint256 n3, uint256 s3) = _secrets();
    address exitAddress = address(uint160(uint256(keccak256(abi.encode("exit", seq)))));
    OblumExecutor.SwapData memory d = OblumExecutor.SwapData({
      tokenOut: tokenOut, minOut: minOut, precommitment: PoseidonT3.hash([n3, s3]), exitAddress: exitAddress,
      relayer: address(0), relayFee: relayFee, deadline: block.timestamp + 600, path: _path(n.asset, tokenOut), allowCross: true
    });
    r = _planWith(n, amount, d);
    r.next = Note(tokenOut, 0, 0, n3, s3, exitAddress);
  }

  function _planWith(Note memory n, uint256 amount, OblumExecutor.SwapData memory d) internal returns (Plan memory r) {
    r.order.tokenIn = n.asset;
    r.order.withdrawal = IPrivacyPool.Withdrawal({processooor: address(exec), data: abi.encode(d)});
    (r.order.proof, r.change) = _prove(n, amount, r.order.withdrawal);
    r.amount = amount;
  }

  /// The same order as `own`, but asking for the note of another order.
  function _planSame(Note memory n, Plan memory own, Plan memory other) internal returns (Plan memory r) {
    OblumExecutor.SwapData memory d = abi.decode(other.order.withdrawal.data, (OblumExecutor.SwapData));
    r = _planWith(n, own.amount, d);
  }

  /// Records what a settled order did to the local trees and returns the new note.
  function _settled(Plan memory r, uint256 out) internal returns (Note memory next) {
    OblumPool pool = _pool(r.next.asset);
    next = r.next;
    next.value = out;
    next.label = uint256(keccak256(abi.encodePacked(pool.SCOPE(), pool.nonce()))) % F;
    leaves[r.order.tokenIn].push(r.order.proof.pubSignals[0]);
    leaves[next.asset].push(_commitment(next));
    labels.push(next.label);
  }

  function _commitment(Note memory n) internal pure returns (uint256) {
    return _t4(n.value, n.label, PoseidonT3.hash([n.nullifier, n.secret]));
  }

  function _t4(uint256 a, uint256 b, uint256 c) internal pure returns (uint256) { return PoseidonT4Like.hash([a, b, c]); }
}

import {PoseidonT4 as PoseidonT4Like} from "poseidon-solidity/PoseidonT4.sol";
