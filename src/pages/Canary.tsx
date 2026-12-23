import { useState } from "react";
import { type Hex, encodeFunctionData, hashTypedData } from "viem";
import { practiceAbi } from "../chain/abi.ts";
import { type Canary as Facts, qmsTestnet } from "../chain/chain.ts";
import { client } from "../chain/client.ts";
import { explain } from "../chain/errors.ts";
import { proposalId, proposeCall, signedBy, voteData } from "../chain/guard.ts";
import { randomHash } from "../chain/hand.ts";
import { secondKey } from "../chain/keys.ts";
import { readOwner } from "../chain/owner.ts";
import { readEntry } from "../chain/registry.ts";
import { useNow, useRead } from "../state/read.ts";
import { Addr, Sheet, day, span } from "../ui/bits.tsx";

// scripts/canary.ts writes canary.json, and `npm run local` its own copy for the local chain
const files = import.meta.env.DEV
  ? import.meta.glob<Facts>("../chain/canary*.json", { eager: true, import: "default" })
  : import.meta.glob<Facts>("../chain/canary.json", { eager: true, import: "default" });
export const facts = files[import.meta.env.VITE_RPC_URL ? "../chain/canary.local.json" : "../chain/canary.json"];

interface Attempt {
  what: string;
  answer: string;
}

/** Everything a thief with the wallet key can do, tried out on the chain without sending anything. */
async function attack({ wallet, contract, guard }: Facts, report: (attempt: Attempt) => void) {
  const refusal = async (call: object) => {
    try {
      await client.simulateContract({ ...call, account: wallet } as never);
      return "It went through.";
    } catch (error) {
      return `${explain(error).split(". ")[0]!.replace(/\.$/, "")}.`;
    }
  };
  const theirs = secondKey(crypto.getRandomValues(new Uint8Array(32)), wallet);
  const take = { address: contract, abi: practiceAbi, functionName: "transferOwnership", args: [wallet] } as const;
  report({ what: "Take the contract with the wallet key", answer: await refusal(take) });

  const calls = [{ target: contract, value: 0n, data: encodeFunctionData(take) }];
  const salt = randomHash();
  const vote = await voteData(client, qmsTestnet.id, guard, proposalId(calls, salt), wallet, true);
  const forged = signedBy(theirs, hashTypedData(vote));
  report({ what: "Ask the guard, with a second key of your own", answer: await refusal(proposeCall(guard, calls, salt, forged)) });

  const entry = await readEntry(client, wallet);
  report({
    what: "Name your own second key for the wallet",
    answer: entry?.contestedAt
      ? `Somebody did, on ${day(entry.contestedAt)}. The registry noted it and kept the first key.`
      : "The registry would note the attempt and keep the first key.",
  });
}

export const Canary = () => (facts ? <Shown facts={facts} /> : null);

function Shown({ facts }: { facts: Facts }) {
  const now = useNow();
  const { data } = useRead(async () => {
    const [{ owner }, notice, sent] = await Promise.all([
      readOwner(client, facts.contract),
      client.readContract({ address: facts.contract, abi: practiceAbi, functionName: "notice" }),
      client.getTransactionCount({ address: facts.wallet }),
    ]);
    return { safe: owner === facts.guard, notice, tries: Math.max(0, sent - facts.sent) };
  }, [], 30);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const copy = async (key: Hex) => {
    await navigator.clipboard.writeText(key);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const go = async () => {
    setBusy(true);
    setAttempts([]);
    try {
      await attack(facts, (attempt) => setAttempts((old) => [...old, attempt]));
    } catch (error) {
      setAttempts((old) => [...old, { what: "The attempt broke off", answer: explain(error) }]);
    }
    setBusy(false);
  };

  return (
    <section>
      <Sheet>
        <h2>We gave away the wallet key</h2>
        <p className="lead">This wallet stands behind a contract on QMS. Here is its private key, in full. Be the thief and take the contract.</p>
        <p className="given">
          <span>{facts.walletKey}</span>
          <button type="button" className="link" onClick={() => void copy(facts.walletKey)}>
            {copied ? "copied" : "copy"}
          </button>
        </p>
        <dl>
          <dt>The contract</dt>
          <dd>
            <Addr of={facts.contract} />
          </dd>
          <dt>Its guard</dt>
          <dd>
            <a href={`#/guard/${facts.guard}`}>See the rules</a>
          </dd>
          {data && (
            <>
              <dt>Still ours</dt>
              <dd>{data.safe ? <strong>Yes, after {span(Math.max(60, now - facts.since - ((now - facts.since) % 60)))}</strong> : <strong>No</strong>}</dd>
              <dt>Sent by strangers</dt>
              <dd>
                {data.tries} {data.tries === 1 ? "transaction" : "transactions"} from this wallet
              </dd>
              {data.notice && (
                <>
                  <dt>It says</dt>
                  <dd>{data.notice}</dd>
                </>
              )}
            </>
          )}
        </dl>
        <div className="row">
          <button type="button" className="button" disabled={busy} onClick={() => void go()}>
            {busy ? "Asking the chain" : "Try it from here"}
          </button>
          <span className="note">Needs no wallet. The chain is asked, nothing is sent.</span>
        </div>
        {attempts.length > 0 && (
          <ol className="attempts" role="status">
            {attempts.map((attempt) => (
              <li key={attempt.what}>
                <span>{attempt.what}</span>
                <strong>{attempt.answer}</strong>
              </li>
            ))}
          </ol>
        )}
      </Sheet>
    </section>
  );
}
