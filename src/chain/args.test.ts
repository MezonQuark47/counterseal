import { expect, test } from "vitest";
import { parseArg, parseFunction, readAddress, signature } from "./args.ts";

const p = (type: string, name = "x", components?: unknown) => ({ type, name, components }) as never;

test("plain values", () => {
  expect(parseArg(p("uint256"), " 12 ")).toBe(12n);
  expect(parseArg(p("int8"), "-128")).toBe(-128n);
  expect(parseArg(p("bool"), "yes")).toBe(true);
  expect(parseArg(p("string"), " kept as is ")).toBe(" kept as is ");
  expect(parseArg(p("address"), "0x5ea1ef3141b6f1d3310fa8368e34dccb86525ba4")).toBe(
    "0x5EA1eF3141b6F1D3310fA8368E34Dccb86525BA4",
  );
  expect(parseArg(p("bytes4"), "0x12345678")).toBe("0x12345678");
});

test("refuses what would not fit", () => {
  expect(() => parseArg(p("uint8", "fee"), "256")).toThrow("fee does not fit in uint8");
  expect(() => parseArg(p("uint256"), "1.5")).toThrow("whole number");
  expect(() => parseArg(p("uint256"), "-1")).toThrow("does not fit");
  expect(() => parseArg(p("address"), "0x12")).toThrow("40 more characters");
  expect(() => parseArg(p("bytes4"), "0x12")).toThrow("4 bytes");
});

test("notices a typo in an address", () => {
  const address = "0x099108325C83978ABc37f4B29ec6223Eb058b7A4";
  expect(readAddress(` ${address} `)).toEqual({ address });
  expect(readAddress(address.toLowerCase())).toEqual({ address });
  expect(readAddress("")).toEqual({});
  expect(readAddress(address.replace("b7A4", "b7A5")).problem).toContain("typo");
  expect(() => parseArg(p("address"), address.replace("0x09", "0x08"))).toThrow("typo");
});

test("lists and tuples, without losing digits", () => {
  expect(parseArg(p("uint256[]"), "[1, 115792089237316195423570985008687907853269984665640564039457584007913129639935]")).toEqual([
    1n,
    2n ** 256n - 1n,
  ]);
  const parts = [
    { name: "to", type: "address" },
    { name: "amounts", type: "uint8[2]" },
  ];
  expect(parseArg(p("tuple", "x", parts), '{"to":"0x5ea1ef3141b6f1d3310fa8368e34dccb86525ba4","amounts":[1,2]}')).toEqual({
    to: "0x5EA1eF3141b6F1D3310fA8368E34Dccb86525BA4",
    amounts: [1n, 2n],
  });
  expect(() => parseArg(p("uint8[2]"), "[1]")).toThrow("2 items");
});

test("functions written by hand", () => {
  const read = (text: string) => {
    const item = parseFunction(text);
    return item && signature(item);
  };
  expect(read("pause()")).toBe("pause()");
  expect(read("function setFee(uint fee) external;")).toBe("setFee(uint256)");
  expect(read(" upgradeAndCall(address proxy, address implementation, bytes data) payable")).toBe("upgradeAndCall(address,address,bytes)");
  expect(parseFunction("deposit() payable")?.stateMutability).toBe("payable");
  expect(read("setFee")).toBeUndefined();
  expect(read("setFee(uint257 fee)")).toBeUndefined();
  expect(read("")).toBeUndefined();
});
