import { scryptAsync } from "@noble/hashes/scrypt.js";
import { type Address, type Hex, bytesToHex, hexToBytes } from "viem";

/** `next` is there between sealing a move to new words and finishing it seven days later. */
export interface Secrets {
  seed: Uint8Array;
  next?: Uint8Array;
}

interface Box {
  version: 1;
  salt: Hex;
  iv: Hex;
  data: Hex;
}

const slot = (account: Address) => `counterseal:${account.toLowerCase()}`;
const random = (length: number) => crypto.getRandomValues(new Uint8Array(length));

async function cipherKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const raw = await scryptAsync(password.normalize("NFKC"), salt, { N: 2 ** 17, r: 8, p: 1, dkLen: 32 });
  return crypto.subtle.importKey("raw", raw as BufferSource, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export const hasVault = (account: Address) => localStorage.getItem(slot(account)) !== null;

export async function lockAway(account: Address, secrets: Secrets, password: string): Promise<void> {
  const [salt, iv] = [random(16), random(12)];
  const plain = new Uint8Array(secrets.next ? 64 : 32);
  plain.set(secrets.seed);
  if (secrets.next) plain.set(secrets.next, 32);
  const key = await cipherKey(password, salt);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain));
  const box: Box = { version: 1, salt: bytesToHex(salt), iv: bytesToHex(iv), data: bytesToHex(data) };
  localStorage.setItem(slot(account), JSON.stringify(box));
}

export async function unlock(account: Address, password: string): Promise<Secrets> {
  const text = localStorage.getItem(slot(account));
  if (!text) throw new Error("This browser does not have the key. Bring it back with your 24 words.");
  const box = JSON.parse(text) as Box;
  const key = await cipherKey(password, hexToBytes(box.salt));
  let plain: Uint8Array;
  try {
    const iv = hexToBytes(box.iv) as BufferSource;
    plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, hexToBytes(box.data) as BufferSource));
  } catch {
    throw new Error("That password does not open the key. If it is lost, your 24 words bring the key back under “My key”.");
  }
  return { seed: plain.slice(0, 32), next: plain.length === 64 ? plain.slice(32) : undefined };
}
