import { useEffect, useMemo, useRef, useState } from "react";
import { type AbiFunction, type Address, type Hex, encodeFunctionData, formatEther, hashTypedData, parseEther, toFunctionSelector } from "viem";
import { guardAbi } from "../chain/abi.ts";
import { example, label, parseArg, parseFunction, signature } from "../chain/args.ts";
import { client } from "../chain/client.ts";
import { explain, orElse } from "../chain/errors.ts";
import { sourceOf, writes } from "../chain/explorer.ts";
import { type Call, executeCall, proposalId, signedBy } from "../chain/guard.ts";
import { type Vote, castVote, dataOf, pack, randomHash } from "../chain/hand.ts";
import { type GuardView, type Proposal, RUN_WINDOW, describe, readGuard, stateOf } from "../chain/look.ts";
import { send, sign } from "../chain/send.ts";
import { openKey } from "../state/keys.ts";
import { type Reading, useNow, useRead } from "../state/read.ts";
import { useAccount } from "../state/wallet.ts";
import { Desk } from "../ui/Desk.tsx";
import { Press } from "../ui/Press.tsx";
import { Funds, Unlock } from "../ui/Wallet.tsx";
import { Addr, Choice, Field, Seal, Sheet, countdown, short, span, when } from "../ui/bits.tsx";
import { Replacer } from "./Check.tsx";

export function GuardPage({ address }: { address: Address }) {
  const reading = useRead(() => readGuard(client, address), [address], 12);
  const { data: guard, problem } = reading;
  return (
    <Desk
      aside={
        guard && (
          <>
            <h2>The rules</h2>
            <p>
              {guard.threshold} of {guard.members.length} {guard.members.length === 1 ? "member signs" : "members sign"}, each with the wallet
              and the second key. Then the action waits {span(guard.delay)}.
            </p>
            <ul className="members">
              {guard.members.map((member) => (
                <li key={member.address}>
                  <Seal kind={member.active ? "green" : "place"} size={58} label={member.active ? "Second key in use" : "Second key not in use"} />
                  <Addr of={member.address} />
                </li>
              ))}
            </ul>
            <p>
              Guard <Addr of={guard.address} />
            </p>
            {guard.balance > 0n && <p>It holds {formatEther(guard.balance)} QMS.</p>}
          </>
        )
      }
    >
      {guard ? (
        <Inside guard={guard} reading={reading} />
      ) : (
        <Sheet>
          {problem ? (
            <>
              <h1>The guard did not open</h1>
              <p className="problem">{problem}</p>
            </>
          ) : (
            <p>Opening the guard…</p>
          )}
        </Sheet>
      )}
    </Desk>
  );
}

function Inside({ guard, reading }: { guard: GuardView; reading: Reading<GuardView> }) {
  const account = useAccount();
  const member = guard.members.find((m) => m.address === account);
  const [open, setOpen] = useState<Hex>();
  const [asked, setAsked] = useState<Hex>();
  const names = guard.contracts.map((c) => c.name ?? short(c.address)).join(", ");

  return (
    <>
      <Sheet>
        <h1>{names || "This guard holds nothing yet"}</h1>
        <ul className="contracts">
          {guard.contracts.map((contract) => (
            <li key={contract.address}>
              <Addr of={contract.address} />
              {contract.owner === guard.address ? "owned by this guard" : <span className="problem">no longer owned by this guard</span>}
              {contract.looseEnd && (
                <p className="problem">
                  It is a proxy. <Replacer looseEnd={contract.looseEnd} you={account} />
                </p>
              )}
            </li>
          ))}
        </ul>
        {guard.proposals.length === 0 ? (
          <p className="lead">{guard.contracts.length ? "Nothing has been asked of it so far." : "Hand a contract to it under “My contracts”."}</p>
        ) : (
          <ul className="actions">
            {guard.proposals.map((p) => (
              <Action
                key={p.id}
                guard={guard}
                proposal={p}
                open={open === p.id}
                onToggle={() => setOpen(open === p.id ? undefined : p.id)}
                arrives={asked === p.id}
                member={member?.address}
                reload={reading.reload}
              />
            ))}
          </ul>
        )}
        {guard.total > guard.proposals.length && <p className="note">The newest {guard.proposals.length} of {guard.total}.</p>}
      </Sheet>
      {member ? (
        <NewAction
          guard={guard}
          member={member.address}
          onProposed={async (id) => {
            await reading.reload();
            setOpen(id);
            setAsked(id);
          }}
        />
      ) : (
        <Sheet>
          <p>Only a member can ask this guard for something. Connect a member's wallet to do so.</p>
        </Sheet>
      )}
    </>
  );
}

