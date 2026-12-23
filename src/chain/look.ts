// Everything the pages read from the chain, put together from as few requests as possible.
import { type Address, type Hex, type PublicClient, decodeFunctionData, zeroAddress } from "viem";
import { guardAbi, guardFactoryAbi, keyringAbi } from "./abi.ts";
import { deployed } from "./chain.ts";
import { type Source, nameOf, sourceOf } from "./explorer.ts";
import type { Call } from "./guard.ts";
import { type LooseEnd, handsOutRoles, isGuard, readLooseEnd, readOwner } from "./owner.ts";
import { type AccountKind, type Entry, accountKind, readEntry } from "./registry.ts";

export interface Person {
  address: Address;
  kind: AccountKind;
  sent: number;
  entry?: Entry;
  /** The key has signed on QMS, so contracts can ask for it. */
  active: boolean;
}

export async function readPerson(client: PublicClient, address: Address): Promise<Person> {
  const [kind, sent, entry, active] = await Promise.all([
    accountKind(client, address),
    client.getTransactionCount({ address }),
    readEntry(client, address),
    client.readContract({ address: deployed.keyring, abi: keyringAbi, functionName: "isActive", args: [address] }),
  ]);
  return { address, kind, sent, entry, active };
}

export interface Proposal {
  id: Hex;
  proposer: Address;
  proposedAt: number;
  readyAt: number;
  executedAt: number;
  approvedBy: readonly Address[];
  skipsDelay: boolean;
  calls: readonly Call[];
}

export interface GuardView {
  address: Address;
  members: Person[];
  threshold: number;
  delay: number;
  contracts: { address: Address; name?: string; owner?: Address; looseEnd?: LooseEnd }[];
  proposals: Proposal[];
  total: number;
  balance: bigint;
  /** Time of the last block. The contracts go by it, and the next block can be more than a minute away. */
  time: number;
}

export async function readGuard(client: PublicClient, address: Address): Promise<GuardView> {
  if (!(await isGuard(client, address))) throw new Error("This is not a guard made by Counterseal.");
  const guard = { address, abi: guardAbi } as const;
  const [members, threshold, delay, contracts, proposals, total, balance, block] = await Promise.all([
    client.readContract({ ...guard, functionName: "members" }),
    client.readContract({ ...guard, functionName: "threshold" }),
    client.readContract({ ...guard, functionName: "delay" }),
    client.readContract({ ...guard, functionName: "contracts" }),
    client.readContract({ ...guard, functionName: "proposals", args: [0n, 25n] }),
    client.readContract({ ...guard, functionName: "proposalCount" }),
    client.getBalance({ address }),
    client.getBlock(),
  ]);
  return {
    address,
    members: await Promise.all(members.map((member) => readPerson(client, member))),
    threshold,
    delay,
    contracts: await Promise.all(
      contracts.map(async (contract) => {
        const [name, { owner }, looseEnd] = await Promise.all([nameOf(contract), readOwner(client, contract), readLooseEnd(client, contract)]);
        return { address: contract, name, owner, looseEnd };
      }),
    ),
    proposals: proposals.map((p) => ({
      ...p,
      proposedAt: Number(p.proposedAt),
      readyAt: Number(p.readyAt),
      executedAt: Number(p.executedAt),
    })),
    total: Number(total),
    balance,
    time: Number(block.timestamp),
  };
}

export type ProposalState = "asking" | "waiting" | "ready" | "done" | "expired";

export const RUN_WINDOW = 14 * 86400;

export function stateOf(p: Proposal, time: GuardView["time"]): ProposalState {
  if (p.executedAt) return "done";
  if (!p.readyAt) return "asking";
  if (time > p.readyAt + RUN_WINDOW) return "expired";
  return p.skipsDelay || time >= p.readyAt ? "ready" : "waiting";
}

/** A guard with this account in it. `own` is false if somebody else made it, and nobody needs your consent for that. */
export type Membership = GuardView & { own: boolean };

/** Guards that list `account` as a member: its own first, then those of others, each newest first. */
export async function guardsOf(client: PublicClient, account: Address): Promise<Membership[]> {
  const factory = { address: deployed.guardFactory, abi: guardFactoryAbi } as const;
  const [all, made] = await Promise.all([
    client.readContract({ ...factory, functionName: "guards" }),
    client.readContract({ ...factory, functionName: "createdBy", args: [account] }),
  ]);
  const listed = await Promise.all(
    all.map((guard) => client.readContract({ address: guard, abi: guardAbi, functionName: "isMember", args: [account] })),
  );
  const guards = await Promise.all(
    all
      .filter((_, i) => listed[i])
      .reverse()
      .map(async (guard) => ({ ...(await readGuard(client, guard)), own: made.includes(guard) })),
  );
  return guards.sort((a, b) => Number(b.own) - Number(a.own));
}

export type Subject =
  | { kind: "wallet"; person: Person }
  | { kind: "guard"; guard: GuardView }
  | {
      kind: "contract";
      address: Address;
      /** Null if it is not published, undefined if the explorer did not say. */
      source: Source | null | undefined;
      owner?: Address;
      /** Who the owner is, as far as this page can tell. */
      holder: "none" | "nobody" | "wallet" | "guard" | "contract";
      person?: Person;
      guard?: GuardView;
      holderName?: string;
      looseEnd?: LooseEnd;
      roles: boolean;
    };

export async function lookUp(client: PublicClient, address: Address): Promise<Subject> {
  const person = await readPerson(client, address);
  if (person.kind !== "contract") return { kind: "wallet", person };
  if (await isGuard(client, address)) return { kind: "guard", guard: await readGuard(client, address) };

  const [source, { owner }, looseEnd, roles] = await Promise.all([
    sourceOf(address).catch(() => undefined),
    readOwner(client, address),
    readLooseEnd(client, address),
    handsOutRoles(client, address),
  ]);
  const base = { kind: "contract", address, source, owner, looseEnd, roles } as const;
  if (owner === undefined) return { ...base, holder: "none" };
  if (owner === zeroAddress) return { ...base, holder: "nobody" };
  const holder = await readPerson(client, owner);
  if (holder.kind !== "contract") return { ...base, holder: "wallet", person: holder };
  if (await isGuard(client, owner)) return { ...base, holder: "guard", guard: await readGuard(client, owner) };
  return { ...base, holder: "contract", holderName: await nameOf(owner) };
}

export interface Reading {
  title: string;
  /** Name and value of every argument, ready to print. */
  args: { name: string; value: string }[];
}

const show = (value: unknown): string =>
  typeof value === "string" ? value : JSON.stringify(value, (_, v) => (typeof v === "bigint" ? v.toString() : v));

/** What a call will do, in the names the contract's own source uses. */
export async function describe(client: PublicClient, call: Call): Promise<Reading> {
  const source = (await isGuard(client, call.target)) ? { name: "Guard", abi: guardAbi } : await sourceOf(call.target).catch(() => null);
  if (source) {
    try {
      const { functionName, args = [] } = decodeFunctionData({ abi: source.abi, data: call.data });
      const item = source.abi.find((f) => f.type === "function" && f.name === functionName && f.inputs.length === args.length);
      const inputs = item?.type === "function" ? item.inputs : [];
      return {
        title: functionName,
        args: args.map((value, i) => ({ name: inputs[i]?.name?.replace(/^_+|_+$/g, "") || `value ${i + 1}`, value: show(value) })),
      };
    } catch {
      // a function the published source does not have
    }
  }
  if (call.data === "0x") return { title: "Send QMS", args: [] };
  return { title: `Function ${call.data.slice(0, 10)}`, args: [{ name: "data", value: call.data }] };
}
