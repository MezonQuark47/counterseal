import { type PublicClient, createPublicClient, http } from "viem";
import { qmsTestnet } from "./chain.ts";

/** Set VITE_RPC_URL to work against a local chain. */
export const rpcUrl: string = import.meta.env.VITE_RPC_URL ?? qmsTestnet.rpcUrls.default.http[0];

export const client = createPublicClient({
  chain: qmsTestnet,
  transport: http(rpcUrl, { batch: true }),
  batch: { multicall: { wait: 16 } },
  pollingInterval: 2_000,
}) as PublicClient;
