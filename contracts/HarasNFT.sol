// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";

/// @title HarasNFT
/// @notice One token per haras. A haras has a tier, the tier fixes how many stalls it has, and
///         each tier has a supply that can never be exceeded: 500 small, 150 medium, 30 large.
///         What a haras charges and earns is the game's business, off-chain; the chain says who
///         owns it and what it is.
/// @dev Minted by the game server only (the primary sale happens elsewhere). At the mint a
///      wallet may hold at most three haras and at most one large; transfers are not limited,
///      so that a market can hold them in escrow. Unaudited.
contract HarasNFT is ERC721 {
    enum Tier { Small, Medium, Large }

    uint256 public constant MAX_PER_WALLET = 3;
    uint256 public constant MAX_LARGE_PER_WALLET = 1;

    address public immutable server;
    uint256 public nextId = 1;
    string private baseURI_;

    mapping(uint256 => Tier) public tierOf;
    /// @notice How many of each tier exist.
    mapping(Tier => uint256) public minted;
    mapping(address => uint256) public largeHeld;

    event HarasMinted(uint256 indexed tokenId, address indexed to, Tier tier);
    event BaseURI(string uri);

    error NotServer();
    error TierSoldOut(Tier tier);
    error WalletFull();

    constructor(address server_) ERC721("Studbook Haras", "HARAS") {
        require(server_ != address(0), "server required");
        server = server_;
    }

    modifier onlyServer() {
        if (msg.sender != server) revert NotServer();
        _;
    }

    /// @notice The supply of a tier, fixed for good.
    function capOf(Tier tier) public pure returns (uint256) {
        if (tier == Tier.Small) return 500;
        if (tier == Tier.Medium) return 150;
        return 30;
    }

    /// @notice The stalls of a tier.
    function stallsOfTier(Tier tier) public pure returns (uint256) {
        if (tier == Tier.Small) return 6;
        if (tier == Tier.Medium) return 12;
        return 24;
    }

    function stallsOf(uint256 tokenId) external view returns (uint256) {
        _requireOwned(tokenId);
        return stallsOfTier(tierOf[tokenId]);
    }

    function mint(address to, Tier tier) external onlyServer returns (uint256 tokenId) {
        if (minted[tier] >= capOf(tier)) revert TierSoldOut(tier);
        if (balanceOf(to) >= MAX_PER_WALLET) revert WalletFull();
        if (tier == Tier.Large && largeHeld[to] >= MAX_LARGE_PER_WALLET) revert WalletFull();
        minted[tier] += 1;
        tokenId = nextId++;
        tierOf[tokenId] = tier;
        _safeMint(to, tokenId);
        emit HarasMinted(tokenId, to, tier);
    }

    /// @notice Where the metadata lives. Set by the server; see the README's known limits.
    function setBaseURI(string calldata uri) external onlyServer {
        baseURI_ = uri;
        emit BaseURI(uri);
    }

    function _baseURI() internal view override returns (string memory) {
        return baseURI_;
    }

    /// @dev Keeps the count of large haras per wallet true across mints and transfers.
    function _update(address to, uint256 tokenId, address auth) internal override returns (address from) {
        from = super._update(to, tokenId, auth);
        if (tierOf[tokenId] == Tier.Large) {
            if (from != address(0)) largeHeld[from] -= 1;
            if (to != address(0)) largeHeld[to] += 1;
        }
    }
}
