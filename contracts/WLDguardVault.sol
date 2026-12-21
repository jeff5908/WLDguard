// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IERC20 {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
}

interface IAllowanceTransfer {
    function transferFrom(address from, address to, uint160 amount, address token) external;
}

contract WLDguardVault {
    // Immutable World Chain Mainnet (Chain ID 480) Infrastructure (EIP-55 Checksummed)
    address public constant WLD = 0x2cFc85d8E48F8EAB294be644d9E25C3030863003;
    address public constant USDC = 0x79A02482A880bCE3F13e09Da970dC34db4CD24d1;
    address public constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    address public constant ZEROX_ALLOWANCE_HOLDER = 0x0000000000001fF3684f28c67538d4D072C22734;

    address public owner;
    address public relayer;
    address public treasury;

    mapping(address => uint256) public wldBalance;
    mapping(address => uint256) public usdcBalance;

    uint256 private locked = 1;

    event DepositedWld(address indexed user, uint256 amount);
    event WithdrawnAll(address indexed user, uint256 wldAmount, uint256 usdcAmount);
    event WaveExecuted(
        address indexed user,
        bool isSellWld,
        uint256 sellAmount,
        uint256 buyAmountReceived
    );

    modifier nonReentrant() {
        require(locked == 1, "Reentrancy");
        locked = 2;
        _;
        locked = 1;
    }

    modifier onlyOwner() {
        require(msg.sender == owner, "Not owner");
        _;
    }

    modifier onlyRelayer() {
        require(msg.sender == relayer, "Not relayer");
        _;
    }

    constructor(address _relayer, address _treasury) {
        require(_relayer != address(0) && _treasury != address(0), "Zero address");
        owner = msg.sender;
        relayer = _relayer;
        treasury = _treasury;
    }

    /// @notice World MiniKit v2 Recommended Deposit via Permit2 AllowanceTransfer
    function depositWldPermit2(uint256 amount) external nonReentrant {
        require(amount > 0 && amount <= type(uint160).max, "Invalid amount");
        IAllowanceTransfer(PERMIT2).transferFrom(
            msg.sender,
            address(this),
            uint160(amount),
            WLD
        );
        wldBalance[msg.sender] += amount;
        emit DepositedWld(msg.sender, amount);
    }

    /// @notice Standard ERC-20 Deposit Fallback
    function depositWld(uint256 amount) external nonReentrant {
        require(amount > 0, "Invalid amount");
        require(IERC20(WLD).transferFrom(msg.sender, address(this), amount), "WLD transfer failed");
        wldBalance[msg.sender] += amount;
        emit DepositedWld(msg.sender, amount);
    }

    /// @notice 24/7 Non-Custodial Instant Withdrawal of 100% of User Funds
    function withdrawAll() external nonReentrant {
        uint256 wldAmt = wldBalance[msg.sender];
        uint256 usdcAmt = usdcBalance[msg.sender];
        require(wldAmt > 0 || usdcAmt > 0, "Nothing to withdraw");

        wldBalance[msg.sender] = 0;
        usdcBalance[msg.sender] = 0;

        if (wldAmt > 0) {
            require(IERC20(WLD).transfer(msg.sender, wldAmt), "WLD withdraw failed");
        }
        if (usdcAmt > 0) {
            require(IERC20(USDC).transfer(msg.sender, usdcAmt), "USDC withdraw failed");
        }

        emit WithdrawnAll(msg.sender, wldAmt, usdcAmt);
    }

    /// @notice Automated Wave Execution by Relayer via 0x AllowanceHolder
    function executeWave(
        address user,
        bool isSellWld,
        uint256 sellAmount,
        uint256 minBuyAmount,
        bytes calldata zeroXCallData
    ) external onlyRelayer nonReentrant {
        require(sellAmount > 0, "Zero sell amount");

        address sellToken = isSellWld ? WLD : USDC;
        address buyToken = isSellWld ? USDC : WLD;

        if (isSellWld) {
            require(wldBalance[user] >= sellAmount, "Insufficient vault WLD");
            wldBalance[user] -= sellAmount;
        } else {
            require(usdcBalance[user] >= sellAmount, "Insufficient vault USDC");
            usdcBalance[user] -= sellAmount;
        }

        uint256 buyBalBefore = IERC20(buyToken).balanceOf(address(this));

        require(IERC20(sellToken).approve(ZEROX_ALLOWANCE_HOLDER, sellAmount), "0x approve failed");
        (bool success, ) = ZEROX_ALLOWANCE_HOLDER.call(zeroXCallData);
        require(success, "0x swap reverted");
        IERC20(sellToken).approve(ZEROX_ALLOWANCE_HOLDER, 0);

        uint256 buyBalAfter = IERC20(buyToken).balanceOf(address(this));
        uint256 received = buyBalAfter - buyBalBefore;
        require(received >= minBuyAmount, "Slippage exceeded");

        if (isSellWld) {
            usdcBalance[user] += received;
        } else {
            wldBalance[user] += received;
        }

        emit WaveExecuted(user, isSellWld, sellAmount, received);
    }

    function setRelayer(address _relayer) external onlyOwner {
        require(_relayer != address(0), "Zero address");
        relayer = _relayer;
    }

    function setTreasury(address _treasury) external onlyOwner {
        require(_treasury != address(0), "Zero address");
        treasury = _treasury;
    }
}
