import { type ReactNode, useEffect, useState } from "react";
import { type Address, getAddress, isAddress } from "viem";
import { client } from "../chain/client.ts";
import type { Source } from "../chain/explorer.ts";
import { type GuardView, type Person, type Subject, lookUp } from "../chain/look.ts";
import type { LooseEnd } from "../chain/owner.ts";
import { useRead } from "../state/read.ts";
import { useAccount } from "../state/wallet.ts";
import { Desk } from "../ui/Desk.tsx";
import { Addr, Field, Seal, Sheet, day, short, span } from "../ui/bits.tsx";

export function Check({ start }: { start?: Address }) {
  return (
    <Desk
      aside={
        <>
          <h2>What this looks at</h2>
          <p>For a wallet: whether it has named a second key, and whether its public key is on the chain already.</p>
          <p>For a contract: who its owner is, how many keys that comes down to, and what the owner can do. Behind a proxy, also who can replace the code.</p>
          <p>It only reads. No wallet needed.</p>
        </>
      }
    >
      <Sheet>
        <h1>How many keys hold it?</h1>
        <Lookup start={start} />
      </Sheet>
    </Desk>
  );
}

interface LookupProps {
  start?: Address;
  /** For visitors who have no address at hand. */
  examples?: { text: string; address: Address }[];
}

export function Lookup({ start, examples }: LookupProps) {
  const [text, setText] = useState<string>(start ?? "");
  const address = isAddress(text.trim(), { strict: false }) ? getAddress(text.trim()) : undefined;
  const { data, problem } = useRead(async () => (address ? lookUp(client, address) : undefined), [address]);

  useEffect(() => {
    if (start) setText(start);
  }, [start]);

  return (
    <>
      <Field
        label="A contract or a wallet on QMS testnet"
        value={text}
        onChange={setText}
        placeholder="0x…"
        problem={text.trim() && !address ? "An address is 0x and 40 more characters." : undefined}
        wide
      />
      {examples && !text && (
        <p className="examples">
          None at hand? Look at{" "}
          {examples.map((example, i) => (
            <span key={example.address}>
              {i > 0 && " or "}
              <button type="button" className="link" onClick={() => setText(example.address)}>
                {example.text}
              </button>
            </span>
          ))}
          .
        </p>
      )}
      {address && !data && !problem && <p>Asking the chain…</p>}
      {problem && <p className="problem">{problem}</p>}
      {data && <Verdict subject={data} />}
    </>
  );
}

function Seals({ second }: { second: boolean }) {
  return (
    <div className="two-seals">
      <Seal kind="amber" size={150} label="Wallet key" />
      <Seal kind={second ? "green" : "place"} size={150} label={second ? "Second key" : "No second key"} />
    </div>
  );
}

function Answer({ title, second, children }: { title: string; second?: boolean; children: ReactNode }) {
  return (
    <div className="answer" role="status">
      {second !== undefined && <Seals second={second} />}
      <h2>{title}</h2>
      {children}
    </div>
  );
}

function Verdict({ subject }: { subject: Subject }) {
  const account = useAccount();
  if (subject.kind === "wallet") return <Wallet person={subject.person} mine={subject.person.address === account} />;
  if (subject.kind === "guard") {
    return (
      <Answer title="This is a guard" second>
        <Rules guard={subject.guard} />
        <p>
          <a href={`#/guard/${subject.guard.address}`}>Open it</a>
        </p>
      </Answer>
    );
  }
  const name = subject.source?.name ?? "This contract";
  const { looseEnd } = subject;
  if (looseEnd && subject.holder !== "wallet" && subject.holder !== "contract") {
    return (
      <Answer title={looseEnd.kind === "wallet" ? "One key can replace its code" : "Another contract can replace its code"} second={false}>
        <p>
          {subject.holder === "guard" ? `${name} belongs to a guard, but it is a proxy.` : `${name} is a proxy.`} <Replacer looseEnd={looseEnd} />
        </p>
        <p>With new code come new rules, so the owner matters little as long as this stays open.</p>
        {looseEnd.through && (
          <p>
            <a href={`#/contracts/${looseEnd.through}`}>Is it yours? Put its admin under two seals</a>
          </p>
        )}
      </Answer>
    );
  }
  switch (subject.holder) {
    case "none":
      return (
        <Answer title="It has no owner">
          <p>
            {name} has no owner() function, so there is no single key to look at.{" "}
            {subject.roles ? "It hands out roles instead, and this page does not follow those." : "It may still hand out rights in ways this page does not see."}
          </p>
        </Answer>
      );
    case "nobody":
      return (
        <Answer title="Nobody owns it any more">
          <p>The ownership of {name} was given up. No key can use its owner functions.</p>
        </Answer>
      );
    case "guard":
      return (
        <Answer title="Two seals hold this contract" second>
          <p>{name} belongs to a guard.</p>
          <Rules guard={subject.guard!} />
          {subject.roles && <p>It hands out roles besides, and this page does not follow those.</p>}
          <p>
            <a href={`#/guard/${subject.guard!.address}`}>See what it is doing</a>
          </p>
        </Answer>
      );
    case "contract":
      return (
        <Answer title="Another contract owns it">
          <p>
            {name} belongs to {subject.holderName ?? "a contract"} <Addr of={subject.owner!} />. <a href={`#/check/${subject.owner}`}>Look at that one</a>
          </p>
        </Answer>
      );
    case "wallet":
      return (
        <OneKey name={name} contract={subject.address} owner={subject.person!} source={subject.source} looseEnd={looseEnd} mine={subject.person!.address === account} />
      );
  }
}

