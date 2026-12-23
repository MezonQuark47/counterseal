import { ml_dsa44 } from "@noble/post-quantum/ml-dsa.js";
import { hexToBytes, sha256 } from "viem";
import { expect, test } from "vitest";
import { newWords, rotationHash, rotationSecret, secondKey, wordsToSeed } from "./keys.ts";

// Test cases printed in the text of draft ERC-8543.
const words =
  "hamster diagram private dutch cause delay private meat slide toddler razor book happy fancy gospel tennis maple dilemma loan word shrug inflict delay length";
const account = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const registry = "0x0000000000002128fD14004c9f5EA831e93f2022";

test("24 words give the key, commitment and secret the draft expects", () => {
  const seed = wordsToSeed(words);
  const key = secondKey(seed, account);
  expect(sha256(key.publicKey)).toBe("0x684431a8574eedb0808095a1783caa1c44a6b4db41aa466a55a3ac43302995a8");
  expect(key.commitment).toBe("0xc251c642014d96a4e928a3df1daa6fe84bb3809946e8356133303f16876a270e");
  const secret = rotationSecret(seed, 1, account, 0);
  expect(secret).toBe("0x65dc925a47735651a83ecad741612d4dee4988489c8588047191bc695fcd4558");
  expect(rotationHash(1, registry, account, secret)).toBe(
    "0x2806ebe5525632616a296ea98737df76ed1e1a0bdcef0b3fa71fb6b7d49a3c4e",
  );
});

test("a signature checks out against the public key", () => {
  const key = secondKey(wordsToSeed(words), account);
  const hash = `0x${"ab".repeat(32)}` as const;
  expect(ml_dsa44.verify(hexToBytes(key.sign(hash)), hexToBytes(hash), hexToBytes(key.publicKey))).toBe(true);
});

test("words survive untidy typing, and mistakes are refused", () => {
  const fresh = newWords();
  expect(fresh.split(" ")).toHaveLength(24);
  expect(wordsToSeed(`  ${fresh.toUpperCase().replaceAll(" ", "\n ")} `)).toEqual(wordsToSeed(fresh));
  expect(() => wordsToSeed(words.replace("hamster", "hammer"))).toThrow();
  expect(() => wordsToSeed(words.split(" ").slice(1).join(" "))).toThrow();
});

test("each address gets its own key", () => {
  const seed = wordsToSeed(words);
  expect(secondKey(seed, account).commitment).not.toBe(secondKey(seed, registry).commitment);
});
