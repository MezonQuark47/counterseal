// A throwaway QMS on this computer with everything deployed, and the site running against it.
// With --fork it starts as a copy of the real testnet, so that its contracts can be looked at too.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createPublicClient, createTestClient, createWalletClient, http } from "viem";
import { generatePrivateKey, mnemonicToAccount } from "viem/accounts";
import type { PublicClient } from "viem";
import { qmsTestnet } from "../src/chain/chain.ts";
import { newWords } from "../src/chain/keys.ts";
import { setUp } from "./canary.ts";
import { deploy } from "./deploy.ts";
import { plan } from "./plan.ts";

const port = 8598;
const url = `http://127.0.0.1:${port}`;
const windows = process.platform === "win32";
const anvil = createRequire(import.meta.url).resolve(
  `../contracts/node_modules/@foundry-rs/anvil-${process.platform}-${process.arch === "x64" ? "amd64" : "arm64"}/bin/anvil${windows ? ".exe" : ""}`,
);
const fork = process.argv.includes("--fork") ? ["--fork-url", qmsTestnet.rpcUrls.default.http[0]] : [];
const node = spawn(anvil, ["--port", `${port}`, "--chain-id", `${qmsTestnet.id}`, "--gas-limit", "36000000", "--hardfork", "prague", "--block-time", "2", "--silent", ...fork]);
process.on("exit", () => node.kill());

const transport = http(url, { retryCount: 20, retryDelay: 200 });
const client = createPublicClient({ chain: qmsTestnet, transport, pollingInterval: 300 }) as PublicClient;
const account = mnemonicToAccount("test test test test test test test test test test test junk", { addressIndex: 9 });
const payer = createWalletClient({ account, chain: qmsTestnet, transport });
await deploy(plan(), client, payer);

// the site reads through Multicall3, which the real chain has
const { address } = qmsTestnet.contracts.multicall3;
const bytecode = await createPublicClient({ chain: qmsTestnet, transport: http() }).getCode({ address });
if (bytecode) await createTestClient({ chain: qmsTestnet, transport, mode: "anvil" }).setCode({ address, bytecode });

const canary = await setUp(client, payer, { walletKey: generatePrivateKey(), words: newWords() }, transport);
writeFileSync(new URL("../src/chain/canary.local.json", import.meta.url), `${JSON.stringify(canary, null, 2)}\n`);

const vite = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--port", "5174", "--strictPort"], {
  stdio: "inherit",
  env: { ...process.env, VITE_RPC_URL: url },
});
vite.on("exit", (code) => process.exit(code ?? 0));
process.on("SIGINT", () => vite.kill());
