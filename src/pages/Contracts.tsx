import { useState } from "react";
import type { Address } from "viem";
import { practiceFactoryAbi } from "../chain/abi.ts";
import { readAddress } from "../chain/args.ts";
import { deployed } from "../chain/chain.ts";
import { client } from "../chain/client.ts";
import { nameOf } from "../chain/explorer.ts";
import { adopt, createGuard, handOver } from "../chain/hand.ts";
import { type Membership, type Person, guardsOf, readPerson, stateOf } from "../chain/look.ts";
import { handsOutRoles, readLooseEnd, readOwner } from "../chain/owner.ts";
import { send } from "../chain/send.ts";
import { openKey } from "../state/keys.ts";
import { useRead } from "../state/read.ts";
import { Desk } from "../ui/Desk.tsx";
import { Press } from "../ui/Press.tsx";
import { Funds, Gate, Unlock } from "../ui/Wallet.tsx";
import { Addr, Choice, Field, Seal, Sheet, short, span } from "../ui/bits.tsx";
import { Replacer } from "./Check.tsx";

export function Contracts({ start }: { start?: Address }) {
  return (
    <Desk
      aside={
        <>
          <h2>What a guard is</h2>
          <p>A small contract that owns yours. It does nothing until enough of its members have signed, each with the wallet and the second key.</p>
          <p>Then it waits in public for as long as you chose, and anybody may set it off.</p>
          <p>Nobody runs a guard for you. It has no administrator, can't be upgraded, and takes no fee.</p>
          <p className="warning">Not audited yet. Use it on testnet only.</p>
        </>
      }
    >
      <Gate title="Put a contract under two seals" say="Connect the wallet that owns it.">
        {(account) => <Mine key={account} account={account} start={start} />}
      </Gate>
    </Desk>
  );
}

function Mine({ account, start }: { account: Address; start?: Address }) {
  const { data, problem, reload } = useRead(
    async () => {
      const [person, guards] = await Promise.all([readPerson(client, account), guardsOf(client, account)]);
      return { person, guards };
    },
    [account],
    20,
  );
  if (!data) return <Sheet>{problem ? <p className="problem">{problem}</p> : <p>Looking for your guards…</p>}</Sheet>;
  if (!data.person.entry) {
    return (
      <Sheet>
        <h1>First, a second key</h1>
        <p className="lead">A guard asks for two keys, and this address has only named one so far.</p>
        <div className="row">
          <a className="button" href="#/key">
            Name a second key
          </a>
        </div>
      </Sheet>
    );
  }
  return (
    <>
      {data.guards.length > 0 && <GuardList account={account} guards={data.guards} />}
      <HandOver key={start} person={data.person} guards={data.guards} start={start} reload={reload} />
    </>
  );
}

