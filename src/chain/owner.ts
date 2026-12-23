// Who has the last word over a contract: its owner, and behind a proxy also whoever can replace the code.
import { type Address, type PublicClient, getAddress, hexToBigInt, keccak256, parseAbi, stringToBytes, toHex, zeroAddress } from "viem";
import { guardFactoryAbi } from "./abi.ts";
import { deployed } from "./chain.ts";
import { orElse } from "./errors.ts";
import { accountKind } from "./registry.ts";

const abi = parseAbi([
  "function owner() view returns (address)",
  "function pendingOwner() view returns (address)",
  "function supportsInterface(bytes4 id) view returns (bool)",
]);

export interface Ownership {
  owner?: Address;
  pendingOwner?: Address;
  /** The contract has a second step, so a handover has to be accepted. */
  twoSteps: boolean;
}

export async function readOwner(client: PublicClient, address: Address): Promise<Ownership> {
  const ask = (functionName: "owner" | "pendingOwner") => client.readContract({ address, abi, functionName }).catch(orElse(undefined));
  const [owner, pending] = await Promise.all([ask("owner"), ask("pendingOwner")]);
  return { owner, pendingOwner: pending === zeroAddress ? undefined : pending, twoSteps: pending !== undefined };
}

export const isGuard = (client: PublicClient, address: Address): Promise<boolean> =>
  client.readContract({ address: deployed.guardFactory, abi: guardFactoryAbi, functionName: "isGuard", args: [address] });

/** Rights given out one by one, as in OpenZeppelin's AccessControl. An owner() says nothing about those. */
export const handsOutRoles = (client: PublicClient, address: Address): Promise<boolean> =>
  client.readContract({ address, abi, functionName: "supportsInterface", args: ["0x7965db0b"] }).catch(orElse(false));

// ------------------------------------------------------------------ proxies, as laid down in ERC-1967

const slot = (name: string) => toHex(hexToBigInt(keccak256(stringToBytes(`eip1967.proxy.${name}`))) - 1n, { size: 32 });

async function readSlot(client: PublicClient, address: Address, name: string): Promise<Address | undefined> {
  const word = await client.getStorageAt({ address, slot: slot(name) });
  return word && word !== "0x" && BigInt(word) !== 0n ? getAddress(`0x${word.slice(-40)}`) : undefined;
}

export const codeBehind = (client: PublicClient, address: Address) => readSlot(client, address, "implementation");

/** Somebody other than a guard who can replace the code behind a proxy, whatever its owner() says. */
export interface LooseEnd {
  address: Address;
  kind: "wallet" | "contract";
  /** The admin contract or beacon that answers to them, if there is one in between. */
  through?: Address;
}

export async function readLooseEnd(client: PublicClient, address: Address): Promise<LooseEnd | undefined> {
  const slots = await Promise.all([readSlot(client, address, "admin"), readSlot(client, address, "beacon")]);
  const admin = slots.find((found) => found);
  if (!admin) return undefined;
  const { owner } = await readOwner(client, admin);
  const holder = owner ?? admin;
  if (holder === zeroAddress || (await isGuard(client, holder))) return undefined;
  const kind = (await accountKind(client, holder)) === "contract" ? "contract" : "wallet";
  return { address: holder, kind, through: owner && admin };
}
