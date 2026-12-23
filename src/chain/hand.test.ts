import type { Hex } from "viem";
import { expect, test } from "vitest";
import { type Parcel, pack, unpack } from "./hand.ts";

const guard = "0xB2E470bdca75b9FF3F7b8C7391829560b1B574D5";
const target = "0x0baEf127D21BEDBA3abd8e6BFe15C00461709f4e";
const by = {
  member: "0x099108325C83978ABc37f4B29ec6223Eb058b7A4",
  wallet: `0x${"a1".repeat(65)}`,
  key: `0x${"0c".repeat(2420)}`,
} as const;
const id: Hex = `0x${"5e".repeat(32)}`;
const letters: Parcel[] = [
  { guard, by, vote: { what: "approve", id } },
  { guard, by, vote: { what: "withdraw", id } },
  { guard, by, vote: { what: "propose", salt: id, calls: [{ target, value: 10n ** 21n, data: "0x8456cb59" }, { target, value: 0n, data: "0x" }] } },
];

test.each(letters)("a letter to $vote.what arrives as it was sent", (letter) => {
  const link = pack(letter);
  expect(link).toMatch(/^[\w-]+$/);
  expect(link.length).toBeLessThan(4000);
  expect(unpack(link)).toEqual(letter);
});

test("a link that was cut or changed is refused", () => {
  const link = pack(letters[0]!);
  for (const bad of ["", "abc", link.slice(0, -4), link.slice(0, 900), `${link}AAAA`, `_${link.slice(1)}`]) {
    expect(() => unpack(bad)).toThrow("damaged");
  }
  expect(() => unpack(pack(letters[2]!).slice(0, -40))).toThrow("damaged");
});
