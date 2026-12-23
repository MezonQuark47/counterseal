// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {Test} from "forge-std/Test.sol";
import {MLDSA44Verifier} from "solidity-pqc/mldsa/MLDSA44Verifier.sol";
import {ZKNOX_dilithium} from "solidity-pqc/mldsa/ZKNOX_dilithium.sol";

/// @notice Deploys the real verifier, the way scripts/deploy.ts does.
abstract contract DeployPQ is Test {
    function _deployVerifier() internal returns (MLDSA44Verifier) {
        bytes memory code = vm.parseBytes(vm.readFile("lib/solidity-pqc/helpers/f1600_170.hex"));
        bytes memory init = abi.encodePacked(hex"61", uint16(code.length), hex"80600a5f395ff3", code);
        address helper;
        assembly {
            helper := create(0, add(init, 32), mload(init))
        }
        return new MLDSA44Verifier(new ZKNOX_dilithium(helper));
    }
}
