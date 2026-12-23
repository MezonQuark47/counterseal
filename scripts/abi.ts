// Writes src/chain/abi.ts from the contract build.
import { readFileSync, writeFileSync } from "node:fs";
import { keccak256 } from "viem";

const contracts = {
  registry: "PQRecoveryRegistry",
  keyring: "Keyring",
  guard: "Guard",
  guardFactory: "GuardFactory",
  practice: "Practice",
  practiceFactory: "PracticeFactory",
};

let text = "// Written by scripts/abi.ts from the contract build. Don't edit.\n";
for (const [name, contract] of Object.entries(contracts)) {
  const file = new URL(`../contracts/out/${contract}.sol/${contract}.json`, import.meta.url);
  const at = name === "practiceFactory" ? new URL("../contracts/out/Practice.sol/PracticeFactory.json", import.meta.url) : file;
  const { abi } = JSON.parse(readFileSync(at, "utf8"));
  // the parameter types Solidity adds are of no use to viem
  const clean = JSON.stringify(abi, (key, value) => (key === "internalType" ? undefined : value));
  text += `\nexport const ${name}Abi = ${clean} as const;\n`;
}

// every practice contract has the same code, so this is enough to recognise one
const practice = JSON.parse(readFileSync(new URL("../contracts/out/Practice.sol/Practice.json", import.meta.url), "utf8"));
text += `\nexport const practiceCodeHash = "${keccak256(practice.deployedBytecode.object)}";\n`;
writeFileSync(new URL("../src/chain/abi.ts", import.meta.url), text);