/** Who can replace the code behind a proxy, as a sentence. */
export function Replacer({ looseEnd, you }: { looseEnd: LooseEnd; you?: Address }) {
  return (
    <>
      {looseEnd.address === you ? "Your wallet alone" : <>{looseEnd.kind === "wallet" ? "The wallet" : "The contract"} <Addr of={looseEnd.address} /></>} can replace
      all of its code{looseEnd.through && <> through <Addr of={looseEnd.through} /></>}.
    </>
  );
}

function Rules({ guard }: { guard: GuardView }) {
  return (
    <p>
      Whatever the owner may do needs {guard.threshold} of {guard.members.length} {guard.members.length === 1 ? "member" : "members"}, each with a wallet and a
      second key, and then waits {span(guard.delay)} in public.
    </p>
  );
}

function Wallet({ person, mine }: { person: Person; mine: boolean }) {
  if (person.entry) {
    return (
      <Answer title="This address has two seals" second>
        <p>
          It named a second key on {day(person.entry.registeredAt)}. Its mark is {short(person.entry.commitment)}.
          {person.active ? " Contracts on QMS can ask for it." : " It has not been put to use on QMS yet."}
        </p>
        {person.entry.contestedAt > 0 && (
          <p className="problem">On {day(person.entry.contestedAt)} somebody with the wallet key tried to name another one. The first one still stands.</p>
        )}
      </Answer>
    );
  }
  return (
    <Answer title="This address has one seal" second={false}>
      {person.sent > 0 ? (
        <p>
          It has sent {person.sent.toLocaleString("en")} {person.sent === 1 ? "transaction" : "transactions"}. The first one put its public key on the
          chain, which is all a quantum computer would need to start from.
        </p>
      ) : (
        <p>It has never sent a transaction, so its public key is still private. For an ordinary address that is as safe as it gets.</p>
      )}
      {mine && (
        <p>
          <a className="button" href="#/key">
            Name a second key
          </a>
        </p>
      )}
    </Answer>
  );
}

interface OneKeyProps {
  name: string;
  contract: Address;
  owner: Person;
  source: Source | null | undefined;
  looseEnd?: LooseEnd;
  mine: boolean;
}

function OneKey({ name, contract, owner, source, looseEnd, mine }: OneKeyProps) {
  const rights = [...(source?.restricted ?? [])].filter((f) => source!.abi.some((item) => item.type === "function" && item.name === f));
  return (
    <Answer title="One key holds this contract" second={false}>
      <p>
        {name} belongs to the wallet <Addr of={owner.address} />, and {owner.sent > 0 ? "that wallet's public key is on the chain already" : "nothing else"}.{" "}
        {owner.entry && "The wallet has named a second key, but the contract does not ask for it yet."}
      </p>
      {rights.length > 0 && (
        <>
          <p>Whoever gets hold of that one key can call</p>
          <ul className="rights">
            {rights.slice(0, 12).map((right) => (
              <li key={right}>{right}</li>
            ))}
            {rights.length > 12 && <li>and {rights.length - 12} more</li>}
          </ul>
        </>
      )}
      {(source === null || source?.abi.length === 0) && <p>The source of its code is not published, so nobody can tell from here what that key may do.</p>}
      {source === undefined && <p>The block explorer is busy, so the list of what that key can do is missing. Look again in a minute.</p>}
      {looseEnd && (
        <p>
          It is a proxy. <Replacer looseEnd={looseEnd} />
        </p>
      )}
      <p>
        {mine ? (
          <a className="button" href={`#/contracts/${contract}`}>
            Put it under two seals
          </a>
        ) : (
          <a href={`#/contracts/${contract}`}>Is it yours? Put it under two seals</a>
        )}
      </p>
    </Answer>
  );
}
