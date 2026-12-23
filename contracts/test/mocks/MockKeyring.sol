// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {IKeyring} from "../../src/interfaces/IKeyring.sol";

/// @notice Stands in for the real keyring so that guard tests can sign inside Solidity. A key is a number, and its
/// signature of a hash is the hash of both.
contract MockKeyring is IKeyring {
    mapping(address account => bytes32) public commitmentOf;
    mapping(address account => bytes32) private _activatedWith;

    function commit(address account, uint256 key) public {
        commitmentOf[account] = keccak256(abi.encode(key));
    }

    function commitAndActivate(address account, uint256 key) external {
        commit(account, key);
        _activatedWith[account] = commitmentOf[account];
    }

    function isActive(address account) public view returns (bool) {
        return commitmentOf[account] != 0 && _activatedWith[account] == commitmentOf[account];
    }

    function sign(uint256 key, bytes32 hash) public pure returns (bytes memory) {
        return abi.encode(key, keccak256(abi.encode(key, hash)));
    }

    function isSignedBy(address account, bytes32 hash, bytes calldata signature) external view returns (bool) {
        if (!isActive(account) || signature.length != 64) return false;
        (uint256 key, bytes32 tag) = abi.decode(signature, (uint256, bytes32));
        return keccak256(abi.encode(key)) == commitmentOf[account] && tag == keccak256(abi.encode(key, hash));
    }
}
