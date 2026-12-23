// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {MLDSA44Verifier} from "solidity-pqc/mldsa/MLDSA44Verifier.sol";
import {DeployPQ} from "./mocks/DeployPQ.sol";

/// @notice Holds the vendored ML-DSA-44 verifier to vectors its authors did not write.
contract MLDSA44Test is DeployPQ {
    struct Vectors {
        string[] name;
        bytes[] publicKey;
        bytes[] message;
        bytes[] context;
        bytes[] signature;
        bool[] valid;
    }

    MLDSA44Verifier verifier;
    mapping(bytes32 publicKeyHash => bytes) keys;

    function setUp() public {
        verifier = _deployVerifier();
    }

    function _load(string memory file) internal view returns (Vectors memory v) {
        string memory json = vm.readFile(file);
        v.name = vm.parseJsonStringArray(json, ".name");
        v.publicKey = vm.parseJsonBytesArray(json, ".publicKey");
        v.message = vm.parseJsonBytesArray(json, ".message");
        v.context = vm.parseJsonBytesArray(json, ".context");
        v.signature = vm.parseJsonBytesArray(json, ".signature");
        v.valid = vm.parseJsonBoolArray(json, ".valid");
    }

    function _check(Vectors memory v) internal returns (uint256 accepted) {
        for (uint256 i; i < v.name.length; ++i) {
            if (v.publicKey[i].length != 1312) {
                assertFalse(v.valid[i], v.name[i]);
                vm.expectRevert(MLDSA44Verifier.BadPublicKeyLength.selector);
                verifier.register(v.publicKey[i]);
                continue;
            }
            bytes32 id = keccak256(v.publicKey[i]);
            if (keys[id].length == 0) keys[id] = verifier.register(v.publicKey[i]);

            bool ok;
            try verifier.verifyMessage(keys[id], v.message[i], v.signature[i], v.context[i]) returns (bool yes) {
                ok = yes;
            } catch {}
            assertEq(ok, v.valid[i], v.name[i]);
            if (ok) ++accepted;

            // the entry point the keyring uses
            if (v.message[i].length == 32 && v.context[i].length == 0) {
                bytes4 answer = verifier.verify(keys[id], bytes32(v.message[i]), v.signature[i]);
                assertEq(answer == verifier.verify.selector, v.valid[i], v.name[i]);
            }
        }
    }

    function test_nist() public {
        Vectors memory v = _load("test/vectors/nist.json");
        assertEq(v.name.length, 15);
        assertEq(_check(v), 3);
    }

    function test_wycheproof() public {
        Vectors memory v = _load("test/vectors/wycheproof.json");
        assertEq(v.name.length, 180);
        assertEq(_check(v), 77);
    }

    function test_keyMustComeFromRegister() public view {
        assertEq(verifier.verify(abi.encodePacked(address(verifier)), 0, new bytes(2420)), bytes4(0xffffffff));
        assertEq(verifier.verify("", 0, new bytes(2420)), bytes4(0xffffffff));
    }
}
