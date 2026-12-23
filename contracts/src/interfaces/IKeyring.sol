// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

interface IKeyring {
    /// @notice What `account` committed to in the registry, or zero if it has no key this keyring can check.
    function commitmentOf(address account) external view returns (bytes32);

    /// @notice True once the key `account` is committed to has signed for it on this chain.
    function isActive(address account) external view returns (bool);

    /// @notice True if the post-quantum key behind `account` signed `hash`.
    function isSignedBy(address account, bytes32 hash, bytes calldata signature) external view returns (bool);
}
