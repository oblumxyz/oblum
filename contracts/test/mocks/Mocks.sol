// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ISwapRouter02} from "../../src/IOblum.sol";

contract MockToken {
  string public name;
  string public symbol;
  uint8 public decimals;
  uint256 public totalSupply;
  bool public oraclePaused;
  uint256 public skim; // taken from every transfer, in wei
  address public blocked;
  mapping(address => uint256) public balanceOf;
  mapping(address => mapping(address => uint256)) public allowance;
  address public hookTarget;
  bytes public hookData;

  constructor(string memory s, uint8 d) { name = s; symbol = s; decimals = d; }
  function mint(address to, uint256 v) external { balanceOf[to] += v; totalSupply += v; }
  function adminBurn(address from, uint256 v) external { balanceOf[from] -= v; totalSupply -= v; }
  function setPaused(bool p) external { oraclePaused = p; }
  function setSkim(uint256 s) external { skim = s; }
  function setBlocked(address b) external { blocked = b; }
  function setHook(address t, bytes calldata d) external { hookTarget = t; hookData = d; }
  function approve(address s, uint256 v) external returns (bool) { allowance[msg.sender][s] = v; return true; }
  function transfer(address to, uint256 v) external returns (bool) { _move(msg.sender, to, v); return true; }
  function transferFrom(address f, address to, uint256 v) external returns (bool) {
    if (allowance[f][msg.sender] != type(uint256).max) allowance[f][msg.sender] -= v;
    _move(f, to, v);
    return true;
  }
  function _move(address f, address to, uint256 v) internal {
    require(f != blocked && to != blocked, "blocked");
    balanceOf[f] -= v;
    balanceOf[to] += v - skim;
    if (hookTarget != address(0)) {
      (bool ok, bytes memory r) = hookTarget.call(hookData);
      if (!ok) { assembly { revert(add(r, 32), mload(r)) } }
    }
  }
}

contract MockWeth is MockToken {
  constructor() MockToken("WETH", 18) {}
  function deposit() external payable { balanceOf[msg.sender] += msg.value; totalSupply += msg.value; }
  function withdraw(uint256 v) external {
    balanceOf[msg.sender] -= v;
    totalSupply -= v;
    (bool ok,) = msg.sender.call{value: v}("");
    require(ok);
  }
  receive() external payable {}
}

contract MockFeed {
  uint8 public decimals = 8;
  int256 public answer;
  uint256 public updatedAt;
  constructor(int256 a) { set(a, block.timestamp); }
  function set(int256 a, uint256 t) public { answer = a; updatedAt = t; }
  function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) { return (1, answer, updatedAt, updatedAt, 1); }
}

/// Pays out at a rate set by the test (1e18 = the exact rate given), keeping the input.
contract MockRouter {
  mapping(address => mapping(address => uint256)) public rate; // tokenOut units per 1e18 tokenIn units
  uint256 public keep; // input left with the caller, to test the sweep
  function setRate(address i, address o, uint256 r) external { rate[i][o] = r; }
  function setKeep(uint256 k) external { keep = k; }
  function exactInput(ISwapRouter02.ExactInputParams calldata p) external payable returns (uint256 out) {
    address i = address(bytes20(p.path[:20]));
    address o = address(bytes20(p.path[p.path.length - 20:]));
    MockToken(i).transferFrom(msg.sender, address(this), p.amountIn - keep);
    out = (p.amountIn * rate[i][o]) / 1e18;
    MockToken(o).mint(p.recipient, out);
  }
}

/// A Uniswap v3 pool whose average tick is set by the test.
contract MockV3Pool {
  address public token0;
  address public token1;
  int56 public tick;
  uint24 public fee = 500;
  constructor(address a, address b) { token0 = a; token1 = b; }
  function setTick(int56 t) external { tick = t; }
  function observe(uint32[] calldata ago) external view returns (int56[] memory c, uint160[] memory s) {
    c = new int56[](ago.length); s = new uint160[](ago.length);
    for (uint256 i; i < ago.length; ++i) c[i] = tick * int56(uint56(block.timestamp - ago[i]));
  }
}
