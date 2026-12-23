// What gets deployed and where. Every contract goes through the public CREATE2 deployer, so its address depends only on
// its code: it is the same on every chain and whoever sends the transactions has no part in it.
import { readFileSync } from "node:fs";
import {
  type Address,
  type Hex,
  concatHex,
  encodeAbiParameters,
  getCreate2Address,
  keccak256,
  numberToHex,
  parseAbiParameters,
  size,
} from "viem";

export const CREATE2_DEPLOYER: Address = "0x4e59b44847b379578588920cA78FbF26c0B4956C";

export interface Step {
  name: string;
  salt: Hex;
  initCode: Hex;
  address: Address;
}

const read = (path: string) => readFileSync(new URL(`../contracts/${path}`, import.meta.url), "utf8").trim();
const creationCode = (contract: string, file = contract): Hex => {
  const code = JSON.parse(read(`out/${file}.sol/${contract}.json`)).bytecode.object as Hex;
  if (code.includes("__$")) throw new Error(`${contract} has an unlinked library`);
  return code;
};

/** The first salt that puts the contract at an address starting with 5ea1. */
function place(name: string, initCode: Hex): Step {
  const bytecodeHash = keccak256(initCode);
  for (let n = 0n; ; n++) {
    const salt = numberToHex(n, { size: 32 });
    const address = getCreate2Address({ from: CREATE2_DEPLOYER, salt, bytecodeHash });
    if (address.toLowerCase().startsWith("0x5ea1")) return { name, salt, initCode, address };
  }
}

export function plan(): Step[] {
  const permutation: Hex = `0x${read("lib/solidity-pqc/helpers/f1600_170.hex")}`;
  // PUSH2 length, then copy the code behind this header and return it
  const helper = place(
    "f1600",
    concatHex(["0x61", numberToHex(size(permutation), { size: 2 }), "0x80600a5f395ff3", permutation]),
  );
  const address = (step: Step) => encodeAbiParameters(parseAbiParameters("address"), [step.address]);

  const mldsa = place("ZKNOX_dilithium", concatHex([creationCode("ZKNOX_dilithium"), address(helper)]));
  const verifier = place("MLDSA44Verifier", concatHex([creationCode("MLDSA44Verifier"), address(mldsa)]));
  const registry = place("PQRecoveryRegistry", read("lib/erc-8543/creation-code.hex") as Hex);
  const keyring = place("Keyring", concatHex([creationCode("Keyring"), address(registry), address(verifier)]));
  const guardFactory = place("GuardFactory", concatHex([creationCode("GuardFactory"), address(keyring)]));
  const practiceFactory = place("PracticeFactory", creationCode("PracticeFactory", "Practice"));
  return [helper, mldsa, verifier, registry, keyring, guardFactory, practiceFactory];
}