function GuardList({ account, guards }: { account: Address; guards: Membership[] }) {
  return (
    <Sheet>
      <h1>Under two seals</h1>
      <ul className="guards">
        {guards.map((guard) => {
          const waiting = guard.proposals.filter((p) => {
            const state = stateOf(p, guard.time);
            return state === "ready" || (state === "asking" && !p.approvedBy.includes(account));
          }).length;
          return (
            <li key={guard.address}>
              <a href={`#/guard/${guard.address}`}>
                <Seal kind="green" size={78} />
                <span>
                  <strong>{guard.contracts.length ? guard.contracts.map((c) => c.name ?? short(c.address)).join(", ") : "Holds nothing yet"}</strong>
                  <small>
                    {guard.threshold} of {guard.members.length} sign, then {span(guard.delay)} of waiting
                    {!guard.own && ". Made by somebody else"}
                  </small>
                </span>
                <em>{waiting ? `${waiting} waiting for you` : "Quiet"}</em>
              </a>
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}

// ------------------------------------------------------------------ the handover

interface HandOverProps {
  person: Person;
  guards: Membership[];
  start?: Address;
  reload: () => Promise<void>;
}

function HandOver({ person, guards, start, reload }: HandOverProps) {
  const account = person.address;
  const [text, setText] = useState<string>(start ?? "");
  const [chosen, setChosen] = useState<Address | "new">();
  const [ended, setEnded] = useState<Address>();
  const { address: contract, problem: typo } = readAddress(text);

  const { data: practice, reload: findPractice } = useRead(
    () => client.readContract({ address: deployed.practiceFactory, abi: practiceFactoryAbi, functionName: "createdBy", args: [account] }),
    [account],
  );
  const { data: found, problem, reload: look } = useRead(
    async () => {
      if (!contract) return undefined;
      const [name, ownership, looseEnd, roles] = await Promise.all([
        nameOf(contract),
        readOwner(client, contract),
        readLooseEnd(client, contract),
        handsOutRoles(client, contract),
      ]);
      return { name, looseEnd, roles, ...ownership };
    },
    [contract],
  );

  // where the handover stands is read from the chain, so it can go on after a reload or on another day
  const holder = guards.find((g) => g.address === found?.owner || g.address === found?.pendingOwner);
  const finished = holder && contract && holder.contracts.some((c) => c.address === contract) && found?.owner === holder.address;
  const guard = chosen === "new" ? undefined : guards.find((g) => g.address === chosen);
  const mine = found?.owner === account;
  const name = found?.name ?? "the contract";
  const looseEnd = found?.looseEnd && (
    <p className="notice">
      One door is still open, because {name} is a proxy. <Replacer looseEnd={found.looseEnd} you={account} />{" "}
      {found.looseEnd.through ? "Hand that one over too, or the guard protects nothing." : "Until that changes, the guard protects nothing."}
    </p>
  );

  const makePractice = async (say: (what: string) => void) => {
    await send({ address: deployed.practiceFactory, abi: practiceFactoryAbi, functionName: "create", args: [] }, say);
    const list = await client.readContract({ address: deployed.practiceFactory, abi: practiceFactoryAbi, functionName: "createdBy", args: [account] });
    await findPractice();
    setTimeout(() => setText(list.at(-1)!), 900);
  };

  if (ended && holder) {
    return (
      <Sheet>
        <div className="two-seals">
          <Seal kind="amber" size={168} label="Wallet key" />
          <Seal kind={looseEnd ? "place" : "green"} size={168} label={looseEnd ? "Not yet" : "Second key"} />
        </div>
        <h1>{looseEnd ? "Half done" : "It is done"}</h1>
        {looseEnd || <p className="lead">From now on only both keys together can do what the owner of {name} may do.</p>}
        {found?.roles && <p className="notice">It also hands out roles. Check who holds those, because the guard has no say over them.</p>}
        <div className="row">
          {found?.looseEnd?.through ? (
            <a className="button" href={`#/contracts/${found.looseEnd.through}`}>
              Hand over its admin too
            </a>
          ) : (
            <a className="button" href={`#/guard/${holder.address}`}>
              Open the guard
            </a>
          )}
          <button
            type="button"
            className="link"
            onClick={() => {
              setEnded(undefined);
              setText("");
              setChosen(undefined);
            }}
          >
            Hand over another one
          </button>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet>
      {guards.length ? <h2>Hand over another contract</h2> : <h1>Put a contract under two seals</h1>}
      <Field label="The contract" value={text} onChange={setText} placeholder="0x…" problem={typo} wide />
      {!contract && (
        <>
          {practice && practice.length > 0 && (
            <p>
              Your practice contracts:{" "}
              {practice.slice(-3).map((address) => (
                <button key={address} type="button" className="link" onClick={() => setText(address)}>
                  {short(address)}
                </button>
              ))}
            </p>
          )}
          <Funds account={account} />
          <Press
            label="Make a practice contract"
            run={makePractice}
            note="Nothing to try it with? This makes a small contract that you own, so that no real one is at stake."
          />
        </>
      )}

      {contract && !found && (problem ? <p className="problem">{problem}</p> : <p>Asking who owns it…</p>)}
      {contract && found && !found.owner && <p className="problem">There is no owner to replace. Counterseal guards contracts that have an owner() function.</p>}
      {contract && found?.owner && !mine && !holder && (
        <p className="problem">
          It belongs to <Addr of={found.owner} />, not to the wallet you connected.
        </p>
      )}

      {contract && found?.owner && (mine || holder) && (
        <>
          <ol className="stages">
            <Stage done={!!holder || !!guard}>A guard</Stage>
            <Stage done={!!holder}>Handed over</Stage>
            <Stage done={!!finished}>Accepted</Stage>
          </ol>

          {looseEnd}
          {finished ? (
            <p className="lead">
              {found.looseEnd ? `The guard owns ${name} already.` : `${name} is under two seals already.`} <a href={`#/guard/${holder.address}`}>Open the guard</a>
            </p>
          ) : holder ? (
            <Unlock account={account}>
              <p className="deed">
                The guard <Addr of={holder.address} /> takes {name} into its care.
              </p>
              <Press
                key="accept"
                label="Accept it"
                run={async (say) => {
                  await adopt(openKey(account).key, holder.address, contract, say);
                }}
                onDone={() =>
                  setTimeout(() => {
                    void Promise.all([reload(), look()]).then(() => setEnded(contract));
                  }, 900)
                }
                note="The last of three. Your second key signs this one."
              />
            </Unlock>
          ) : guard ? (
            <Unlock account={account}>
              <p className="deed">
                I, <Addr of={account} />, hand {name} <Addr of={contract} /> to the guard <Addr of={guard.address} />, which asks for {guard.threshold} of{" "}
                {guard.members.length} members and then waits {span(guard.delay)}.
              </p>
              {!guard.own && <Strangers guard={guard} account={account} name={name} />}
              <Press
                key="hand"
                label="Hand it over"
                run={(say) => handOver(openKey(account).key, contract, guard.address, say)}
                onDone={() => setTimeout(() => void look(), 900)}
                note={
                  found.twoSteps
                    ? "The contract stays yours until the guard accepts it in the next step."
                    : "This contract changes owner in one go. From here on only the guard can act on it."
                }
              />
              <p>
                <button type="button" className="link" onClick={() => setChosen(undefined)}>
                  Choose another guard
                </button>
              </p>
            </Unlock>
          ) : (
            <>
              {guards.length > 0 && (
                <Choice
                  label="Which guard takes it?"
                  value={chosen}
                  onChange={setChosen}
                  options={[
                    ...guards.map((g) => ({
                      value: g.address,
                      text: `${g.threshold} of ${g.members.length} sign, ${span(g.delay)} of waiting`,
                      note: !g.own
                        ? `made by somebody else, ${short(g.address)}`
                        : g.contracts.length
                          ? `Holds ${g.contracts.map((c) => c.name ?? short(c.address)).join(", ")}`
                          : short(g.address),
                    })),
                    { value: "new" as const, text: "A new guard" },
                  ]}
                />
              )}
              {(guards.length === 0 || chosen === "new") && (
                <NewGuard
                  person={person}
                  onMade={async (address) => {
                    await reload();
                    setChosen(address);
                  }}
                />
              )}
            </>
          )}
        </>
      )}
    </Sheet>
  );
}

/** Anybody can make a guard and write you in, so the ones you did not make come with a warning. */
function Strangers({ guard, account, name }: { guard: Membership; account: Address; name: string }) {
  const others = guard.members.filter((member) => member.address !== account);
  return (
    <p className="problem">
      You did not make this guard. {others.length === 1 ? "The other member is" : "The other members are"}{" "}
      {others.map((member, i) => (
        <span key={member.address}>
          {i > 0 && ", "}
          <Addr of={member.address} />
        </span>
      ))}
      .{" "}
      {others.length < guard.threshold
        ? "Hand it over only if you know them."
        : `${others.length === 1 ? "That member" : `Any ${guard.threshold === 1 ? "one" : guard.threshold} of them`} can do with ${name} what they like, without you.`}
    </p>
  );
}

const Stage = ({ done, children }: { done: boolean; children: string }) => (
  <li>
    <Seal kind={done ? "green" : "place"} size={78} label={done ? "Done" : "Not yet"} />
    {children}
  </li>
);

const waits = [
  { value: 120, text: "2 minutes", note: "for trying it out" },
  { value: 3600, text: "1 hour" },
  { value: 86400, text: "1 day" },
  { value: 172800, text: "2 days" },
  { value: 604800, text: "7 days" },
];

function NewGuard({ person, onMade }: { person: Person; onMade: (guard: Address) => Promise<void> }) {
  const account = person.address;
  const [others, setOthers] = useState<Person[]>([]);
  const [adding, setAdding] = useState("");
  const [problem, setProblem] = useState("");
  const [threshold, setThreshold] = useState(1);
  const [delay, setDelay] = useState(120);
  const members = [account, ...others.map((p) => p.address)];

  const add = async () => {
    setProblem("");
    const { address, problem: typo } = readAddress(adding);
    if (!address) return setProblem(typo ?? "");
    if (members.includes(address)) return setProblem("That address is on the list already.");
    try {
      const other = await readPerson(client, address);
      if (!other.entry) return setProblem("This address has no second key yet. Its owner names one under “My key”.");
      if (!other.active) return setProblem("Its second key is named but not in use yet. Its owner presses “Try the key” under “My key” once.");
      setOthers([...others, other]);
      setAdding("");
    } catch {
      setProblem("QMS testnet does not answer right now. Try again in a moment.");
    }
  };

  let made: Address | undefined;
  return (
    <>
      <h2>A new guard</h2>
      <ul className="members">
        {members.map((address) => (
          <li key={address}>
            <Seal kind="green" size={58} />
            <Addr of={address} />
            {address === account ? (
              <em>you</em>
            ) : (
              <button
                type="button"
                className="link"
                onClick={() => {
                  setOthers(others.filter((p) => p.address !== address));
                  setThreshold(Math.min(threshold, members.length - 1));
                }}
              >
                remove
              </button>
            )}
          </li>
        ))}
      </ul>
      <div className="unlock">
        <Field label="Add a member" value={adding} onChange={setAdding} onEnter={() => void add()} placeholder="0x…" problem={problem} />
        <button type="button" className="button small" disabled={!adding} onClick={() => void add()}>
          Add
        </button>
      </div>
      {members.length > 1 ? (
        <Choice
          inline
          label="How many have to sign?"
          value={threshold}
          onChange={setThreshold}
          options={members.map((_, i) => ({ value: i + 1, text: String(i + 1) }))}
        />
      ) : (
        <p className="notice">
          You are the only member. If you lose your second key and its 24 words, what this guard owns is stuck for good. A second member who
          can sign alone, such as another wallet of yours, prevents that.
        </p>
      )}
      <Choice inline label="How long does an approved action wait?" value={delay} onChange={setDelay} options={waits} />
      <Funds account={account} />
      <Unlock account={account}>
        <Press
          key="guard"
          label="Make the guard"
          run={async (say) => {
            made = await createGuard(openKey(account).key, person.active, members, threshold, delay, say);
          }}
          onDone={() => setTimeout(() => made && void onMade(made), 900)}
          note={person.active ? "The first of three steps." : "The first of three steps. It also puts your second key to use on QMS: about 11 million gas, a thousandth of a test coin."}
        />
      </Unlock>
    </>
  );
}
