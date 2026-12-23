// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {PQRecoveryRegistry} from "erc-8543/PQRecoveryRegistry.sol";
import {Guard} from "../src/Guard.sol";
import {GuardFactory} from "../src/GuardFactory.sol";
import {IPQRecoveryRegistry} from "../src/interfaces/IPQRecoveryRegistry.sol";
import {Keyring} from "../src/Keyring.sol";
import {DeployPQ} from "./mocks/DeployPQ.sol";

/// @notice The keyring with the real registry, the real verifier and signatures made by scripts/vectors.ts.
contract KeyringTest is DeployPQ {
    struct Signed {
        bytes publicKey;
        bytes32 commitment;
        bytes activation;
        bytes signature;
    }

    PQRecoveryRegistry registry;
    Keyring keyring;
    address account;
    bytes32 hash;
    bytes32 secret;
    bytes32 rotationHash;
    bytes32 nextRotationHash;
    Signed first;
    Signed next;

    function setUp() public {
        vm.warp(1_800_000_000);
        string memory json = vm.readFile("test/vectors/keyring.json");
        account = vm.parseJsonAddress(json, ".account");
        hash = vm.parseJsonBytes32(json, ".hash");
        secret = vm.parseJsonBytes32(json, ".secret");
        rotationHash = vm.parseJsonBytes32(json, ".rotationHash");
        nextRotationHash = vm.parseJsonBytes32(json, ".nextRotationHash");
        first = _signed(json, ".first");
        next = _signed(json, ".next");

        registry = PQRecoveryRegistry(vm.parseJsonAddress(json, ".registry"));
        deployCodeTo("PQRecoveryRegistry.sol", address(registry));
        keyring = Keyring(vm.parseJsonAddress(json, ".keyring"));
        deployCodeTo("Keyring.sol", abi.encode(registry, _deployVerifier()), address(keyring));
    }

    function _signed(string memory json, string memory at) internal pure returns (Signed memory s) {
        s.publicKey = vm.parseJsonBytes(json, string.concat(at, ".publicKey"));
        s.commitment = vm.parseJsonBytes32(json, string.concat(at, ".commitment"));
        s.activation = vm.parseJsonBytes(json, string.concat(at, ".activation"));
        s.signature = vm.parseJsonBytes(json, string.concat(at, ".signature"));
    }

    function _register() internal {
        vm.prank(account, account);
        registry.register(0xD1, first.commitment, rotationHash);
    }

    function test_theAppAndTheRegistryAgreeOnEveryHash() public view {
        assertEq(registry.commitmentOf(0xD1, first.publicKey), first.commitment);
        assertEq(registry.rotationHashOf(account, secret), rotationHash);
    }

    function test_registerActivateAndCheckASignature() public {
        assertFalse(keyring.isSignedBy(account, hash, first.signature));
        _register();
        assertEq(keyring.commitmentOf(account), first.commitment);
        assertFalse(keyring.isActive(account));
        assertFalse(keyring.isSignedBy(account, hash, first.signature));

        keyring.activate(account, first.publicKey, first.activation); // anyone can send it
        assertTrue(keyring.isActive(account));
        assertTrue(keyring.isSignedBy(account, hash, first.signature));
        assertFalse(keyring.isSignedBy(account, keccak256("another hash"), first.signature));
        assertFalse(keyring.isSignedBy(address(this), hash, first.signature));
        assertFalse(keyring.isSignedBy(account, hash, next.signature));
        assertFalse(keyring.isSignedBy(account, hash, ""));
    }

    function test_activationNeedsTheRegisteredKeyAndItsSignature() public {
        vm.expectRevert(abi.encodeWithSelector(Keyring.NoUsableEntry.selector, account));
        keyring.activate(account, first.publicKey, first.activation);
        _register();
        vm.expectRevert(Keyring.WrongPublicKey.selector);
        keyring.activate(account, next.publicKey, next.activation);
        vm.expectRevert(Keyring.BadSignature.selector);
        keyring.activate(account, first.publicKey, first.signature);
    }

    function test_otherAlgorithmsAreNotUsable() public {
        vm.prank(account, account);
        registry.register(0xFA, first.commitment, rotationHash);
        assertEq(keyring.commitmentOf(account), 0);
        vm.expectRevert(abi.encodeWithSelector(Keyring.NoUsableEntry.selector, account));
        keyring.activate(account, first.publicKey, first.activation);
    }

    function test_rotatingInTheRegistryRetiresTheOldKeyAtOnce() public {
        _register();
        keyring.activate(account, first.publicKey, first.activation);

        registry.seal(registry.sealOf(account, 0xD1, next.commitment, nextRotationHash, secret));
        skip(7 days);
        assertTrue(keyring.isSignedBy(account, hash, first.signature));
        registry.rotate(account, 0xD1, next.commitment, nextRotationHash, secret);

        assertFalse(keyring.isActive(account));
        assertFalse(keyring.isSignedBy(account, hash, first.signature));
        assertFalse(keyring.isSignedBy(account, hash, next.signature));
        vm.expectRevert(Keyring.WrongPublicKey.selector);
        keyring.activate(account, first.publicKey, first.activation);

        keyring.activate(account, next.publicKey, next.activation);
        assertTrue(keyring.isSignedBy(account, hash, next.signature));
    }

    function test_aThiefWhoRegistersLaterChangesNothing() public {
        _register();
        keyring.activate(account, first.publicKey, first.activation);
        vm.prank(account, account); // the wallet key is broken and signs for somebody else
        registry.register(0xD1, next.commitment, nextRotationHash);
        assertEq(keyring.commitmentOf(account), first.commitment);
        assertTrue(keyring.isSignedBy(account, hash, first.signature));
        vm.expectRevert(Keyring.WrongPublicKey.selector);
        keyring.activate(account, next.publicKey, next.activation);
    }

    function test_copyingSomeonesCommitmentGivesNothing() public {
        _register();
        keyring.activate(account, first.publicKey, first.activation);
        address copycat = makeAddr("copycat");
        vm.prank(copycat, copycat);
        registry.register(0xD1, first.commitment, 0);

        assertFalse(keyring.isActive(copycat));
        assertFalse(keyring.isSignedBy(copycat, hash, first.signature));
        vm.expectRevert(Keyring.BadSignature.selector);
        keyring.activate(copycat, first.publicKey, first.activation);
    }

    function test_factoryActivatesAndCreatesInOneStep() public {
        _register();
        GuardFactory factory = new GuardFactory(keyring);
        address[] memory members = new address[](1);
        members[0] = account;

        vm.startPrank(account);
        vm.expectRevert(abi.encodeWithSelector(Guard.KeyNotActive.selector, account));
        factory.create(members, 1, 1 days, 0);
        address guard = factory.activateAndCreate(first.publicKey, first.activation, members, 1, 1 days, 0);
        address second = factory.create(members, 1, 1 days, bytes32(uint256(1)));
        vm.stopPrank();

        assertTrue(factory.isGuard(guard));
        assertFalse(factory.isGuard(account));
        assertEq(factory.guards().length, 2);
        assertEq(factory.createdBy(account)[1], second);
        assertEq(address(Guard(payable(guard)).keyring()), address(keyring));
        assertEq(address(keyring.registry()), address(IPQRecoveryRegistry(address(registry))));
    }
}
