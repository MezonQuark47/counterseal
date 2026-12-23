// The steps of handing a contract to a guard, and of voting in one.
import {
  type Address,
  type Hex,
  bytesToHex,
  concatHex,
  decodeAbiParameters,
  encodeAbiParameters,
  getAddress,
  hashTypedData,
  hexToBytes,
  numberToHex,
  parseAbiParameters,
  size,
  sliceHex,
} from "viem";
import { guardFactoryAbi, keyringAbi } from "./abi.ts";
import { deployed, qmsTestnet } from "./chain.ts";
import { client } from "./client.ts";
import {
  type Call,
  type SignedBy,
  activateAndCreateCall,
  adoptCall,
  adoptData,
  approveCall,
  createCall,
  proposalId,
  proposeCall,
  signedBy,
  voteData,
  withdrawCall,
} from "./guard.ts";
import type { SecondKey } from "./keys.ts";
import { type ContractCall, type Say, send } from "./send.ts";

const chainId = qmsTestnet.id;
export const randomHash = (): Hex => bytesToHex(crypto.getRandomValues(new Uint8Array(32)));

export async function createGuard(
  key: SecondKey,
  active: boolean,
  members: readonly Address[],
  threshold: number,
  delay: number,
  say: Say,
): Promise<Address> {
  const salt = randomHash();
  await send(
    active
      ? createCall(members, threshold, delay, salt)
      : activateAndCreateCall(chainId, key, members, threshold, delay, salt),
    say,
  );
  const mine = await client.readContract({
    address: deployed.guardFactory,
    abi: guardFactoryAbi,
    functionName: "createdBy",
    args: [key.account],
  });
  return mine.at(-1)!;
}

/** Has the chain check a test signature. Handing a contract to a key that can't sign would lose the contract. */
export async function rehearse(key: SecondKey): Promise<void> {
  const hash = randomHash();
  const good = await client.readContract({
    address: deployed.keyring,
    abi: keyringAbi,
    functionName: "isSignedBy",
    args: [key.account, hash, key.sign(hash)],
  });
  if (!good) throw new Error("The chain did not accept a test signature of your second key, so nothing was handed over.");
}

const ownableAbi = [
  { type: "function", name: "transferOwnership", inputs: [{ name: "newOwner", type: "address" }], outputs: [], stateMutability: "nonpayable" },
] as const;

export async function handOver(key: SecondKey, contract: Address, guard: Address, say: Say) {
  const known = await client.readContract({ address: deployed.guardFactory, abi: guardFactoryAbi, functionName: "isGuard", args: [guard] });
  if (!known) throw new Error("That is not a guard made by Counterseal.");
  say("Testing your second key against the chain");
  await rehearse(key);
  return send({ address: contract, abi: ownableAbi, functionName: "transferOwnership", args: [guard] }, say);
}

export async function adopt(key: SecondKey, guard: Address, contract: Address, say: Say) {
  const data = await adoptData(client, chainId, guard, contract, key.account);
  return send(adoptCall(guard, contract, signedBy(key, hashTypedData(data))), say);
}

export type Vote =
  | { what: "propose"; calls: readonly Call[]; salt: Hex }
  | { what: "approve"; id: Hex }
  | { what: "withdraw"; id: Hex };

export const voteCall = (guard: Address, vote: Vote, by: SignedBy): ContractCall => {
  if (vote.what === "propose") return proposeCall(guard, vote.calls, vote.salt, by);
  return vote.what === "approve" ? approveCall(guard, vote.id, by) : withdrawCall(guard, vote.id, by);
};

export const dataOf = (guard: Address, vote: Vote, member: Address) =>
  voteData(
    client,
    chainId,
    guard,
    vote.what === "propose" ? proposalId(vote.calls, vote.salt) : vote.id,
    member,
    vote.what !== "withdraw",
  );

export async function castVote(key: SecondKey, guard: Address, vote: Vote, say: Say) {
  const data = await dataOf(guard, vote, key.account);
  return send(voteCall(guard, vote, signedBy(key, hashTypedData(data))), say);
}

// ------------------------------------------------------------------ votes that somebody else sends

export interface Parcel {
  guard: Address;
  vote: Vote;
  by: SignedBy;
}

// A letter travels in a chat message, and Telegram cuts those after 4,096 characters. A second key's signature takes most
// of that, so everything is packed as bytes: kind, guard, member, length of the wallet's signature, the two signatures,
// and then the id of the action, or its salt and its calls.
const kinds = ["propose", "approve", "withdraw"] as const;
const KEY_SIGNATURE = 2420;
const callsType = parseAbiParameters("(address target, uint256 value, bytes data)[]");

export function pack({ guard, vote, by }: Parcel): string {
  const bytes = hexToBytes(
    concatHex([
      numberToHex(kinds.indexOf(vote.what), { size: 1 }),
      guard,
      by.member,
      numberToHex(size(by.wallet), { size: 2 }),
      by.wallet,
      by.key,
      ...(vote.what === "propose" ? [vote.salt, encodeAbiParameters(callsType, [vote.calls])] : [vote.id]),
    ]),
  );
  return btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function unpack(text: string): Parcel {
  try {
    const all = bytesToHex(Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));
    let at = 0;
    const take = (length: number) => sliceHex(all, at, (at += length), { strict: true });
    const what = kinds[Number(take(1))]!;
    const [guard, member] = [getAddress(take(20)), getAddress(take(20))];
    const by = { member, wallet: take(Number(take(2))), key: take(KEY_SIGNATURE) };
    const id = take(32);
    if (what === "propose") return { guard, by, vote: { what, salt: id, calls: decodeAbiParameters(callsType, sliceHex(all, at))[0] } };
    if (!what || at !== size(all)) throw new Error();
    return { guard, by, vote: { what, id } };
  } catch {
    throw new Error("This link is damaged. Ask for it again.");
  }
}
