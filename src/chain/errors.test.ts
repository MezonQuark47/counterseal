import { BaseError, ContractFunctionRevertedError, HttpRequestError, RpcRequestError, WaitForTransactionReceiptTimeoutError } from "viem";
import { expect, test } from "vitest";
import { guardAbi } from "./abi.ts";
import { explain, orElse, unanswered } from "./errors.ts";

const url = "https://rpc.testnet.qms.finance";
const wrap = (cause: Error) => new BaseError("Something about a contract", { cause });
const down = wrap(new HttpRequestError({ url, status: 502 }));
const busy = wrap(new RpcRequestError({ url, body: {}, error: { code: -32000, message: "request timeout" } }));
const stopped = wrap(new RpcRequestError({ url, body: {}, error: { code: -32003, message: "EVM error: InvalidFEOpcode" } }));
const refused = wrap(new ContractFunctionRevertedError({ abi: guardAbi, functionName: "execute", message: "NotApproved" }));

test("a node that fails is not an answer", () => {
  expect([down, busy, stopped, refused, new Error("x")].map(unanswered)).toEqual([true, true, false, false, false]);
  expect(explain(busy)).toBe("QMS testnet does not answer right now. Try again in a moment.");
  expect(() => orElse(false)(down)).toThrow();
  expect(orElse(false)(refused)).toBe(false);
  expect(orElse(false)(stopped)).toBe(false);
  expect(explain(stopped)).toBe("The contract refused this.");
});

test("what wallets throw becomes a sentence", () => {
  expect(explain({ code: 4001, message: "User rejected the request." })).toBe("You said no in your wallet. Nothing was sent.");
  expect(explain({ code: -32002, message: "Already pending" })).toContain("Open it and answer there");
  expect(explain({ code: -32601, message: "Custom networks are not supported." })).toBe("Custom networks are not supported.");
  expect(explain(undefined)).toBe("That did not work. Try again.");
});

test("a transaction that is still waiting is not reported as a dead network", () => {
  expect(explain(new WaitForTransactionReceiptTimeoutError({ hash: `0x${"11".repeat(32)}` }))).toContain("before you try again");
});
