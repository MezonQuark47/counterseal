// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

/// @notice The parts of the draft ERC-8543 registry that Counterseal reads.
interface IPQRecoveryRegistry {
    struct Entry {
        bytes32 commitment;
        bytes32 rotationHash;
        uint64 registeredAt;
        uint64 updatedAt;
        uint32 nonce;
        uint8 alg;
        bool keyAuthorized;
        uint64 contestedAt;
    }

    function entryOf(address account) external view returns (Entry memory);
}
