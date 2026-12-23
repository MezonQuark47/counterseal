// Sets up the contract on the front page that anybody may try to take. The key of its owner's wallet is published on
// purpose, once the wallet is empty. Its second key stays in .secrets, which git ignores.
// Usage: DEPLOYER_KEY=0x… node scripts/canary.ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import {
  type Account,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
  type Transport,
  type WalletClient,
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  hashTypedData,
  http,
  keccak256,
  parseEther,
  toBytes,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { guardFactoryAbi, practiceAbi, practiceFactoryAbi } from "../src/chain/abi.ts";
import { type Canary, deployed, qmsTestnet } from "../src/chain/chain.ts";
import * as guards from "../src/chain/guard.ts";
import { newWords, secondKey, wordsToSeed } from "../src/chain/keys.ts";
import { registerCall } from "../src/chain/registry.ts";

const chainId = qmsTestnet.id;
const WAIT = 600;

export async function setUp(
  client: PublicClient,
  payer: WalletClient<Transport, Chain, Account>,
  secrets: { walletKey: Hex; words: string },
  transport: Transport,
): Promise<Canary> {
  const account = privateKeyToAccount(secrets.walletKey);
  const wallet = createWalletClient({ account, chain: qmsTestnet, transport });
  const seed = wordsToSeed(secrets.words);
  const key = secondKey(seed, account.address);
  const mined = async (hash: Hex) => {
    const receipt = await client.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`Reverted: ${hash}`);
  };
  const send = async (call: { address: Address; functionName: string; [rest: string]: unknown }) => {
    const { request } = await client.simulateContract({ ...call, account } as never);
    await mined(await wallet.writeContract(request as never));
    console.log(`  ${call.functionName}`);
  };
  const latest = async (address: Address, abi: typeof guardFactoryAbi | typeof practiceFactoryAbi) =>
    ((await client.readContract({ address, abi, functionName: "createdBy", args: [account.address] })) as Address[]).at(-1)!;

  await mined(await payer.sendTransaction({ to: account.address, value: parseEther("0.02") }));
  await send(registerCall(key, seed, chainId));
  await send({ address: deployed.practiceFactory, abi: practiceFactoryAbi, functionName: "create", args: [] });
  await send(guards.activateAndCreateCall(chainId, key, [account.address], 1, WAIT, keccak256(toBytes("canary"))));
  const contract = await latest(deployed.practiceFactory, practiceFactoryAbi);
  const guard = await latest(deployed.guardFactory, guardFactoryAbi);

  await send({ address: contract, abi: practiceAbi, functionName: "transferOwnership", args: [guard] });
  const adopt = await guards.adoptData(client, chainId, guard, contract, account.address);
  await send(guards.adoptCall(guard, contract, guards.signedBy(key, hashTypedData(adopt))));

  // the first thing the guard is asked for: a sentence only somebody with both keys could have put there
  const text = "Both keys wrote this. The wallet key alone could not.";
  const data = encodeFunctionData({ abi: practiceAbi, functionName: "setNotice", args: [text] });
  const calls = [{ target: contract, value: 0n, data }];
  const salt = keccak256(toBytes("first notice"));
  const vote = await guards.voteData(client, chainId, guard, guards.proposalId(calls, salt), account.address, true);
  await send(guards.proposeCall(guard, calls, salt, guards.signedBy(key, hashTypedData(vote))));

  // hand back what is left, so that the published wallet holds nothing worth a race
  const price = (await client.getGasPrice()) * 2n;
  const left = (await client.getBalance(account)) - 21_000n * price;
  if (left > 0n) await mined(await wallet.sendTransaction({ to: payer.account.address, value: left, gas: 21_000n, gasPrice: price }));

  const [sent, block] = await Promise.all([client.getTransactionCount(account), client.getBlock()]);
  return { contract, guard, wallet: account.address, walletKey: secrets.walletKey, sent, since: Number(block.timestamp) };
}

if (import.meta.main) {
  const payerKey = process.env.DEPLOYER_KEY as Hex | undefined;
  if (!payerKey) throw new Error("Set DEPLOYER_KEY");
  const kept = new URL("../.secrets/canary.json", import.meta.url);
  if (!existsSync(kept)) {
    mkdirSync(new URL("../.secrets", import.meta.url), { recursive: true });
    writeFileSync(kept, `${JSON.stringify({ walletKey: generatePrivateKey(), words: newWords() }, null, 2)}\n`);
  }
  const transport = http(process.env.RPC_URL);
  const client = createPublicClient({ chain: qmsTestnet, transport }) as PublicClient;
  const payer = createWalletClient({ account: privateKeyToAccount(payerKey), chain: qmsTestnet, transport });
  const canary = await setUp(client, payer, JSON.parse(readFileSync(kept, "utf8")), transport);
  writeFileSync(new URL("../src/chain/canary.json", import.meta.url), `${JSON.stringify(canary, null, 2)}\n`);
  console.log(canary.contract);
}