// ------------------------------------------------------------------ one action

interface ActionProps {
  guard: GuardView;
  proposal: Proposal;
  open: boolean;
  onToggle: () => void;
  /** Just asked for in this window, so it comes into view. */
  arrives: boolean;
  member?: Address;
  reload: () => Promise<void>;
}

function Action({ guard, proposal: p, open, onToggle, arrives, member, reload }: ActionProps) {
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (arrives) row.current!.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [arrives]);
  const now = useNow();
  const { data: calls } = useRead(() => Promise.all(p.calls.map((call) => describe(client, call))), [p.id]);
  const state = stateOf(p, guard.time);
  const missing = guard.threshold - p.approvedBy.length;
  const status = {
    asking: `${missing} more to sign`,
    waiting: now < p.readyAt ? `Waits ${countdown(p.readyAt - now)}` : "Waits for the next block",
    ready: "Ready",
    done: "Carried out",
    expired: "Ran out",
  }[state];
  const approved = member !== undefined && p.approvedBy.includes(member);
  const later = () => setTimeout(() => void reload(), 900);

  return (
    <li className="action" data-state={state} ref={row}>
      <button type="button" className="action-head" aria-expanded={open} onClick={onToggle}>
        <strong>{calls ? calls.map((c) => c.title).join(", then ") : "…"}</strong>
        <span>{calls?.[0]?.args.map((a) => (a.value.startsWith("0x") && a.value.length > 14 ? short(a.value) : a.value)).join(", ")}</span>
        <em>{status}</em>
      </button>
      {open && (
        <div className="action-body">
          {p.calls.map((call, i) => (
            <dl key={`${call.target}-${i}`}>
              <dt>On</dt>
              <dd>
                <Addr of={call.target} />
              </dd>
              {calls?.[i]?.args.map((arg) => (
                <div key={arg.name}>
                  <dt>{arg.name}</dt>
                  <dd>{arg.value}</dd>
                </div>
              ))}
              {call.value > 0n && (
                <>
                  <dt>Sends</dt>
                  <dd>{formatEther(call.value)} QMS</dd>
                </>
              )}
            </dl>
          ))}
          <ul className="votes">
            {guard.members.map((m) => (
              <li key={m.address}>
                <Seal kind={p.approvedBy.includes(m.address) ? "green" : "place"} size={92} label={p.approvedBy.includes(m.address) ? "Approved" : "Not approved"} />
                {m.address === member ? "you" : short(m.address)}
              </li>
            ))}
          </ul>
          <p className="note">
            Asked for by {short(p.proposer)} on {when(p.proposedAt)}.
            {state === "waiting" && ` Anybody can carry it out after ${when(p.readyAt)}.`}
            {state === "done" && ` Carried out on ${when(p.executedAt)}.`}
            {state === "ready" && ` It has to happen before ${when(p.readyAt + RUN_WINDOW)}.`}
            {state === "expired" && ` Nobody carried it out before ${when(p.readyAt + RUN_WINDOW)}. If you still want it, ask for it again.`}
            {p.skipsDelay && state !== "done" && " This function skips the wait."}
          </p>
          {state === "ready" && (
            <Press key="run" label="Carry it out" run={(say) => send(executeCall(guard.address, p.id), say)} onDone={later} note="Any wallet can do this. It needs no second key." />
          )}
          {member && !approved && state === "asking" && (
            <VotePress key="approve" guard={guard.address} member={member} vote={{ what: "approve", id: p.id }} label="Approve it" onDone={later} />
          )}
          {member && approved && state !== "done" && <TakeBack guard={guard.address} member={member} id={p.id} onDone={later} />}
        </div>
      )}
    </li>
  );
}

function TakeBack({ guard, member, id, onDone }: { guard: Address; member: Address; id: Hex; onDone: () => void }) {
  const [sure, setSure] = useState(false);
  if (!sure) {
    return (
      <button type="button" className="link" onClick={() => setSure(true)}>
        Take my approval back
      </button>
    );
  }
  return <VotePress guard={guard} member={member} vote={{ what: "withdraw", id }} label="Take it back" onDone={onDone} />;
}

