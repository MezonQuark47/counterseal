// The steps of handing a contract to a guard, and of voting in one.
import { type Address, type Hex, bytesToHex, hashTypedData } from "viem";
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

const withBigints = (_: string, value: unknown) => (typeof value === "bigint" ? { wei: value.toString() } : value);
const backToBigints = (_: string, value: unknown) => {
  const wei = (value as { wei?: unknown } | null)?.wei;
  return typeof wei === "string" ? BigInt(wei) : value;
};

export function pack(parcel: Parcel): string {
  const bytes = new TextEncoder().encode(JSON.stringify(parcel, withBigints));
  return btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function unpack(text: string): Parcel {
  try {
    const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    const parcel = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0))), backToBigints) as Parcel;
    if (!parcel.guard || !parcel.vote?.what || !parcel.by?.member) throw new Error();
    return parcel;
  } catch {
    throw new Error("This link is damaged. Ask for it again.");
  }
}
