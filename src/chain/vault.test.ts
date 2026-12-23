import { beforeAll, expect, test } from "vitest";
import { hasVault, lockAway, unlock } from "./vault.ts";

const account = "0x5EA1eF3141b6F1D3310fA8368E34Dccb86525BA4";
const kept = new Map<string, string>();

beforeAll(() => {
  Object.assign(globalThis, {
    localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) },
  });
});

test("what goes in comes out, only with the password", async () => {
  const seed = new Uint8Array(32).fill(7);
  const next = new Uint8Array(32).fill(9);
  expect(hasVault(account)).toBe(false);

  await lockAway(account, { seed }, "correct horse");
  expect(await unlock(account, "correct horse")).toEqual({ seed, next: undefined });
  await expect(unlock(account, "wrong horse")).rejects.toThrow("password");
  expect([...kept.values()].join()).not.toContain("0707070707");

  await lockAway(account, { seed, next }, "correct horse");
  expect(await unlock(account, "correct horse")).toEqual({ seed, next });
}, 30_000);
