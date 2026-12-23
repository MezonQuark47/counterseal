import { type Address, type Hex, defineChain } from "viem";
import contracts from "./contracts.json" with { type: "json" };

export const qmsTestnet = defineChain({
  id: 19480,
  name: "QMS Testnet",
  nativeCurrency: { name: "QMS", symbol: "QMS", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.testnet.qms.finance"] } },
  blockExplorers: { default: { name: "QMSScan", url: "https://testnet.qmsscan.io" } },
  contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } },
  testnet: true,
});

export const FAUCET = "https://faucet.testnet.qms.finance";

/** The same on every chain, because each address follows from the contract's code. */
export const deployed = contracts as Record<
  "registry" | "verifier" | "keyring" | "guardFactory" | "practiceFactory",
  Address
>;

/** The contract on the front page that anybody may try to take. */
export interface Canary {
  contract: Address;
  guard: Address;
  wallet: Address;
  walletKey: Hex;
  /** Transactions the wallet had sent when its key was published. */
  sent: number;
  since: number;
}
