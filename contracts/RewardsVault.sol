// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

interface IBurnCounter {
    function totalBurned() external view returns (uint256);
}

/// @title RewardsVault
/// @notice Holds the 30% of $STUD set aside for play and lets the game pay the league's monthly
///         prize out of it. A month's payout is at most the SMALLER of two numbers:
///           - the schedule's cap for that month (45 / 75 / 75 / 60 / 45 million a year, for five years);
///           - what was burned since the last payout.
///         So a month in which nothing was burned pays nothing, and no month pays more than its
///         cap. What a month does not pay stays in the vault; it is not carried to the next.
/// @dev A "month" here is 30 days and a year twelve of them. The server chooses who is paid
///      (the league's table lives off-chain); the vault only bounds how much. Unaudited.
contract RewardsVault {
    using SafeERC20 for IERC20;

    uint256 public constant PERIOD = 30 days;
    uint256 public constant PERIODS_PER_YEAR = 12;
    uint256 public constant YEARS = 5;

    IERC20 public immutable token;
    address public immutable server;
    uint64 public immutable start;

    /// @notice The first period that has not been paid yet.
    uint256 public nextPeriod;
    /// @notice `token.totalBurned()` at the last payout.
    uint256 public burnedAtLastPay;

    event MonthPaid(uint256 indexed period, uint256 burned, uint256 limit, uint256 paid);

    error NotServer();
    error MonthNotOver();
    error OverTheLimit(uint256 asked, uint256 limit);
    error BadLists();

    constructor(IERC20 token_, address server_, uint64 start_) {
        require(address(token_) != address(0) && server_ != address(0), "zero address");
        token = token_;
        server = server_;
        start = start_;
    }

    /// @notice The schedule's cap for one period: a twelfth of its year's allowance, nothing after year five.
    function capOf(uint256 period) public pure returns (uint256) {
        uint256 year = period / PERIODS_PER_YEAR;
        if (year >= YEARS) return 0;
        uint256[5] memory perYear = [uint256(45_000_000e18), 75_000_000e18, 75_000_000e18, 60_000_000e18, 45_000_000e18];
        return perYear[year] / PERIODS_PER_YEAR;
    }

    /// @notice The period the clock is in (0 is the first 30 days after `start`).
    function currentPeriod() public view returns (uint256) {
        require(block.timestamp >= start, "not started");
        return (block.timestamp - start) / PERIOD;
    }

    /// @notice What could be paid now: for which period, and how much at most.
    function payable_() public view returns (uint256 period, uint256 limit) {
        uint256 current = currentPeriod();
        if (current == 0 || current - 1 < nextPeriod) return (nextPeriod, 0);
        period = current - 1;
        uint256 burned = IBurnCounter(address(token)).totalBurned() - burnedAtLastPay;
        uint256 cap = capOf(period);
        limit = burned < cap ? burned : cap;
    }

    /// @notice Pay the prize of the period that has just ended. Once per period.
    function payMonth(address[] calldata to, uint256[] calldata amounts) external {
        if (msg.sender != server) revert NotServer();
        if (to.length != amounts.length) revert BadLists();
        uint256 current = currentPeriod();
        if (current == 0 || current - 1 < nextPeriod) revert MonthNotOver();
        uint256 period = current - 1;

        uint256 burnedNow = IBurnCounter(address(token)).totalBurned();
        uint256 burned = burnedNow - burnedAtLastPay;
        uint256 cap = capOf(period);
        uint256 limit = burned < cap ? burned : cap;

        uint256 total;
        for (uint256 i = 0; i < amounts.length; i++) total += amounts[i];
        if (total > limit) revert OverTheLimit(total, limit);

        // the books are closed before anything leaves
        burnedAtLastPay = burnedNow;
        nextPeriod = current;
        for (uint256 i = 0; i < to.length; i++) token.safeTransfer(to[i], amounts[i]);
        emit MonthPaid(period, burned, limit, total);
    }
}
