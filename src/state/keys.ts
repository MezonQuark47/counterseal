import type { Address } from "viem";
import { client } from "../chain/client.ts";
import { type SecondKey, secondKey } from "../chain/keys.ts";
import { readEntry } from "../chain/registry.ts";
import { type Secrets, hasVault, lockAway, unlock } from "../chain/vault.ts";
import { store } from "./store.ts";

interface OpenKey extends Secrets {
  key: SecondKey;
}

/** Keys that are unlocked right now. They live in memory only and are gone when the tab closes. */
const open = store<Record<Address, OpenKey>>({});
const vaults = store(0); // bumped when a vault is written, so that pages notice

export type KeyState = "none" | "locked" | "open";

export function useKey(account: Address | undefined): { state: KeyState; open?: OpenKey } {
  const all = open.use();
  vaults.use();
  if (!account || !hasVault(account)) return { state: "none" };
  return all[account] ? { state: "open", open: all[account] } : { state: "locked" };
}

export function openKey(account: Address): OpenKey {
  const it = open.get()[account];
  if (!it) throw new Error("Unlock your second key first.");
  return it;
}

export async function saveKey(account: Address, secrets: Secrets, password: string): Promise<void> {
  await lockAway(account, secrets, password);
  open.set({ ...open.get(), [account]: { ...secrets, key: secondKey(secrets.seed, account) } });
  vaults.set(vaults.get() + 1);
}

export async function unlockKey(account: Address, password: string): Promise<void> {
  const secrets = await unlock(account, password);
  let key = secondKey(secrets.seed, account);
  if (secrets.next) {
    // the move to new words may have been finished elsewhere, or in a tab that was closed too early
    const next = secondKey(secrets.next, account);
    const entry = await readEntry(client, account);
    if (entry?.commitment === next.commitment) return saveKey(account, { seed: secrets.next }, password);
  }
  key = secondKey(secrets.seed, account);
  open.set({ ...open.get(), [account]: { ...secrets, key } });
}

export function lockKey(account: Address) {
  const { [account]: _, ...rest } = open.get();
  open.set(rest);
}
