import { type Abi, type AbiFunction, type Address, keccak256 } from "viem";
import { practiceAbi, practiceCodeHash } from "./abi.ts";
import { qmsTestnet } from "./chain.ts";
import { client } from "./client.ts";
import { codeBehind } from "./owner.ts";

const site = qmsTestnet.blockExplorers.default.url;

export const accountUrl = (address: Address) => `${site}/address/${address}`;

export interface Source {
  name: string;
  /** Empty for a proxy when the source of the code behind it is not published. */
  abi: Abi;
  /** Names of functions whose code asks for a special sender, such as `onlyOwner`. */
  restricted: Set<string>;
}

const known = new Map<Address, Promise<Source | null>>();

/**
 * Name and functions of a contract, or null if its source is not published. Looks behind proxies. Throws when the
 * explorer refuses to answer, which it does whenever all of its visitors together ask too much.
 */
export function sourceOf(address: Address): Promise<Source | null> {
  let source = known.get(address);
  if (!source) {
    source = findSource(address);
    source.catch(() => known.delete(address));
    known.set(address, source);
  }
  return source;
}

export const nameOf = async (address: Address): Promise<string | undefined> => (await sourceOf(address).catch(() => null))?.name;

async function findSource(address: Address): Promise<Source | null> {
  const [code, behind] = await Promise.all([client.getCode({ address }), codeBehind(client, address)]);
  if (!code) return null;
  if (keccak256(code) === practiceCodeHash) {
    return { name: "Practice", abi: practiceAbi, restricted: new Set(["setNotice", "pause", "unpause"]) };
  }
  const target = behind && (await sourceOf(behind));
  if (target) return target;
  const answer = await fetch(`${site}/api/v2/smart-contracts/${address}`);
  if (answer.status === 404) return null;
  if (!answer.ok) throw new Error(`The block explorer answered with ${answer.status}.`);
  const found = await answer.json();
  if (!found.abi) return null;
  if (behind) return { name: found.name ?? "Proxy", abi: [], restricted: new Set() };
  const text = [found.source_code, ...(found.additional_sources ?? []).map((s: { source_code: string }) => s.source_code)].join("\n");
  const restricted = new Set<string>();
  for (const [, name] of text.matchAll(/\bfunction\s+(\w+)\s*\([^)]*\)[^{};]*\b(?:only[A-Z]\w*|requiresAuth|auth)\b/g)) restricted.add(name!);
  return { name: found.name ?? "Contract", abi: found.abi, restricted };
}

export const writes = (abi: Abi): AbiFunction[] =>
  abi.filter((f): f is AbiFunction => f.type === "function" && (f.stateMutability === "nonpayable" || f.stateMutability === "payable"));
