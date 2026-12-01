// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {VestingWallet} from "@openzeppelin/contracts/finance/VestingWallet.sol";
import {StudToken} from "./StudToken.sol";
import {RewardsVault} from "./RewardsVault.sol";
import {HarasNFT} from "./HarasNFT.sol";
import {HorseNFT} from "./HorseNFT.sol";

/// @notice The token, the rewards vault and the haras as they would be deployed together.
contract Stage3Test is Test {
    address constant SERVER = address(0x5E44E4);
    address constant TREASURY = address(0x74EA);
    address constant SALE = address(0x5A1E);
    address constant LIQUIDITY = address(0x1101);
    address constant COMMUNITY = address(0xC0);
    address constant TEAM_LEAD = address(0x7EA);
    address constant ANA = address(0xA11A);
    address constant BIA = address(0xB1A);

    uint64 start;
    StudToken token;
    RewardsVault vault;
    VestingWallet team;
    VestingWallet reserve;

    function setUp() public {
        vm.warp(1_800_000_000);
        start = uint64(block.timestamp);
        // the vault's address is needed by the token, and the token's by the vault: the vault is
        // deployed first at an address computed ahead
        address tokenAt = vm.computeCreateAddress(address(this), vm.getNonce(address(this)) + 3);
        vault = new RewardsVault(IERC20(tokenAt), SERVER, start);
        team = new VestingWallet(TEAM_LEAD, start + 365 days, 36 * 30 days);   // 12 months locked, 36 of release
        reserve = new VestingWallet(TREASURY, start + 730 days, 0);            // locked 24 months
        token = new StudToken(address(vault), TREASURY, address(team), address(reserve), SALE, LIQUIDITY, COMMUNITY);
        assertEq(address(token), tokenAt);
    }

    /* ---------------------------------------------------------------- the token */

    function testSupplyIsMintedOnceToTheSevenParts() public view {
        assertEq(token.totalSupply(), 1_000_000_000e18);
        assertEq(token.balanceOf(address(vault)), 300_000_000e18);
        assertEq(token.balanceOf(TREASURY), 200_000_000e18);
        assertEq(token.balanceOf(address(team)), 150_000_000e18);
        assertEq(token.balanceOf(address(reserve)), 150_000_000e18);
        assertEq(token.balanceOf(SALE), 100_000_000e18);
        assertEq(token.balanceOf(LIQUIDITY), 50_000_000e18);
        assertEq(token.balanceOf(COMMUNITY), 50_000_000e18);
        assertEq(token.REWARDS() + token.TREASURY() + token.TEAM() + token.RESERVE() + token.SALE() + token.LIQUIDITY() + token.COMMUNITY(), token.SUPPLY());
        assertEq(token.decimals(), 18);
        assertEq(token.symbol(), "STUD");
    }

    function testBurningIsCountedAndLowersTheSupply() public {
        vm.prank(SALE);
        token.transfer(ANA, 1_000e18);
        vm.prank(ANA);
        token.burn(400e18);
        assertEq(token.totalBurned(), 400e18);
        assertEq(token.totalSupply(), 1_000_000_000e18 - 400e18);
        assertEq(token.balanceOf(ANA), 600e18);
        // with an allowance, somebody else may burn them
        vm.prank(ANA);
        token.approve(BIA, 100e18);
        vm.prank(BIA);
        token.burnFrom(ANA, 100e18);
        assertEq(token.totalBurned(), 500e18);
        // and not without one
        vm.prank(BIA);
        vm.expectRevert();
        token.burnFrom(ANA, 1);
    }

    function testNobodyBurnsWhatTheyDoNotHold() public {
        vm.prank(ANA);
        vm.expectRevert();
        token.burn(1);
    }

    function testTheTeamIsLockedAYearThenReleasedOverThree() public {
        team.release(address(token));
        assertEq(token.balanceOf(TEAM_LEAD), 0);
        vm.warp(start + 365 days);
        team.release(address(token));
        assertEq(token.balanceOf(TEAM_LEAD), 0);
        vm.warp(start + 365 days + 18 * 30 days); // half way through the release
        team.release(address(token));
        assertEq(token.balanceOf(TEAM_LEAD), 75_000_000e18);
        vm.warp(start + 365 days + 36 * 30 days);
        team.release(address(token));
        assertEq(token.balanceOf(TEAM_LEAD), 150_000_000e18);
    }

    function testTheReserveIsLockedTwoYears() public {
        vm.warp(start + 730 days - 1);
        reserve.release(address(token));
        assertEq(token.balanceOf(address(reserve)), 150_000_000e18);
        vm.warp(start + 730 days);
        reserve.release(address(token));
        assertEq(token.balanceOf(address(reserve)), 0);
        assertEq(token.balanceOf(TREASURY), 350_000_000e18);
    }

    /* ---------------------------------------------------------------- the vault */

    function burnAs(address who, uint256 amount) internal {
        vm.prank(SALE);
        token.transfer(who, amount);
        vm.prank(who);
        token.burn(amount);
    }

    function pay(address to, uint256 amount) internal {
        address[] memory who = new address[](1);
        uint256[] memory much = new uint256[](1);
        who[0] = to;
        much[0] = amount;
        vm.prank(SERVER);
        vault.payMonth(who, much);
    }

    function testTheScheduleAddsUpToTheVault() public view {
        uint256 total;
        for (uint256 period = 0; period < 70; period++) total += vault.capOf(period);
        assertEq(total, 300_000_000e18);
        assertEq(vault.capOf(0), 3_750_000e18);
        assertEq(vault.capOf(12), 6_250_000e18);
        assertEq(vault.capOf(59), 3_750_000e18);
        assertEq(vault.capOf(60), 0);
    }

    function testAMonthPaysAtMostWhatWasBurnedInIt() public {
        burnAs(ANA, 1_000e18);
        // the first month is not over yet
        vm.prank(SERVER);
        vm.expectRevert(RewardsVault.MonthNotOver.selector);
        vault.payMonth(new address[](0), new uint256[](0));
        vm.warp(start + 30 days);
        (uint256 period, uint256 limit) = vault.payable_();
        assertEq(period, 0);
        assertEq(limit, 1_000e18);
        // a wei over what was burned is refused
        address[] memory who = new address[](1);
        uint256[] memory much = new uint256[](1);
        who[0] = BIA;
        much[0] = 1_000e18 + 1;
        vm.prank(SERVER);
        vm.expectRevert(abi.encodeWithSelector(RewardsVault.OverTheLimit.selector, 1_000e18 + 1, 1_000e18));
        vault.payMonth(who, much);
        pay(BIA, 1_000e18);
        assertEq(token.balanceOf(BIA), 1_000e18);
        // once per month
        vm.prank(SERVER);
        vm.expectRevert(RewardsVault.MonthNotOver.selector);
        vault.payMonth(new address[](0), new uint256[](0));
    }

    function testAMonthWithNoBurnPaysNothing() public {
        vm.warp(start + 30 days);
        (, uint256 limit) = vault.payable_();
        assertEq(limit, 0);
        address[] memory who = new address[](1);
        uint256[] memory much = new uint256[](1);
        who[0] = BIA;
        much[0] = 1;
        vm.prank(SERVER);
        vm.expectRevert(abi.encodeWithSelector(RewardsVault.OverTheLimit.selector, 1, 0));
        vault.payMonth(who, much);
    }

    function testAMonthNeverPaysMoreThanItsCap() public {
        burnAs(ANA, 10_000_000e18); // far more than a month's cap
        vm.warp(start + 30 days);
        (, uint256 limit) = vault.payable_();
        assertEq(limit, 3_750_000e18);
        pay(BIA, 3_750_000e18);
        // what the month did not pay is not carried over: next month starts from what is burned in it
        vm.warp(start + 60 days);
        (, limit) = vault.payable_();
        assertEq(limit, 0);
        burnAs(ANA, 500e18);
        (, limit) = vault.payable_();
        assertEq(limit, 500e18);
    }

    function testOnlyTheServerPays() public {
        burnAs(ANA, 100e18);
        vm.warp(start + 30 days);
        vm.prank(ANA);
        vm.expectRevert(RewardsVault.NotServer.selector);
        vault.payMonth(new address[](0), new uint256[](0));
    }

    function testAfterFiveYearsTheVaultPaysNoMore() public {
        burnAs(ANA, 1_000e18);
        vm.warp(start + 61 * 30 days);
        (uint256 period, uint256 limit) = vault.payable_();
        assertEq(period, 60);
        assertEq(limit, 0);
    }

    function testFuzzAPayoutNeverExceedsBurnOrCap(uint96 burned, uint96 asked) public {
        uint256 burn = bound(uint256(burned), 0, 90_000_000e18);
        if (burn > 0) burnAs(ANA, burn);
        vm.warp(start + 30 days);
        uint256 cap = vault.capOf(0);
        uint256 limit = burn < cap ? burn : cap;
        address[] memory who = new address[](1);
        uint256[] memory much = new uint256[](1);
        who[0] = BIA;
        much[0] = uint256(asked);
        vm.prank(SERVER);
        if (uint256(asked) > limit) {
            vm.expectRevert();
            vault.payMonth(who, much);
            assertEq(token.balanceOf(BIA), 0);
        } else {
            vault.payMonth(who, much);
            assertEq(token.balanceOf(BIA), uint256(asked));
            assertLe(token.balanceOf(BIA), token.totalBurned());
        }
    }

    /* ---------------------------------------------------------------- the haras */

    function testAHarasHasATierAndItsStalls() public {
        HarasNFT haras = new HarasNFT(SERVER);
        vm.startPrank(SERVER);
        uint256 small = haras.mint(ANA, HarasNFT.Tier.Small);
        uint256 medium = haras.mint(ANA, HarasNFT.Tier.Medium);
        uint256 large = haras.mint(ANA, HarasNFT.Tier.Large);
        vm.stopPrank();
        assertEq(haras.stallsOf(small), 6);
        assertEq(haras.stallsOf(medium), 12);
        assertEq(haras.stallsOf(large), 24);
        assertEq(haras.ownerOf(large), ANA);
        assertEq(haras.minted(HarasNFT.Tier.Large), 1);
        assertEq(haras.capOf(HarasNFT.Tier.Small), 500);
        assertEq(haras.capOf(HarasNFT.Tier.Medium), 150);
        assertEq(haras.capOf(HarasNFT.Tier.Large), 30);
    }

    function testOnlyTheServerMintsAHaras() public {
        HarasNFT haras = new HarasNFT(SERVER);
        vm.prank(ANA);
        vm.expectRevert(HarasNFT.NotServer.selector);
        haras.mint(ANA, HarasNFT.Tier.Small);
    }

    function testAWalletIsMintedAtMostThreeAndOneLarge() public {
        HarasNFT haras = new HarasNFT(SERVER);
        vm.startPrank(SERVER);
        haras.mint(ANA, HarasNFT.Tier.Large);
        vm.expectRevert(HarasNFT.WalletFull.selector);
        haras.mint(ANA, HarasNFT.Tier.Large);
        haras.mint(ANA, HarasNFT.Tier.Small);
        haras.mint(ANA, HarasNFT.Tier.Small);
        vm.expectRevert(HarasNFT.WalletFull.selector);
        haras.mint(ANA, HarasNFT.Tier.Small);
        vm.stopPrank();
        // the count of large haras follows a transfer
        vm.prank(ANA);
        haras.transferFrom(ANA, BIA, 1);
        assertEq(haras.largeHeld(ANA), 0);
        assertEq(haras.largeHeld(BIA), 1);
    }

    function testATierSellsOutForGood() public {
        HarasNFT haras = new HarasNFT(SERVER);
        vm.startPrank(SERVER);
        for (uint256 i = 0; i < 30; i++) haras.mint(address(uint160(0x1000 + i)), HarasNFT.Tier.Large);
        vm.expectRevert(abi.encodeWithSelector(HarasNFT.TierSoldOut.selector, HarasNFT.Tier.Large));
        haras.mint(address(0x9999), HarasNFT.Tier.Large);
        vm.stopPrank();
        assertEq(haras.minted(HarasNFT.Tier.Large), 30);
    }

    function testTheMetadataAddressIsSetByTheServerOnly() public {
        HarasNFT haras = new HarasNFT(SERVER);
        vm.prank(SERVER);
        uint256 id = haras.mint(ANA, HarasNFT.Tier.Small);
        assertEq(haras.tokenURI(id), "");
        vm.prank(ANA);
        vm.expectRevert(HarasNFT.NotServer.selector);
        haras.setBaseURI("https://example.test/haras/");
        vm.prank(SERVER);
        haras.setBaseURI("https://example.test/haras/");
        assertEq(haras.tokenURI(id), "https://example.test/haras/1");

        HorseNFT horse = new HorseNFT(SERVER);
        vm.prank(ANA);
        vm.expectRevert(HorseNFT.NotServer.selector);
        horse.setBaseURI("https://example.test/horse/");
        vm.prank(SERVER);
        horse.setBaseURI("https://example.test/horse/");
        assertEq(horse.symbol(), "SBHORSE");
    }
}
