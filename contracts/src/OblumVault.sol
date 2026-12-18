// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20, SafeERC20} from "@oz/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuardTransient} from "@oz/utils/ReentrancyGuardTransient.sol";
import {InternalLeanIMT, LeanIMTData} from "lean-imt/InternalLeanIMT.sol";
import {Constants} from "contracts/lib/Constants.sol";
import {ProofLib} from "contracts/lib/ProofLib.sol";
import {IPrivacyPool} from "interfaces/IPrivacyPool.sol";
import {IOblumVault, IWrappedEther} from "./IOblum.sol";
import {OblumPool} from "./OblumPool.sol";

/**
 * @title OblumVault
 * @notice The way in and the way out of every OBLUM pool, and the association set that private withdrawals are proved against.
 * @dev Not upgradeable. The vault never holds user funds between transactions: deposits go straight to the pool of the asset and
 *      exits come straight from it.
 *
 *      The association set is an on-chain, append-only tree of note labels. The publisher can add the labels of real deposits and
 *      nothing else: it cannot remove one, invent one, move funds or stop a ragequit. The output note of a swap is added in the
 *      same transaction, because the note it came from was already in the set. Since labels are only ever added, every root the
 *      tree has had stays acceptable, so a proof does not expire when somebody else's label is added.
 */
