import { expect, test } from "vitest";
import { type Deed, OURS, usersOf } from "./usage.ts";

const now = 1_800_000_000;
const ann = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const ben = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const deed = (account: Deed["account"], daysAgo: number): Deed => ({ account, what: "", time: now - daysAgo * 86_400, tx: "0x" });

test("an address counts once, for 30 days, and ours never do", () => {
  expect(usersOf([deed(ann, 1), deed(ann, 2), deed(ben, 29), deed(OURS[0]!, 1), deed(OURS[1]!, 1)], now)).toBe(2);
  expect(usersOf([deed(ann, 31), deed(ben, 0)], now)).toBe(1);
  expect(usersOf([], now)).toBe(0);
});
