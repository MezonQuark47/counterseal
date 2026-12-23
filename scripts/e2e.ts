// Plays the whole story on a throwaway local chain: the real contracts at their real addresses, real ML-DSA keys, and
// the same code the site uses.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import {
  type Abi,
  type Address,
  type Hex,
  type PublicClient,
  createPublicClient,
  createTestClient,
  createWalletClient,
  encodeAbiParameters,
  encodeFunctionData,
  hashTypedData,
  http,
  keccak256,
  parseAbi,
  parseAbiParameters,
  toBytes,
  toFunctionSelector,
} from "viem";
import { type PrivateKeyAccount, mnemonicToAccount } from "viem/accounts";
import { guardAbi, guardFactoryAbi, keyringAbi, practiceAbi, practiceFactoryAbi, registryAbi } from "../src/chain/abi.ts";
import { deployed, qmsTestnet } from "../src/chain/chain.ts";
import * as guards from "../src/chain/guard.ts";
import { ML_DSA_44, newWords, secondKey, wordsToSeed } from "../src/chain/keys.ts";
import { readLooseEnd, readOwner } from "../src/chain/owner.ts";
import {
  accountKind,
  moveToNewWords,
  readEntry,
  registerCall,
  registerForCall,
  registerTypedData,
} from "../src/chain/registry.ts";
import { deploy } from "./deploy.ts";
import { plan } from "./plan.ts";

const port = 8599;
const chain = qmsTestnet;
const anvil = createRequire(import.meta.url).resolve(
  `../contracts/node_modules/@foundry-rs/anvil-${process.platform}-${process.arch === "x64" ? "amd64" : "arm64"}/bin/anvil${process.platform === "win32" ? ".exe" : ""}`,
);
const node = spawn(anvil, ["--port", `${port}`, "--chain-id", `${chain.id}`, "--gas-limit", "36000000", "--hardfork", "prague", "--silent"]);
process.on("exit", () => node.kill());
process.on("uncaughtException", (error) => {
  console.error((error as { shortMessage?: string }).shortMessage ?? error);
  process.exit(1);
});

const transport = http(`http://127.0.0.1:${port}`);
const client = createPublicClient({ chain, transport, pollingInterval: 50 }) as PublicClient;
const cheat = createTestClient({ chain, transport, mode: "anvil" });
for (let i = 0; ; i++) {
  try {
    await client.getChainId();
    break;
  } catch (error) {
    if (i > 50) throw error;
    await new Promise((done) => setTimeout(done, 100));
  }
}

// anvil's own published test phrase
const person = (addressIndex: number) =>
  mnemonicToAccount("test test test test test test test test test test test junk", { addressIndex }) as unknown as PrivateKeyAccount;
const [ann, bob, stranger, thief] = [0, 1, 2, 3].map(person) as [
  PrivateKeyAccount,
  PrivateKeyAccount,
  PrivateKeyAccount,
  PrivateKeyAccount,
];
const walletOf = (account: PrivateKeyAccount) => createWalletClient({ account, chain, transport });

let checks = 0;
const ok = (what: string, yes: boolean) => {
  if (!yes) throw new Error(`Failed: ${what}`);
  checks++;
  console.log(`  ok  ${what}`);
};
const gas: Record<string, bigint> = {};

type AnyCall = any;
async function send(from: PrivateKeyAccount, call: AnyCall, name?: string) {
  const { request } = await client.simulateContract({ ...call, account: from });
  const receipt = await client.waitForTransactionReceipt({ hash: await walletOf(from).writeContract(request) });
  if (receipt.status !== "success") throw new Error(`${name ?? call.functionName} reverted`);
  if (name) gas[name] = receipt.gasUsed;
  return receipt;
}
async function refused(what: string, from: PrivateKeyAccount, call: AnyCall, error: string) {
  try {
    await client.simulateContract({ ...call, account: from });
  } catch (problem) {
    return ok(what, String(problem).includes(error) || String(problem).includes(toFunctionSelector(`${error}()`)));
  }
  ok(what, false);
}
const pass = async (seconds: number) => {
  await cheat.increaseTime({ seconds });
  await cheat.mine({ blocks: 1 });
};
const salt = (n: number) => keccak256(toBytes(`salt ${n}`));

console.log("Deploying");
await deploy(plan(), client, walletOf(stranger));
ok(
  "the registry is byte for byte the one on Ethereum",
  keccak256((await client.getCode({ address: deployed.registry }))!) ===
    "0x7f1f76240688d5064125d2a3601cd0e23e1296ca2703394140729d6929bbc59d",
);

