// Deploys whatever is missing. Usage: node scripts/deploy.ts [--dry]
// Reads the sender's key from DEPLOYER_KEY and the node from RPC_URL.
import { writeFileSync } from "node:fs";
import { type Account, type Chain, type Hex, type PublicClient, type Transport, type WalletClient, concatHex } from "viem";
import { http, createPublicClient, createWalletClient, formatEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { qmsTestnet } from "../src/chain/chain.ts";
import { CREATE2_DEPLOYER, type Step, plan } from "./plan.ts";

export async function deploy(
  steps: Step[],
  client: PublicClient,
  wallet: WalletClient<Transport, Chain, Account>,
  log: (line: string) => void = console.log,
) {
  for (const step of steps) {
    if (await client.getCode({ address: step.address })) {
      log(`${step.name.padEnd(20)} ${step.address}  already there`);
      continue;
    }
    const hash = await wallet.sendTransaction({ to: CREATE2_DEPLOYER, data: concatHex([step.salt, step.initCode]) });
    const receipt = await client.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success" || !(await client.getCode({ address: step.address }))) {
      throw new Error(`${step.name} did not deploy: ${hash}`);
    }
    log(`${step.name.padEnd(20)} ${step.address}  ${receipt.gasUsed.toLocaleString("en")} gas`);
  }
}

export const addressesOf = (steps: Step[]) => {
  const at = (name: string) => steps.find((step) => step.name === name)?.address;
  return {
    registry: at("PQRecoveryRegistry"),
    verifier: at("MLDSA44Verifier"),
    keyring: at("Keyring"),
    guardFactory: at("GuardFactory"),
    practiceFactory: at("PracticeFactory"),
  };
};

if (import.meta.main) {
  const steps = plan();
  writeFileSync(
    new URL("../src/chain/contracts.json", import.meta.url),
    `${JSON.stringify(addressesOf(steps), null, 2)}\n`,
  );
  if (process.argv.includes("--dry")) {
    for (const step of steps) console.log(step.name.padEnd(20), step.address, `salt ${BigInt(step.salt)}`);
  } else {
    const key = process.env.DEPLOYER_KEY as Hex | undefined;
    if (!key) throw new Error("Set DEPLOYER_KEY");
    const transport = http(process.env.RPC_URL);
    const client = createPublicClient({ chain: qmsTestnet, transport }) as PublicClient;
    const account = privateKeyToAccount(key);
    console.log(`${account.address} has ${formatEther(await client.getBalance(account))} QMS`);
    await deploy(steps, client, createWalletClient({ account, chain: qmsTestnet, transport }));
  }
}
