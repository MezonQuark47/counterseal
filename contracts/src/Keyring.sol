// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {IPQVerifier} from "solidity-pqc/interfaces/IPQVerifier.sol";
import {IKeyring} from "./interfaces/IKeyring.sol";
import {IPQRecoveryRegistry} from "./interfaces/IPQRecoveryRegistry.sol";

/// @title Keyring
/// @notice Tells any contract whether the post-quantum key behind an address signed a hash.
///
/// An address names its key once, in the ERC-8543 registry. The keyring looks the key up there on every call, so a
/// key that is rotated in the registry stops working here in the same block. Nobody owns the keyring and nothing in
/// it can be changed.
contract Keyring is IKeyring {
    /// @notice ML-DSA-44 (FIPS 204), under the algorithm byte of EIP-8051.
    uint8 public constant ML_DSA_44 = 0xD1;

    bytes32 public constant ACTIVATE_TYPEHASH = keccak256("Activate(address account,bytes32 commitment)");
    bytes32 private constant DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");

    IPQRecoveryRegistry public immutable registry;
    IPQVerifier public immutable verifier;

    /// @notice What the verifier needs to check a key, stored once per key.
    mapping(bytes32 commitment => bytes) public verifierKeyOf;
    /// @notice The commitment whose key last signed for this account.
    mapping(address account => bytes32 commitment) public activatedWith;

    event Activated(address indexed account, bytes32 indexed commitment);

    error NoUsableEntry(address account);
    error WrongPublicKey();
    error BadSignature();

    constructor(IPQRecoveryRegistry registry_, IPQVerifier verifier_) {
        registry = registry_;
        verifier = verifier_;
    }

    /// @notice Publishes the key `account` committed to and proves that somebody can sign with it. Anyone may send
    /// it. A guard only takes members whose key has done this, so a contract can't end up behind a key that never
    /// worked.
    function activate(address account, bytes calldata publicKey, bytes calldata signature) external {
        bytes32 commitment = commitmentOf(account);
        if (commitment == 0) revert NoUsableEntry(account);
        if (keccak256(abi.encodePacked(ML_DSA_44, publicKey)) != commitment) revert WrongPublicKey();

        bytes memory key = verifierKeyOf[commitment];
        if (key.length == 0) {
            key = verifier.register(publicKey);
            verifierKeyOf[commitment] = key;
        }
        if (!_verify(key, activationDigest(account), signature)) revert BadSignature();

        activatedWith[account] = commitment;
        emit Activated(account, commitment);
    }

    /// @inheritdoc IKeyring
    function commitmentOf(address account) public view returns (bytes32) {
        IPQRecoveryRegistry.Entry memory entry = registry.entryOf(account);
        return entry.alg == ML_DSA_44 ? entry.commitment : bytes32(0);
    }

    /// @inheritdoc IKeyring
    function isActive(address account) public view returns (bool) {
        bytes32 commitment = commitmentOf(account);
        return commitment != 0 && activatedWith[account] == commitment;
    }

    /// @inheritdoc IKeyring
    /// @dev Binds nothing but the hash. The caller puts its own address, the chain and a nonce into it.
    function isSignedBy(address account, bytes32 hash, bytes calldata signature) external view returns (bool) {
        bytes32 commitment = commitmentOf(account);
        if (commitment == 0 || activatedWith[account] != commitment) return false;
        return _verify(verifierKeyOf[commitment], hash, signature);
    }

    /// @notice The hash a key signs to be activated for `account`.
    function activationDigest(address account) public view returns (bytes32) {
        bytes32 domain = keccak256(
            abi.encode(
                DOMAIN_TYPEHASH, keccak256("Counterseal Keyring"), keccak256("1"), block.chainid, address(this)
            )
        );
        return keccak256(
            abi.encodePacked("\x19\x01", domain, keccak256(abi.encode(ACTIVATE_TYPEHASH, account, commitmentOf(account))))
        );
    }

    function _verify(bytes memory key, bytes32 hash, bytes calldata signature) private view returns (bool) {
        return verifier.verify(key, hash, signature) == verifier.verify.selector;
    }
}