interface VotePressProps {
  guard: Address;
  member: Address;
  vote: Vote | undefined;
  label: string;
  onDone: () => void;
}

/** A vote is two signatures. The wallet's is the transaction itself, or a signature that somebody else carries. */
function VotePress({ guard, member, vote, label: text, onDone }: VotePressProps) {
  const [link, setLink] = useState("");
  const [status, setStatus] = useState("");
  const [problem, setProblem] = useState("");
  const [copied, setCopied] = useState(false);

  const signOnly = async () => {
    setProblem("");
    try {
      const data = await dataOf(guard, vote!, member);
      const wallet = await sign(data, setStatus);
      const by = signedBy(openKey(member).key, hashTypedData(data), wallet);
      setLink(`${location.origin}${location.pathname}#/carry/${pack({ guard, vote: vote!, by })}`);
    } catch (error) {
      setProblem(explain(error));
    }
    setStatus("");
  };

  return (
    <Unlock account={member}>
      <Funds account={member} />
      <Press label={text} disabled={!vote} run={(say) => castVote(openKey(member).key, guard, vote!, say)} onDone={onDone} note="Your second key signs in this browser, your wallet signs by sending.">
        {link ? (
          <p className="good">
            Signed. Whoever opens the link can send it and pays the gas.{" "}
            <button
              type="button"
              className="link"
              onClick={async () => {
                await navigator.clipboard.writeText(link);
                setCopied(true);
              }}
            >
              {copied ? "Copied" : "Copy the link"}
            </button>
          </p>
        ) : null}
      </Press>
      {!link && vote && (
        <p>
          <button type="button" className="link" disabled={!!status} onClick={() => void signOnly()}>
            {status || "Wallet empty? Only sign, and let somebody else send it"}
          </button>
        </p>
      )}
      {problem && <p className="problem">{problem}</p>}
    </Unlock>
  );
}

// ------------------------------------------------------------------ asking for something

const settings = guardAbi.filter((f): f is Extract<typeof f, { type: "function" }> => f.type === "function" && (f.name === "configure" || f.name === "setInstant"));

const settingNames: Record<string, string> = {
  configure: "Change the members, the number of signatures or the wait",
  setInstant: "Let one function skip the wait",
};

function NewAction({ guard, member, onProposed }: { guard: GuardView; member: Address; onProposed: (id: Hex) => Promise<void> }) {
  const [target, setTarget] = useState<Address | undefined>(guard.contracts[0]?.address);
  const { data: source, problem: silent } = useRead(async () => (target && target !== guard.address ? await sourceOf(target) : null), [target], 20);
  const functions = useMemo<AbiFunction[]>(() => {
    if (target === guard.address) return settings as unknown as AbiFunction[];
    if (!source) return [];
    const own = writes(source.abi).filter((f) => !["renounceOwnership", "acceptOwnership"].includes(f.name));
    return own.sort((a, b) => Number(source.restricted.has(b.name)) - Number(source.restricted.has(a.name)));
  }, [source, target, guard.address]);
  const [picked, setPicked] = useState<string>();
  const [written, setWritten] = useState("");
  const looking = source === undefined && !silent;
  const byHand = target !== guard.address && (picked === "other" || (functions.length === 0 && !looking));
  const fn = useMemo(() => (byHand ? parseFunction(written) : functions.find((f) => signature(f) === picked)), [byHand, written, functions, picked]);
  const [filter, setFilter] = useState("");
  const shown = functions.filter((f) => f.name.toLowerCase().includes(filter.toLowerCase()));

  if (guard.contracts.length === 0) return null;
  return (
    <Sheet>
      <h2>Ask for something</h2>
      <Choice
        label="Where?"
        inline
        value={target}
        onChange={(value) => {
          setTarget(value);
          setPicked(undefined);
        }}
        options={[
          ...guard.contracts.map((c) => ({ value: c.address, text: c.name ?? short(c.address) })),
          { value: guard.address, text: "The guard's own rules" },
        ]}
      />
      {functions.length > 8 && <Field label="Find a function" value={filter} onChange={setFilter} />}
      {functions.length > 0 ? (
        <Choice
          label="What should happen?"
          value={picked}
          onChange={setPicked}
          options={[
            ...shown.map((f) => ({
              value: signature(f),
              text: target === guard.address ? settingNames[f.name] : f.name,
              note: target === guard.address ? undefined : source?.restricted.has(f.name) ? "only the owner can" : undefined,
            })),
            ...(target === guard.address ? [] : [{ value: "other", text: "Something else", note: "write the function yourself" }]),
          ]}
        />
      ) : (
        <p>
          {looking
            ? "Looking for its published source…"
            : source === undefined
              ? "The block explorer is busy, so there is no list of functions right now. You can write the one you need yourself."
              : "The source of its code is not published, so write the function you need yourself."}
        </p>
      )}
      {byHand && (
        <Field
          label="The function, with its parameters"
          value={written}
          onChange={setWritten}
          placeholder="setFee(uint256 fee)"
          problem={written && !fn ? "Name and parameters are enough, for example setFee(uint256 fee)" : undefined}
          wide
        />
      )}
      {fn && target && (
        <Compose
          key={target + signature(fn)}
          guard={guard}
          member={member}
          target={target}
          fn={fn}
          onProposed={async (id) => {
            await onProposed(id);
            setPicked(undefined);
            setWritten("");
          }}
        />
      )}
    </Sheet>
  );
}

