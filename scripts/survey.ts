// Counts how many contracts on QMS testnet hang from a single wallet key, for the number on the front page.
// Looks at every contract with published source. Only reads.
// Usage: npm run survey
import { writeFileSync } from "node:fs";
import { type Address, createPublicClient, http, isAddressEqual, keccak256, parseAbi, zeroAddress } from "viem";
import { practiceCodeHash } from "../src/chain/abi.ts";
import { qmsTestnet } from "../src/chain/chain.ts";

const client = createPublicClient({ chain: qmsTestnet, transport: http(undefined, { batch: true }) });
const abi = parseAbi(["function owner() view returns (address)"]);

const published = new Map<Address, number>();
let query = "";
do {
  const answer = await fetch(`${qmsTestnet.blockExplorers.default.url}/api/v2/smart-contracts${query}`);
  if (!answer.ok) throw new Error(`The explorer answered with ${answer.status}. Try again in a minute.`);
  const page = await answer.json();
  for (const item of page.items) published.set(item.address.hash, item.transactions_count ?? 0);
  query = page.next_page_params ? `?${new URLSearchParams(page.next_page_params)}` : "";
} while (query);

const addresses = [...published.keys()];
const answers = await client.multicall({ contracts: addresses.map((address) => ({ address, abi, functionName: "owner" }) as const) });
const found = answers.flatMap(({ result }, i) => (result && !isAddressEqual(result, zeroAddress) ? [{ address: addresses[i]!, owner: result }] : []));
// practice contracts come from our own site and would flatter the numbers
const codes = await Promise.all(found.map(({ address }) => client.getCode({ address })));
const owned = found.filter((_, i) => keccak256(codes[i]!) !== practiceCodeHash);
const isWallet = new Map(
  await Promise.all([...new Set(owned.map((c) => c.owner))].map(async (owner) => [owner, !(await client.getCode({ address: owner }))] as const)),
);
const oneKey = owned.filter((c) => isWallet.get(c.owner));

const survey = {
  date: new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }),
  published: published.size,
  owned: owned.length,
  oneKey: oneKey.length,
  busiest: oneKey.reduce((a, b) => (published.get(b.address)! > published.get(a.address)! ? b : a)).address,
};
writeFileSync(new URL("../src/chain/survey.json", import.meta.url), `${JSON.stringify(survey, null, 2)}\n`);
console.log(survey);
