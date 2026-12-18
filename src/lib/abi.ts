import { parseAbi } from "viem";

/* Human-readable ABIs of everything the site and the keeper scripts call. Checked against the forge build by abi.test.ts. */
const WITHDRAWAL = "struct Withdrawal { address processooor; bytes data; }";
const PROOF = "struct WithdrawProof { uint256[2] pA; uint256[2][2] pB; uint256[2] pC; uint256[8] pubSignals; }";
const RAGEQUIT = "struct RagequitProof { uint256[2] pA; uint256[2][2] pB; uint256[2] pC; uint256[4] pubSignals; }";
const ORDER = "struct Order { address tokenIn; Withdrawal withdrawal; WithdrawProof proof; }";

export const VAULT_ABI = parseAbi([
  WITHDRAWAL,
  PROOF,
  "struct AssetInit { address asset; address pool; uint256 minDeposit; uint256 maxDeposit; uint256 poolCap; }",
  "function TIMELOCK() view returns (address)",
  "function FEE_ROUTER() view returns (address)",
  "function WETH() view returns (address)",
  "function DEPLOYER() view returns (address)",
  "function launched() view returns (bool)",
  "function publisher() view returns (address)",
  "function isProcessor(address) view returns (bool)",
  "function assetConfig(address) view returns (address pool, uint256 minDeposit, uint256 maxDeposit, uint256 poolCap)",
  "function assetCount() view returns (uint256)",
  "function labelRoot() view returns (uint256)",
  "function labelCount() view returns (uint256)",
  "function labelApproved(uint256) view returns (bool)",
  "function knownRoot(uint256) view returns (bool)",
  "function launch(AssetInit[] list, address[] processors)",
  "function deposit(address asset, uint256 amount, uint256 precommitment, address exitAddress) returns (uint256 commitment, uint256 label)",
  "function exit(address asset, Withdrawal withdrawal, WithdrawProof proof) returns (uint256 paid)",
  "function approveLabels(address asset, uint256[] labels)",
  "function openAsset(AssetInit init)",
  "function setLimits(address asset, uint256 minDeposit, uint256 maxDeposit, uint256 poolCap)",
  "function setPublisher(address publisher)",
  "function setProcessor(address account, bool allowed)",
  "function closeDeposits(address asset)",
  "event NoteDeposited(address indexed payer, address indexed exitAddress, address indexed asset, uint256 amount, uint256 commitment, uint256 label)",
  "event LabelsApproved(address indexed asset, uint256[] labels, uint256 root)",
  "event Exited(address indexed asset, address indexed recipient, uint256 amount, uint256 fee, uint256 relayFee)",
  "error NotTimelock()", "error NotDeployer()", "error NotPublisher()", "error NotProcessor()", "error AlreadyLaunched()", "error NotLaunched()",
  "error UnknownAsset()", "error UnknownLabel()", "error UnknownRoot()", "error NoRoot()", "error ZeroAddress()", "error PoolMismatch()", "error AssetExists()",
  "error BadLimits()", "error BelowMinimum()", "error AboveMaximum()", "error PoolCapReached()", "error PrecommitmentUsed()", "error Expired()",
  "error NothingToExit()", "error FeesTooHigh()", "error NotWeth()", "error EtherTransferFailed()", "error TooMany()",
]);

export const POOL_ABI = parseAbi([
  RAGEQUIT,
  "function SCOPE() view returns (uint256)",
  "function ASSET() view returns (address)",
  "function ENTRYPOINT() view returns (address)",
  "function FEE_ROUTER() view returns (address)",
  "function WITHDRAWAL_VERIFIER() view returns (address)",
  "function RAGEQUIT_VERIFIER() view returns (address)",
  "function dead() view returns (bool)",
  "function nonce() view returns (uint256)",
  "function currentRoot() view returns (uint256)",
  "function currentTreeSize() view returns (uint256)",
  "function depositors(uint256) view returns (address)",
  "function isSwapOutput(uint256) view returns (bool)",
  "function nullifierHashes(uint256) view returns (bool)",
  "function ragequit(RagequitProof proof)",
  "event Deposited(address indexed _depositor, uint256 _commitment, uint256 _label, uint256 _value, uint256 _precommitmentHash)",
  "event Withdrawn(address indexed _processooor, uint256 _value, uint256 _spentNullifier, uint256 _newCommitment)",
  "event Ragequit(address indexed _ragequitter, uint256 _commitment, uint256 _label, uint256 _value)",
  "event LeafInserted(uint256 _index, uint256 _leaf, uint256 _root)",
  "event RagequitFee(uint256 indexed label, uint256 fee)",
  "error InvalidProof()", "error InvalidCommitment()", "error InvalidProcessooor()", "error InvalidTreeDepth()", "error ContextMismatch()", "error UnknownStateRoot()",
  "error IncorrectASPRoot()", "error OnlyOriginalDepositor()", "error NullifierAlreadySpent()", "error PoolIsDead()", "error NotAProcessor()", "error AmountMismatch()",
]);

