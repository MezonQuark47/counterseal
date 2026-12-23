import type { Abi, Hex, TransactionReceipt } from "viem";
import { walletClient, onQms, switchToQms } from "../state/wallet.ts";
import { client } from "./client.ts";

export interface ContractCall {
  address: Hex;
  abi: Abi | readonly unknown[];
  functionName: string;
  args: readonly unknown[];
}

export type Say = (what: string) => void;

/** Tries the call first, so that a refusal shows up as a sentence and not as a failed transaction. */
export async function send(call: ContractCall, say: Say): Promise<TransactionReceipt> {
  if (!onQms()) {
    say("Switch your wallet to QMS testnet");
    await switchToQms();
  }
  const wallet = walletClient();
  const request = { ...(call as ContractCall & { abi: Abi }), account: wallet.account };
  say("Checking");
  await client.simulateContract(request);
  const gas = await client.estimateContractGas(request);
  say("Confirm it in your wallet");
  const hash = await wallet.writeContract({ ...request, gas: (gas * 11n) / 10n });
  say("Waiting for the next block");
  const receipt = await client.waitForTransactionReceipt({ hash, timeout: 180_000 });
  if (receipt.status !== "success") throw new Error("The transaction failed on the chain. Nothing changed.");
  return receipt;
}
