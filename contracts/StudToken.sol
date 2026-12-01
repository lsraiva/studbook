// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";

/// @title StudToken ($STUD)
/// @notice The league's currency. One billion, minted once at deployment to the seven parts of
///         the distribution, and never again: there is no mint function. Anybody may burn their
///         own tokens, and the contract counts everything that was ever burned, which is what
///         the rewards vault measures a month's emission against.
/// @dev Unaudited. Not to be deployed with real value before an audit.
contract StudToken is ERC20, ERC20Permit {
    uint256 public constant SUPPLY = 1_000_000_000e18;

    // The distribution (docs/MONETIZACAO-PROJETO.md, section 6). The parts add up to SUPPLY.
    uint256 public constant REWARDS = 300_000_000e18;   // 30%: play, released by RewardsVault
    uint256 public constant TREASURY = 200_000_000e18;  // 20%
    uint256 public constant TEAM = 150_000_000e18;      // 15%: a vesting wallet
    uint256 public constant RESERVE = 150_000_000e18;   // 15%: a time lock
    uint256 public constant SALE = 100_000_000e18;      // 10%
    uint256 public constant LIQUIDITY = 50_000_000e18;  //  5%
    uint256 public constant COMMUNITY = 50_000_000e18;  //  5%

    /// @notice Everything burned since deployment.
    uint256 public totalBurned;

    /// @param rewards the RewardsVault; @param team and @param reserve are expected to be
    ///        vesting or time-lock wallets, which this contract does not check.
    constructor(
        address rewards,
        address treasury,
        address team,
        address reserve,
        address sale,
        address liquidity,
        address community
    ) ERC20("Studbook", "STUD") ERC20Permit("Studbook") {
        _mint(rewards, REWARDS);
        _mint(treasury, TREASURY);
        _mint(team, TEAM);
        _mint(reserve, RESERVE);
        _mint(sale, SALE);
        _mint(liquidity, LIQUIDITY);
        _mint(community, COMMUNITY);
        assert(totalSupply() == SUPPLY);
    }

    /// @notice Burn the caller's own tokens.
    function burn(uint256 amount) external {
        _burn(msg.sender, amount);
    }

    /// @notice Burn somebody's tokens with their allowance.
    function burnFrom(address account, uint256 amount) external {
        _spendAllowance(account, msg.sender, amount);
        _burn(account, amount);
    }

    /// @dev Every path that destroys tokens ends here, so the count cannot be bypassed.
    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (to == address(0)) totalBurned += value;
    }
}