console.log("Ann registers a second key");
const seed = wordsToSeed(newWords());
const key = secondKey(seed, ann.address);
ok("a wallet that never sent anything is told apart", (await accountKind(client, ann.address)) === "unused");
await send(ann, registerCall(key, seed, chain.id), "register");
const entry = await readEntry(client, ann.address);
ok("the entry holds her commitment", entry?.commitment === key.commitment && entry.keyAuthorized && entry.alg === ML_DSA_44);
ok("and she counts as in use now", (await accountKind(client, ann.address)) === "plain");

console.log("She hands a contract over");
await send(ann, { address: deployed.practiceFactory, abi: practiceFactoryAbi, functionName: "create", args: [] });
const [practice] = (await client.readContract({
  address: deployed.practiceFactory,
  abi: practiceFactoryAbi,
  functionName: "createdBy",
  args: [ann.address],
})) as [Address];
await send(ann, guards.activateAndCreateCall(chain.id, key, [ann.address], 1, 60, salt(1)), "activate key and create guard");
const [guard] = (await client.readContract({
  address: deployed.guardFactory,
  abi: guardFactoryAbi,
  functionName: "createdBy",
  args: [ann.address],
})) as [Address];
ok(
  "the key signs and the chain agrees, before anything is handed over",
  await client.readContract({
    address: deployed.keyring,
    abi: keyringAbi,
    functionName: "isSignedBy",
    args: [ann.address, salt(99), key.sign(salt(99))],
  }),
);
await send(ann, { address: practice, abi: practiceAbi, functionName: "transferOwnership", args: [guard] });
const adopt = await guards.adoptData(client, chain.id, guard, practice, ann.address);
await send(ann, guards.adoptCall(guard, practice, guards.signedBy(key, hashTypedData(adopt))), "adopt");
const ownerOf = (address: Address) => client.readContract({ address, abi: practiceAbi, functionName: "owner" });
ok("the guard owns it", (await ownerOf(practice)) === guard);

console.log("She changes something through the guard");
const notice = (text: string): guards.Call[] => [
  { target: practice, value: 0n, data: encodeFunctionData({ abi: practiceAbi, functionName: "setNotice", args: [text] }) },
];
const vote = async (id: Hex, approve = true) => guards.voteData(client, chain.id, guard, id, ann.address, approve);
const hello = guards.proposalId(notice("hello"), salt(2));
ok(
  "site and contract agree on the digest",
  hashTypedData(await vote(hello)) ===
    (await client.readContract({ address: guard, abi: guardAbi, functionName: "voteDigest", args: [hello, ann.address, true] })),
);
const spent = guards.signedBy(key, hashTypedData(await vote(hello)));
await send(ann, guards.proposeCall(guard, notice("hello"), salt(2), spent), "propose and approve");
await refused("it waits", ann, guards.executeCall(guard, hello), "TooEarly");
await pass(61);
await send(stranger, guards.executeCall(guard, hello), "run");
ok(
  "after the delay a stranger can run it",
  (await client.readContract({ address: practice, abi: practiceAbi, functionName: "notice" })) === "hello",
);

console.log("Then somebody breaks her wallet key");
const grab = { address: practice, abi: practiceAbi, functionName: "transferOwnership", args: [thief.address] };
await refused("the thief can't take the contract", ann, grab, "OwnableUnauthorizedAccount");
const thiefSeed = wordsToSeed(newWords());
const thiefKey = secondKey(thiefSeed, ann.address);
await send(ann, registerCall(thiefKey, thiefSeed, chain.id));
const after = await readEntry(client, ann.address);
ok("registering another key changes nothing, but shows", after?.commitment === key.commitment && after.contestedAt > 0);
const steal: guards.Call[] = [{ target: practice, value: 0n, data: encodeFunctionData({ abi: practiceAbi, functionName: "transferOwnership", args: [thief.address] }) }];
const stealId = guards.proposalId(steal, salt(3));
await refused(
  "an action signed with the thief's own second key is refused",
  ann,
  guards.proposeCall(guard, steal, salt(3), guards.signedBy(thiefKey, hashTypedData(await vote(stealId)))),
  "BadKeySignature",
);
await refused("so is one with a signature copied from the chain", ann, guards.proposeCall(guard, steal, salt(3), spent), "BadKeySignature");
await cheat.setBalance({ address: ann.address, value: 0n });
const farewell = guards.proposalId(notice("still mine"), salt(4));
const data = await vote(farewell);
const both = guards.signedBy(key, hashTypedData(data), await ann.signTypedData(data));
await send(stranger, guards.proposeCall(guard, notice("still mine"), salt(4), both), "propose, carried by somebody else");
await pass(61);
await send(stranger, guards.executeCall(guard, farewell));
ok(
  "with every coin gone she still runs her contract, and a stranger pays the gas",
  (await client.readContract({ address: practice, abi: practiceAbi, functionName: "notice" })) === "still mine",
);