contract OblumVault is IOblumVault, ReentrancyGuardTransient {
  using SafeERC20 for IERC20;
  using InternalLeanIMT for LeanIMTData;

  struct AssetConfig {
    OblumPool pool;
    uint256 minDeposit;
    uint256 maxDeposit;
    uint256 poolCap;
  }

  struct AssetInit {
    address asset;
    OblumPool pool;
    uint256 minDeposit;
    uint256 maxDeposit;
    uint256 poolCap;
  }

  /// @notice What the owner of a note fixes inside the proof when leaving. Nobody who sends the transaction can change it.
  struct ExitData {
    address recipient;
    address relayer; // paid relayFee; zero means whoever sends the transaction
    uint256 relayFee; // in the pool's asset
    uint256 deadline;
    bool unwrap; // WETH only: pay the recipient in ETH
  }

  uint256 public constant EXIT_FEE_BPS = 50;
  uint256 public constant MAX_APPROVE = 64;

  address public immutable TIMELOCK;
  address public immutable FEE_ROUTER;
  address public immutable WETH;
  address public immutable DEPLOYER;

  /// @notice False until the one launch call. The deployer has no power after it.
  bool public launched;
  address public publisher;
  mapping(address account => bool) public isProcessor;
  mapping(address asset => AssetConfig) public assetConfig;
  address[] public assets;
  /// @notice Precommitments each sender has used. Kept per sender, so nobody can use up somebody else's.
  mapping(address sender => mapping(uint256 precommitment => bool)) public usedPrecommitments;
  mapping(uint256 root => bool) public knownRoot;

  LeanIMTData internal _labels;
  uint256 internal transient _pinned;

  event Launched(address[] assets, address[] processors);
  event NoteDeposited(
    address indexed payer, address indexed exitAddress, address indexed asset, uint256 amount, uint256 commitment, uint256 label
  );
  event LabelsApproved(address indexed asset, uint256[] labels, uint256 root);
  event Exited(address indexed asset, address indexed recipient, uint256 amount, uint256 fee, uint256 relayFee);
  event AssetOpened(address indexed asset, address pool);
  event LimitsChanged(address indexed asset, uint256 minDeposit, uint256 maxDeposit, uint256 poolCap);
  event PublisherChanged(address publisher);
  event ProcessorChanged(address indexed account, bool allowed);
  event DepositsClosed(address indexed asset);

  error NotTimelock();
  error NotDeployer();
  error NotPublisher();
  error NotProcessor();
  error AlreadyLaunched();
  error NotLaunched();
  error UnknownAsset();
  error UnknownLabel();
  error UnknownRoot();
  error NoRoot();
  error ZeroAddress();
  error PoolMismatch();
  error AssetExists();
  error BadLimits();
  error BelowMinimum();
  error AboveMaximum();
  error PoolCapReached();
  error PrecommitmentUsed();
  error Expired();
  error NothingToExit();
  error FeesTooHigh();
  error NotWeth();
  error EtherTransferFailed();
  error TooMany();

  modifier onlyTimelock() {
    if (msg.sender != TIMELOCK) revert NotTimelock();
    _;
  }

  constructor(address timelock, address feeRouter, address weth, address publisher_) {
    if (timelock == address(0) || feeRouter == address(0) || weth == address(0) || publisher_ == address(0)) revert ZeroAddress();
    TIMELOCK = timelock;
    FEE_ROUTER = feeRouter;
    WETH = weth;
    DEPLOYER = msg.sender;
    publisher = publisher_;
    isProcessor[address(this)] = true;
    emit PublisherChanged(publisher_);
  }

  /// @dev Only WETH sends ether here, while an exit is being unwrapped.
  receive() external payable {
    if (msg.sender != WETH) revert NotWeth();
  }

  // ------------------------------------------------------------------ launch and timelock

  /// @notice Opens the first pools and names the processors. Works once, for the deployer; afterwards only the timelock acts.
  function launch(AssetInit[] calldata list, address[] calldata processors) external {
    if (msg.sender != DEPLOYER) revert NotDeployer();
    if (launched) revert AlreadyLaunched();
    launched = true;
    address[] memory opened = new address[](list.length);
    for (uint256 i; i < list.length; ++i) {
      opened[i] = list[i].asset;
      _open(list[i]);
    }
    for (uint256 i; i < processors.length; ++i) {
      if (processors[i] == address(0)) revert ZeroAddress();
      isProcessor[processors[i]] = true;
      emit ProcessorChanged(processors[i], true);
    }
    emit Launched(opened, processors);
  }

  function openAsset(AssetInit calldata init) external onlyTimelock {
    _open(init);
  }

  function setLimits(address asset, uint256 minDeposit, uint256 maxDeposit, uint256 poolCap) external onlyTimelock {
    if (address(assetConfig[asset].pool) == address(0)) revert UnknownAsset();
    _setLimits(asset, minDeposit, maxDeposit, poolCap);
  }

  function setPublisher(address publisher_) external onlyTimelock {
    if (publisher_ == address(0)) revert ZeroAddress();
    publisher = publisher_;
    emit PublisherChanged(publisher_);
  }

  /// @notice A processor can only act on a note whose owner named it inside a proof. The vault itself can never be delisted.
  function setProcessor(address account, bool allowed) external onlyTimelock {
    if (account == address(0) || account == address(this)) revert ZeroAddress();
    isProcessor[account] = allowed;
    emit ProcessorChanged(account, allowed);
  }

  /// @notice Stops new deposits of one asset for good. Withdrawals and ragequits keep working.
  function closeDeposits(address asset) external onlyTimelock {
    OblumPool pool = assetConfig[asset].pool;
    if (address(pool) == address(0)) revert UnknownAsset();
    pool.windDown();
    emit DepositsClosed(asset);
  }

  function _open(AssetInit calldata init) internal {
    if (address(assetConfig[init.asset].pool) != address(0)) revert AssetExists();
    if (init.pool.ASSET() != init.asset || address(init.pool.ENTRYPOINT()) != address(this)) revert PoolMismatch();
    assetConfig[init.asset].pool = init.pool;
    assets.push(init.asset);
    emit AssetOpened(init.asset, address(init.pool));
    _setLimits(init.asset, init.minDeposit, init.maxDeposit, init.poolCap);
  }

  function _setLimits(address asset, uint256 minDeposit, uint256 maxDeposit, uint256 poolCap) internal {
    if (minDeposit == 0 || minDeposit > maxDeposit || maxDeposit > poolCap || maxDeposit >= type(uint128).max) revert BadLimits();
    AssetConfig storage c = assetConfig[asset];
    c.minDeposit = minDeposit;
    c.maxDeposit = maxDeposit;
    c.poolCap = poolCap;
    emit LimitsChanged(asset, minDeposit, maxDeposit, poolCap);
  }

  // ------------------------------------------------------------------ association set

  /// @notice Adds labels of real deposits to the association set. The contract computes the root itself.
  function approveLabels(address asset, uint256[] calldata labels) external {
    if (msg.sender != publisher) revert NotPublisher();
    if (labels.length == 0 || labels.length > MAX_APPROVE) revert TooMany();
    OblumPool pool = assetConfig[asset].pool;
    if (address(pool) == address(0)) revert UnknownAsset();
    for (uint256 i; i < labels.length; ++i) {
      if (pool.depositors(labels[i]) == address(0)) revert UnknownLabel();
    }
    uint256 root = _labels._insertMany(labels);
    knownRoot[root] = true;
    emit LabelsApproved(asset, labels, root);
  }

  /// @notice The root the pools compare a proof with: the one the current transaction pinned, else the newest.
  function latestRoot() external view returns (uint256 root) {
    root = _pinned != 0 ? _pinned : _labels._root();
    if (root == 0) revert NoRoot();
  }

  /// @notice A processor pins the root its proof was made against, for the current transaction. Only past roots are accepted.
  function pinRoot(uint256 root) external {
    if (!isProcessor[msg.sender]) revert NotProcessor();
    _pin(root);
  }

  function _pin(uint256 root) internal {
    if (root != 0 && !knownRoot[root]) revert UnknownRoot();
    _pinned = root;
  }

  function labelRoot() external view returns (uint256) {
    return _labels._root();
  }

  function labelCount() external view returns (uint256) {
    return _labels.size;
  }

  function labelApproved(uint256 label) external view returns (bool) {
    return _labels._has(label);
  }

  // ------------------------------------------------------------------ deposits

  /**
   * @notice Turns tokens into a note.
   * @dev Each sender has its own list of used precommitments; a one-time address is its own sender. A list shared by everyone
   *      would let a stranger copy the precommitment of a pending transaction, use it first and make that transaction fail.
   *
   *      So somebody can deposit their own money under a copied precommitment. Every label is new, so the two notes have
   *      different commitments, but they share a nullifier and only one of them can ever be spent. The copier cannot spend or
   *      ragequit either note, because both need the secret; the copier's money is stuck or a gift to the owner of the secret.
   *      The owner's note stays fully withdrawable. Two duties follow for a wallet: never use a secret twice, and never add up
   *      notes that share a precommitment (spend the one that matches the owner's own record).
   * @param precommitment Poseidon(nullifier, secret), made in the depositor's browser
   * @param exitAddress   the only address that can ragequit this note; losing its key removes that way out
   */
  function deposit(address asset, uint256 amount, uint256 precommitment, address exitAddress)
    external
    nonReentrant
    returns (uint256 commitment, uint256 label)
  {
    AssetConfig storage c = assetConfig[asset];
    if (amount < c.minDeposit) revert BelowMinimum();
    if (amount > c.maxDeposit) revert AboveMaximum();
    if (usedPrecommitments[msg.sender][precommitment]) revert PrecommitmentUsed();
    usedPrecommitments[msg.sender][precommitment] = true;
    (commitment, label) = _deposit(c, asset, amount, precommitment, exitAddress);
  }

  /// @notice Deposits the result of a swap. The label joins the association set at once: the note that paid for it was in it, and
  ///         the executor refuses a fill worth more than 3% above that note, so no unchecked money comes in this way. A processor
  ///         added later must keep the same rule.
  /// @dev No precommitment check: the order is bound to the proof, and a check here would let anyone who copies the precommitment
  ///      out of a pending order make that order fail.
  function depositOutput(address asset, uint256 amount, uint256 precommitment, address exitAddress)
    external
    nonReentrant
    returns (uint256 commitment, uint256 label)
  {
    if (!isProcessor[msg.sender]) revert NotProcessor();
    (commitment, label) = _deposit(assetConfig[asset], asset, amount, precommitment, exitAddress);
    assetConfig[asset].pool.markSwapOutput(label);
    uint256 root = _labels._insert(label);
    knownRoot[root] = true;
    uint256[] memory one = new uint256[](1);
    one[0] = label;
    emit LabelsApproved(asset, one, root);
  }

  function _deposit(AssetConfig storage c, address asset, uint256 amount, uint256 precommitment, address exitAddress)
    internal
    returns (uint256 commitment, uint256 label)
  {
    if (!launched) revert NotLaunched();
    OblumPool pool = c.pool;
    if (address(pool) == address(0)) revert UnknownAsset();
    if (exitAddress == address(0)) revert ZeroAddress();

    IERC20 token = IERC20(asset);
    if (token.balanceOf(address(pool)) + amount > c.poolCap) revert PoolCapReached();
    token.safeTransferFrom(msg.sender, address(this), amount);
    token.forceApprove(address(pool), amount);
    commitment = pool.deposit(exitAddress, amount, precommitment);
    label = uint256(keccak256(abi.encodePacked(pool.SCOPE(), pool.nonce()))) % Constants.SNARK_SCALAR_FIELD;
    emit NoteDeposited(msg.sender, exitAddress, asset, amount, commitment, label);
  }

  // ------------------------------------------------------------------ exits

  /// @notice Pays part or all of a note to any address. Anyone may send it; only what the proof fixes can happen.
  function exit(address asset, IPrivacyPool.Withdrawal calldata withdrawal, ProofLib.WithdrawProof calldata proof)
    external
    nonReentrant
    returns (uint256 paid)
  {
    ExitData memory d = abi.decode(withdrawal.data, (ExitData));
    if (block.timestamp > d.deadline) revert Expired();
    if (d.recipient == address(0)) revert ZeroAddress();
    if (d.unwrap && asset != WETH) revert NotWeth();
    OblumPool pool = assetConfig[asset].pool;
    if (address(pool) == address(0)) revert UnknownAsset();

    _pin(proof.pubSignals[5]);
    pool.withdraw(withdrawal, proof);
    _pin(0);

    uint256 amount = proof.pubSignals[2];
    if (amount == 0) revert NothingToExit();
    uint256 fee = (amount * EXIT_FEE_BPS + 9_999) / 10_000;
    if (fee + d.relayFee >= amount) revert FeesTooHigh();
    paid = amount - fee - d.relayFee;

    IERC20 token = IERC20(asset);
    token.safeTransfer(FEE_ROUTER, fee);
    if (d.relayFee != 0) token.safeTransfer(d.relayer == address(0) ? msg.sender : d.relayer, d.relayFee);
    if (d.unwrap) {
      IWrappedEther(WETH).withdraw(paid);
      (bool ok,) = d.recipient.call{value: paid}("");
      if (!ok) revert EtherTransferFailed();
    } else {
      token.safeTransfer(d.recipient, paid);
    }
    emit Exited(asset, d.recipient, paid, fee, d.relayFee);
  }

  // ------------------------------------------------------------------ views

  function poolOf(address asset) external view returns (address) {
    return address(assetConfig[asset].pool);
  }

  function maxDepositOf(address asset) external view returns (uint256) {
    return assetConfig[asset].maxDeposit;
  }

  function assetCount() external view returns (uint256) {
    return assets.length;
  }
}
