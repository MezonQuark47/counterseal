// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {Test} from "forge-std/Test.sol";

contract RegistryCodeTest is Test {
    /// @dev Code hash of the registry on Ethereum, Base, Arbitrum One and OP Mainnet, as the draft states it.
    bytes32 constant PUBLISHED = 0x7f1f76240688d5064125d2a3601cd0e23e1296ca2703394140729d6929bbc59d;

    function test_deploysTheSameCodeAsOnEthereum() public {
        bytes memory code = vm.parseBytes(vm.trim(vm.readFile("lib/erc-8543/creation-code.hex")));
        address registry;
        assembly {
            registry := create(0, add(code, 32), mload(code))
        }
        assertEq(registry.codehash, PUBLISHED);
    }
}
