import { ml_dsa44 } from "@noble/post-quantum/ml-dsa.js";
import { entropyToMnemonic, mnemonicToEntropy, validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import {
  type Address,
  type Hex,
  bytesToHex,
  concatHex,
  encodeAbiParameters,
  hexToBytes,
  keccak256,
  parseAbiParameters,
  toBytes,
} from "viem";

/** Algorithm byte of ML-DSA-44 in EIP-8051. */
export const ML_DSA_44 = 0xd1;

const tag = (name: string) => keccak256(toBytes(`PQRecoveryRegistry/${name}/v1`));

/** Everything that comes back from 24 words, derived the way draft ERC-8543 lays down so that other wallets agree. */
export interface SecondKey {
  account: Address;
  publicKey: Hex;
  commitment: Hex;
  sign(hash: Hex): Hex;
}

export function newWords(): string {
  return entropyToMnemonic(crypto.getRandomValues(new Uint8Array(32)), wordlist);
}

export function wordsToSeed(words: string): Uint8Array {
  const clean = words.trim().toLowerCase().split(/\s+/).join(" ");
  if (clean.split(" ").length !== 24 || !validateMnemonic(clean, wordlist)) {
    throw new Error("Those are not 24 valid words. Check the order and the spelling.");
  }
  return mnemonicToEntropy(clean, wordlist);
}

export function secondKey(seed: Uint8Array, account: Address): SecondKey {
  const keySeed = keccak256(
    encodeAbiParameters(parseAbiParameters("bytes32, bytes32, address"), [tag("ml-dsa-44"), bytesToHex(seed), account]),
  );
  const pair = ml_dsa44.keygen(hexToBytes(keySeed));
  const publicKey = bytesToHex(pair.publicKey);
  return {
    account,
    publicKey,
    commitment: keccak256(concatHex([`0x${ML_DSA_44.toString(16)}`, publicKey])),
    sign: (hash) => bytesToHex(ml_dsa44.sign(hexToBytes(hash), pair.secretKey)),
  };
}

/** The secret that can move an entry to a new key. One per chain, account and rotation. */
export function rotationSecret(seed: Uint8Array, chainId: number, account: Address, nonce: number): Hex {
  return keccak256(
    encodeAbiParameters(parseAbiParameters("bytes32, bytes32, uint256, address, uint256"), [
      tag("secret"),
      bytesToHex(seed),
      BigInt(chainId),
      account,
      BigInt(nonce),
    ]),
  );
}

export function rotationHash(chainId: number, registry: Address, account: Address, secret: Hex): Hex {
  return keccak256(
    encodeAbiParameters(parseAbiParameters("bytes32, uint256, address, address, bytes32"), [
      tag("rotation"),
      BigInt(chainId),
      registry,
      account,
      secret,
    ]),
  );
}

/** The public promise to move an entry, made seven days before the move. Worked out here and never by a node, because
 * whoever sees the secret early could race the owner. */
export function sealHash(
  chainId: number,
  registry: Address,
  move: { account: Address; commitment: Hex; nextRotationHash: Hex; secret: Hex },
): Hex {
  return keccak256(
    encodeAbiParameters(parseAbiParameters("bytes32, uint256, address, address, uint8, bytes32, bytes32, bytes32"), [
      tag("seal"),
      BigInt(chainId),
      registry,
      move.account,
      ML_DSA_44,
      move.commitment,
      move.nextRotationHash,
      move.secret,
    ]),
  );
}
