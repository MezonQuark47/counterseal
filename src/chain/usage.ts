// Who used these contracts. They keep no count of their own, so this goes through the events the block explorer has indexed.
import { type AbiEvent, type Address, type Hex, getAddress, sliceHex, toEventSelector } from "viem";
import { guardAbi, guardFactoryAbi, keyringAbi, practiceFactoryAbi, registryAbi } from "./abi.ts";
import { deployed, qmsTestnet } from "./chain.ts";

export interface Deed {
  account: Address;
  what: string;
  time: number;
  tx: Hex;
}

interface Log {
  address: Address;
  topics: (Hex | null)[];
  blockNumber: Hex;
  logIndex: Hex;
  timeStamp: Hex;
  transactionHash: Hex;
}

/** The wallets we test with. One of them belongs to the contract on the front page, and everybody has its key. */
export const OURS: readonly Address[] = ["0x099108325C83978ABc37f4B29ec6223Eb058b7A4", "0xAB02A852a8B131b2D4061D74F1029cFD8dbf36c0"];

const event = (abi: readonly { type: string; name?: string }[], name: string) =>
  toEventSelector(abi.find((item) => item.type === "event" && item.name === name) as AbiEvent);

const REGISTERED = event(registryAbi, "Registered");

/** `who` is the topic with the address of the person. */
const kinds: { event: Hex; at?: Address; who: number; what: string }[] = [
  { event: REGISTERED, at: deployed.registry, who: 1, what: "named a second key" },
  { event: event(keyringAbi, "Activated"), at: deployed.keyring, who: 1, what: "put the key to use" },
  { event: event(practiceFactoryAbi, "PracticeCreated"), at: deployed.practiceFactory, who: 2, what: "made a practice contract" },
  { event: event(guardFactoryAbi, "GuardCreated"), at: deployed.guardFactory, who: 2, what: "made a guard" },
  { event: event(guardAbi, "Approved"), who: 2, what: "approved an action" },
];

/** The explorer hands out 1,000 at a time. */
async function logsOf(topic0: Hex, address?: Address): Promise<Log[]> {
  const found = new Map<string, Log>();
  for (let from = 0; ; ) {
    const query = new URLSearchParams({ module: "logs", action: "getLogs", fromBlock: `${from}`, toBlock: "latest", topic0, ...(address && { address }) });
    const answer = await fetch(`${qmsTestnet.blockExplorers.default.url}/api?${query}`);
    const { result } = (await answer.json().catch(() => ({}))) as { result?: Log[] };
    if (!answer.ok || !Array.isArray(result)) throw new Error("The block explorer is busy. Try again in a minute.");
    for (const log of result) found.set(`${log.blockNumber}:${log.logIndex}`, log);
    const last = Number(result.at(-1)?.blockNumber ?? 0);
    if (result.length < 1000 || last === from) return [...found.values()];
    from = last;
  }
}

export const registrations = async () => (await logsOf(REGISTERED, deployed.registry)).length;

/** Everything people did, newest first. `guards` are the ones our factory made: others may use the same event. */
export async function readDeeds(guards: readonly Address[]): Promise<Deed[]> {
  const known = new Set(guards.map((guard) => guard.toLowerCase()));
  const all = await Promise.all(
    kinds.map(async ({ event, at, who, what }) =>
      (await logsOf(event, at))
        .filter((log) => at || known.has(log.address.toLowerCase()))
        .map((log) => ({ account: getAddress(sliceHex(log.topics[who]!, 12)), what, time: Number(log.timeStamp), tx: log.transactionHash })),
    ),
  );
  return all.flat().sort((a, b) => b.time - a.time);
}

/** Addresses that did something in the 30 days before `now`. Each counts once, and ours do not. */
export const usersOf = (deeds: Deed[], now: number) =>
  new Set(deeds.filter((deed) => deed.time > now - 30 * 86_400 && !OURS.includes(deed.account)).map((deed) => deed.account)).size;
