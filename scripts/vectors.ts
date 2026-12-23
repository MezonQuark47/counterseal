// Rebuilds contracts/test/vectors. The NIST and Wycheproof files are fetched and cut down to what the tests read;
// the keyring file is signed here, for contracts the test puts at fixed addresses.
import { mkdirSync, writeFileSync } from "node:fs";
import { type Address, type Hex, encodeAbiParameters, keccak256, parseAbiParameters, toBytes } from "viem";
import { rotationHash, rotationSecret, secondKey, wordsToSeed } from "../src/chain/keys.ts";

const out = new URL("../contracts/test/vectors/", import.meta.url);
mkdirSync(out, { recursive: true });

const fetchJson = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} for ${url}`);
  return response.json();
};

interface Vectors {
  name: string[];
  publicKey: string[];
  message: string[];
  context: string[];
  signature: string[];
  valid: boolean[];
}
const empty = (): Vectors => ({ name: [], publicKey: [], message: [], context: [], signature: [], valid: [] });
const hex = (s = "") => `0x${s.toLowerCase()}`;
const save = (name: string, data: unknown) => writeFileSync(new URL(name, out), `${JSON.stringify(data, null, 1)}\n`);

const nist = await fetchJson(
  "https://raw.githubusercontent.com/usnistgov/ACVP-Server/master/gen-val/json-files/ML-DSA-sigVer-FIPS204/internalProjection.json",
);
const fromNist = empty();
for (const group of nist.testGroups) {
  if (group.parameterSet !== "ML-DSA-44" || group.signatureInterface !== "external" || group.preHash !== "pure") continue;
  for (const t of group.tests) {
    fromNist.name.push(`${t.tcId} ${t.reason}`);
    fromNist.publicKey.push(hex(t.pk));
    fromNist.message.push(hex(t.message));
    fromNist.context.push(hex(t.context));
    fromNist.signature.push(hex(t.signature));
    fromNist.valid.push(t.testPassed);
  }
}
save("nist.json", fromNist);

const wycheproof = await fetchJson(
  "https://raw.githubusercontent.com/C2SP/wycheproof/main/testvectors_v1/mldsa_44_verify_test.json",
);
const fromWycheproof = empty();
for (const group of wycheproof.testGroups) {
  for (const t of group.tests) {
    fromWycheproof.name.push(`${t.tcId} ${t.comment}`);
    fromWycheproof.publicKey.push(hex(group.publicKey));
    fromWycheproof.message.push(hex(t.msg));
    fromWycheproof.context.push(hex(t.ctx));
    fromWycheproof.signature.push(hex(t.sig));
    fromWycheproof.valid.push(t.result === "valid");
  }
}
save("wycheproof.json", fromWycheproof);

const chainId = 31337;
const registry: Address = "0x0000000000000000000000000000000000008543";
const keyring: Address = "0x000000000000000000000000000000000000c5ea";
const account: Address = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const seed = wordsToSeed(
  "hamster diagram private dutch cause delay private meat slide toddler razor book happy fancy gospel tennis maple dilemma loan word shrug inflict delay length",
);
const nextSeed = wordsToSeed(`${"abandon ".repeat(23)}art`);

const domain = keccak256(
  encodeAbiParameters(parseAbiParameters("bytes32, bytes32, bytes32, uint256, address"), [
    keccak256(toBytes("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)")),
    keccak256(toBytes("Counterseal Keyring")),
    keccak256(toBytes("1")),
    BigInt(chainId),
    keyring,
  ]),
);
const activation = (commitment: Hex) =>
  keccak256(
    `0x1901${domain.slice(2)}${keccak256(
      encodeAbiParameters(parseAbiParameters("bytes32, address, bytes32"), [
        keccak256(toBytes("Activate(address account,bytes32 commitment)")),
        account,
        commitment,
      ]),
    ).slice(2)}`,
  );

const hash = keccak256(toBytes("a hash some other contract asks about"));
const first = secondKey(seed, account);
const next = secondKey(nextSeed, account);
const secret = rotationSecret(seed, chainId, account, 0);
save("keyring.json", {
  account,
  registry,
  keyring,
  hash,
  secret,
  rotationHash: rotationHash(chainId, registry, account, secret),
  nextRotationHash: rotationHash(chainId, registry, account, rotationSecret(nextSeed, chainId, account, 1)),
  first: {
    publicKey: first.publicKey,
    commitment: first.commitment,
    activation: first.sign(activation(first.commitment)),
    signature: first.sign(hash),
  },
  next: {
    publicKey: next.publicKey,
    commitment: next.commitment,
    activation: next.sign(activation(next.commitment)),
    signature: next.sign(hash),
  },
});
console.log(`${fromNist.name.length} NIST, ${fromWycheproof.name.length} Wycheproof vectors, one keyring`);