export const EXECUTOR_ABI = parseAbi([
  WITHDRAWAL,
  PROOF,
  ORDER,
  "struct FeedInit { address token; address feed; uint32 maxAge; bool stock; uint32 crossMaxAge; address twapPool; }",
  "function VAULT() view returns (address)",
  "function FEE_ROUTER() view returns (address)",
  "function TIMELOCK() view returns (address)",
  "function ROUTER() view returns (address)",
  "function feeds(address) view returns (address feed, uint32 maxAge, uint8 feedDecimals, uint8 tokenDecimals, bool stock, uint32 crossMaxAge, address twapPool)",
  "function quote(address tokenIn, address tokenOut, uint256 amount) view returns (uint256)",
  "function checkCrossPrice(address token) view",
  "function setFeed(FeedInit init)",
  "function swap(Order order) returns (uint256 out)",
  "function cross(Order a, Order b) returns (uint256 outA, uint256 outB)",
  "event Swapped(address indexed tokenIn, address indexed tokenOut, uint256 amountIn, uint256 amountOut, uint256 nullifierHash, uint256 commitmentOut)",
  "event Crossed(address indexed tokenA, address indexed tokenB, uint256 amountA, uint256 amountB)",
  "error SameToken()", "error NotOpposite()", "error BadPath()", "error TooLittleOut(uint256 got, uint256 wanted)", "error TooMuchOut(uint256 got, uint256 most)", "error NoFeed(address token)",
  "error StalePrice(address token, uint256 updatedAt)", "error PricePaused(address token)", "error BadPrice(address token)", "error CrossNotAllowed()",
  "error CrossingClosed(address token)", "error PoolDisagrees(address token, uint256 feedPrice, uint256 poolPrice)",
]);

export const FACTORY_ABI = parseAbi([
  "function VAULT() view returns (address)",
  "function addressOf(address asset, uint256 precommitment, address exitAddress) view returns (address)",
  "function collect(address asset, uint256 precommitment, address exitAddress) returns (address oneTime, uint256 amount)",
  "function open(address asset, uint256 precommitment, address exitAddress) returns (address oneTime)",
  "event Opened(address indexed oneTime, address indexed asset, uint256 precommitment, address exitAddress)",
]);
export const ONE_TIME_ABI = parseAbi(["function rescue(address token, address to)", "error NotExitAddress()"]);

export const FEE_ABI = parseAbi([
  "function TIMELOCK() view returns (address)",
  "function INSURANCE() view returns (address)",
  "function TREASURY() view returns (address)",
  "function token() view returns (address)",
  "function totalBurned() view returns (uint256)",
  "function burnLot(address) view returns (uint256)",
  "function price(address) view returns (uint256)",
  "function split(address asset) returns (uint256)",
  "function buy(address asset, uint256 maxPay, uint256 minLot, uint256 deadline, address recipient) returns (uint256)",
  "function setToken(address token, uint256 firstPrice, uint256 floorPrice)",
  "function setFloor(uint256 floorPrice)",
  "event Funded(address indexed asset, uint256 toBurn, uint256 toInsurance, uint256 toTreasury)",
  "event Burned(address indexed asset, address indexed buyer, uint256 lot, uint256 burned)",
  "error TokenAlreadySet()", "error TokenNotSet()", "error BadPrices()", "error NothingToSell()", "error PriceMoved(uint256 price)", "error IsTheToken()",
]);

export const TIMELOCK_ABI = parseAbi([
  "function getMinDelay() view returns (uint256)",
  "function hasRole(bytes32 role, address account) view returns (bool)",
  "function getTimestamp(bytes32 id) view returns (uint256)",
  "function schedule(address target, uint256 value, bytes data, bytes32 predecessor, bytes32 salt, uint256 delay)",
  "function execute(address target, uint256 value, bytes payload, bytes32 predecessor, bytes32 salt) payable",
  "event CallScheduled(bytes32 indexed id, uint256 indexed index, address target, uint256 value, bytes data, bytes32 predecessor, uint256 delay)",
  "event CallExecuted(bytes32 indexed id, uint256 indexed index, address target, uint256 value, bytes data)",
  "event Cancelled(bytes32 indexed id)",
]);

export const ERC20_ABI = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "error ERC20InsufficientBalance(address sender, uint256 balance, uint256 needed)",
  "error ERC20InsufficientAllowance(address spender, uint256 allowance, uint256 needed)",
]);

export const WITHDRAW_VERIFIER_ABI = parseAbi(["function verifyProof(uint256[2] pA, uint256[2][2] pB, uint256[2] pC, uint256[8] pubSignals) view returns (bool)"]);
export const COMMITMENT_VERIFIER_ABI = parseAbi(["function verifyProof(uint256[2] pA, uint256[2][2] pB, uint256[2] pC, uint256[4] pubSignals) view returns (bool)"]);
export const V3_POOL_ABI = parseAbi(["function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16, uint16, uint16, uint8, bool)", "function token0() view returns (address)"]);
export const FEED_ABI = parseAbi(["function latestRoundData() view returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80)"]);