console.log("She moves to new words");
const newSeed = wordsToSeed(newWords());
const newKey = secondKey(newSeed, ann.address);
const move = moveToNewWords(seed, newSeed, chain.id, ann.address, 0);
ok(
  "site and registry agree on the seal",
  move.seal ===
    (await client.readContract({ address: deployed.registry, abi: registryAbi, functionName: "sealOf", args: move.finish.args })),
);
await send(stranger, move.announce, "seal");
await pass(7 * 86400);
await send(stranger, move.finish, "rotate");
await send(stranger, guards.activateCall(chain.id, newKey), "activate key");
const lastId = guards.proposalId(notice("new words"), salt(5));
const lastData = await vote(lastId);
const lastWallet = await ann.signTypedData(lastData);
await refused("the old key is out", stranger, guards.proposeCall(guard, notice("new words"), salt(5), guards.signedBy(key, hashTypedData(lastData), lastWallet)), "BadKeySignature");
await send(stranger, guards.proposeCall(guard, notice("new words"), salt(5), guards.signedBy(newKey, hashTypedData(lastData), lastWallet)));
ok("the new key is in", true);

console.log("A proxy keeps a second way in");
await cheat.setBalance({ address: ann.address, value: 10n ** 18n });
const install = async (name: string, args: readonly unknown[] = []) => {
  const { abi, bytecode } = JSON.parse(readFileSync(new URL(`../contracts/out/${name}.sol/${name}.json`, import.meta.url), "utf8"));
  const hash = await walletOf(ann).deployContract({ abi: abi as Abi, bytecode: bytecode.object, args });
  return { address: (await client.waitForTransactionReceipt({ hash })).contractAddress!, abi: abi as Abi };
};
const ownable = parseAbi(["function transferOwnership(address newOwner)"]);
// OpenZeppelin insists on a first call, so it gets one that changes nothing
const proxy = await install("TransparentUpgradeableProxy", [practice, ann.address, toFunctionSelector("owner()")]);
const door = await readLooseEnd(client, proxy.address);
ok("the wallet behind its admin is found", door?.address === ann.address && door.kind === "wallet" && door.through !== undefined);
await send(ann, { address: door!.through!, abi: ownable, functionName: "transferOwnership", args: [guard] });
ok("and the way is closed once a guard owns the admin", (await readLooseEnd(client, proxy.address)) === undefined);
ok("a plain contract has none", (await readLooseEnd(client, practice)) === undefined && (await readOwner(client, practice)).twoSteps);

console.log("The example from the builders page");
const till = await install("Till");
await send(ann, { ...till, functionName: "deposit", value: 100n });
const slip = keccak256(
  encodeAbiParameters(parseAbiParameters("uint256, address, address, uint256, uint256"), [BigInt(chain.id), till.address, ann.address, 100n, 0n]),
);
await refused("it pays nothing without the second key", ann, { ...till, functionName: "withdraw", args: [100n, key.sign(slip)] }, "second key");
await send(ann, { ...till, functionName: "withdraw", args: [100n, newKey.sign(slip)] }, "withdraw from the example");
ok("and pays with it", (await client.getBalance({ address: till.address })) === 0n);

console.log("Bob's wallet runs delegated code");
await cheat.setCode({ address: bob.address, bytecode: `0xef0100${practice.slice(2).toLowerCase()}` });
ok("that is noticed", (await accountKind(client, bob.address)) === "delegated");
const bobSeed = wordsToSeed(newWords());
const bobKey = secondKey(bobSeed, bob.address);
const { timestamp } = await client.getBlock();
const typed = registerTypedData(bobKey, bobSeed, chain.id, Number(timestamp));
await send(stranger, registerForCall(typed, await bob.signTypedData(typed)), "register by signature");
ok("he registers by signature and his own key counts", (await readEntry(client, bob.address))?.keyAuthorized === true);

console.log(`\n${checks} checks passed. Gas used:`);
for (const [name, used] of Object.entries(gas)) console.log(`  ${name.padEnd(38)} ${used.toLocaleString("en").padStart(11)}`);
process.exit(0);
