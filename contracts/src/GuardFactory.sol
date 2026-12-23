// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {Guard} from "./Guard.sol";
import {Keyring} from "./Keyring.sol";

/// @title GuardFactory
/// @notice Creates guards and remembers which ones it made.
contract GuardFactory {
    Keyring public immutable keyring;

    mapping(address guard => bool) public isGuard;
    address[] private _guards;
    mapping(address creator => address[]) private _createdBy;

    event GuardCreated(address indexed guard, address indexed creator);

    constructor(Keyring keyring_) {
        keyring = keyring_;
    }

    /// @param members Wallets whose post-quantum keys are active on the keyring.
    /// @param threshold How many of them an action needs.
    /// @param delay Seconds an approved action waits before it can run.
    function create(address[] calldata members, uint8 threshold, uint32 delay, bytes32 salt)
        public
        returns (address guard)
    {
        guard = address(new Guard{salt: keccak256(abi.encode(msg.sender, salt))}(keyring, members, threshold, delay));
        isGuard[guard] = true;
        _guards.push(guard);
        _createdBy[msg.sender].push(guard);
        emit GuardCreated(guard, msg.sender);
    }

    /// @notice The same, for a sender whose key has never signed on this chain: activates it first.
    function activateAndCreate(
        bytes calldata publicKey,
        bytes calldata keySignature,
        address[] calldata members,
        uint8 threshold,
        uint32 delay,
        bytes32 salt
    ) external returns (address guard) {
        keyring.activate(msg.sender, publicKey, keySignature);
        return create(members, threshold, delay, salt);
    }

    function guards() external view returns (address[] memory) {
        return _guards;
    }

    function createdBy(address creator) external view returns (address[] memory) {
        return _createdBy[creator];
    }
}