interface ComposeProps {
  guard: GuardView;
  member: Address;
  target: Address;
  fn: AbiFunction;
  onProposed: (id: Hex) => Promise<void>;
}

function startValues(guard: GuardView, fn: AbiFunction): string[] {
  if (fn.name === "configure") return [JSON.stringify(guard.members.map((m) => m.address)), String(guard.threshold), String(guard.delay)];
  if (fn.name === "setInstant") return [guard.contracts[0]?.address ?? "", "", "true"];
  return fn.inputs.map(() => "");
}

const inputNames: Record<string, string[]> = {
  configure: ["Members", "Signatures needed", "Wait in seconds"],
  setInstant: ["Contract", "Function, for example pause()", "Skips the wait: true or false"],
};

function Compose({ guard, member, target, fn, onProposed }: ComposeProps) {
  const [values, setValues] = useState(() => startValues(guard, fn));
  const [amount, setAmount] = useState("");
  const [salt] = useState(randomHash);

  const { call, problems } = useMemo(() => {
    const problems: string[] = [];
    const args = fn.inputs.map((input, i) => {
      const text = values[i]!;
      if (!text && input.type !== "string") return void (problems[i] = "");
      try {
        // a selector is easier to write as the function it stands for
        if (input.type === "bytes4" && /^\w+\(.*\)$/.test(text.trim())) return toFunctionSelector(text.trim());
        return parseArg(input, text);
      } catch (error) {
        problems[i] = (error as Error).message;
      }
    });
    let value = 0n;
    try {
      value = amount ? parseEther(amount) : 0n;
    } catch {
      problems[fn.inputs.length] = "That is not an amount";
    }
    if (problems.some((p) => p !== undefined)) return { problems };
    return { problems, call: { target, value, data: encodeFunctionData({ abi: [fn], args }) } satisfies Call };
  }, [fn, values, amount, target]);

  const { data: rehearsal } = useRead(async () => {
    if (!call) return undefined;
    return client.call({ account: guard.address, to: call.target, data: call.data, value: call.value }).then(() => ({ works: true }), orElse({ works: false }));
  }, [call?.data, call?.value]);

  const vote: Vote | undefined = call && { what: "propose", calls: [call], salt };
  return (
    <>
      <div className="fields">
        {fn.inputs.map((input, i) => (
          <Field
            key={`${input.name}-${i}`}
            label={inputNames[fn.name]?.[i] ?? label(input)}
            placeholder={example(input)}
            value={values[i]!}
            onChange={(value) => setValues(values.map((v, j) => (j === i ? value : v)))}
            problem={problems[i]}
            wide={input.type.endsWith("]") || input.type.startsWith("tuple")}
          />
        ))}
        {fn.stateMutability === "payable" && (
          <Field label="QMS to send along" value={amount} onChange={setAmount} placeholder="0" problem={problems[fn.inputs.length]} />
        )}
      </div>
      {rehearsal && (
        <p className={rehearsal.works ? "good" : "notice"}>
          {rehearsal.works ? "Tried without sending: it would work." : "Tried without sending: it would fail as things are now."}
        </p>
      )}
      <VotePress
        guard={guard.address}
        member={member}
        vote={vote}
        label={guard.threshold === 1 ? "Ask and approve" : "Ask and sign first"}
        onDone={() => setTimeout(() => void onProposed(proposalId([call!], salt)), 900)}
      />
    </>
  );
}
