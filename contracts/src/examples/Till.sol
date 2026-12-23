// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IKeyring {
    function isSignedBy(address account, bytes32 hash, bytes calldata signature)
        external
        view
        returns (bool);
}

/// @notice Holds coins and pays them out only when both keys of their owner agree.
contract Till {
    IKeyring constant KEYRING = IKeyring(0x5eA1B51d6D073677947e1402071A5E4A0a03a998);

    mapping(address => uint256) public balanceOf;
    mapping(address => uint256) public nonces;

    function deposit() external payable {
        balanceOf[msg.sender] += msg.value;
    }

    function withdraw(uint256 amount, bytes calldata secondKey) external {
        bytes32 hash = keccak256(
            abi.encode(
                block.chainid, address(this), msg.sender, amount, nonces[msg.sender]++
            )
        );
        require(KEYRING.isSignedBy(msg.sender, hash, secondKey), "second key");

        balanceOf[msg.sender] -= amount;
        (bool paid,) = msg.sender.call{value: amount}("");
        require(paid, "payment");
    }
}
