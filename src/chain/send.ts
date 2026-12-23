import type { Abi, Hex, ReplacementReason, TransactionReceipt, TypedDataDefinition } from "viem";
import { connection, onQms, switchToQms, walletClient } from "../state/wallet.ts";
import { client } from "./client.ts";

export interface ContractCall {
  address: Hex;
  abi: Abi | readonly unknown[];
  functionName: string;
  args: readonly unknown[];
}

export type Say = (what: string) => void;

/** The wallet, on QMS and with the account the page was opened for. */
async function readyWallet(say: Say) {
  const { account } = connection.get();
  if (!onQms()) {
    say("Switch your wallet to QMS testnet");
    await switchToQms();
  }
  if (connection.get().account !== account) throw new Error("Your wallet has changed to another account. Try again.");
  return walletClient();
}

/** A signature that costs nothing. Wallets only sign for the network they are on. */
export async function sign(data: TypedDataDefinition, say: Say): Promise<Hex> {
  const wallet = await readyWallet(say);
  say("Sign it in your wallet");
  return wallet.signTypedData(data);
}

/** Tries the call first, so that a refusal shows up as a sentence and not as a failed transaction. */
export async function send(call: ContractCall, say: Say): Promise<TransactionReceipt> {
  const wallet = await readyWallet(say);
  const request = { ...(call as ContractCall & { abi: Abi }), account: wallet.account };
  say("Checking");
  await client.simulateContract(request);
  const gas = await client.estimateContractGas(request);
  say("Confirm it in your wallet");
  const hash = await wallet.writeContract({ ...request, gas: (gas * 11n) / 10n });
  say("Waiting for the next block");
  const replaced: ReplacementReason[] = [];
  const receipt = await client.waitForTransactionReceipt({ hash, timeout: 180_000, onReplaced: ({ reason }) => replaced.push(reason) });
  // the receipt is then the one of the transaction that took its place; paying more for the same one is fine
  if (replaced.some((reason) => reason !== "repriced")) throw new Error("This was cancelled in your wallet. Nothing changed.");
  if (receipt.status !== "success") throw new Error("The transaction failed on the chain. Nothing changed.");
  return receipt;
}
