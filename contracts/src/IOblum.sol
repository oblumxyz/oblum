// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice What the pools, the executor and the one-time addresses call on the vault.
interface IOblumVault {
  function FEE_ROUTER() external view returns (address);
  function isProcessor(address account) external view returns (bool);
  function latestRoot() external view returns (uint256);
  function pinRoot(uint256 root) external;
  function poolOf(address asset) external view returns (address);
  function maxDepositOf(address asset) external view returns (uint256);
  function deposit(address asset, uint256 amount, uint256 precommitment, address exitAddress)
    external
    returns (uint256 commitment, uint256 label);
  function depositOutput(address asset, uint256 amount, uint256 precommitment, address exitAddress)
    external
    returns (uint256 commitment, uint256 label);
}

interface IAggregatorV3 {
  function decimals() external view returns (uint8);
  function latestRoundData() external view returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80);
}

/// @notice Official stock tokens expose whether their issuer has paused the price.
interface IStockToken {
  function oraclePaused() external view returns (bool);
}

interface IERC20Decimals {
  function decimals() external view returns (uint8);
}

interface IWrappedEther {
  function withdraw(uint256 amount) external;
}

/// @notice The parts of a Uniswap v3 pool the route and the crossing price check read.
interface IUniswapV3Pool {
  function fee() external view returns (uint24);
  function token0() external view returns (address);
  function token1() external view returns (address);
  function observe(uint32[] calldata secondsAgos) external view returns (int56[] memory tickCumulatives, uint160[] memory);
}

/// @notice Uniswap SwapRouter02, the one entry OBLUM uses.
interface ISwapRouter02 {
  struct ExactInputParams {
    bytes path;
    address recipient;
    uint256 amountIn;
    uint256 amountOutMinimum;
  }

  function exactInput(ExactInputParams calldata params) external payable returns (uint256 amountOut);
}
