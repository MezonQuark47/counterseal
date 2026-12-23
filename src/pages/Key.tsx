import { useState } from "react";
import type { Address, Hex } from "viem";
import { bytesToHex } from "viem";
import { keyringAbi } from "../chain/abi.ts";
import { deployed, qmsTestnet } from "../chain/chain.ts";
import { client } from "../chain/client.ts";
import { explain } from "../chain/errors.ts";
import { activateCall } from "../chain/guard.ts";
import { newWords, secondKey, wordsToSeed } from "../chain/keys.ts";
import { type Person, readPerson } from "../chain/look.ts";
import { announcedAt, moveToNewWords, registerCall, registerForCall, registerTypedData } from "../chain/registry.ts";
import { type Say, send, sign } from "../chain/send.ts";
import { unlock } from "../chain/vault.ts";
import { openKey, saveKey, useKey } from "../state/keys.ts";
import { useNow, useRead } from "../state/read.ts";
import { Desk } from "../ui/Desk.tsx";
import { Press } from "../ui/Press.tsx";
import { Funds, Gate, Unlock } from "../ui/Wallet.tsx";
import { Addr, Field, Seal, Sheet, countdown, day, short } from "../ui/bits.tsx";

const chainId = qmsTestnet.id;
const MOVE_DELAY = 7 * 86400;

export function KeyPage() {
  return (
    <Desk
      aside={
        <>
          <h2>What happens here</h2>
          <p>Your browser makes a quantum-safe key out of 24 words. The key signs with ML-DSA-44, a standard since 2024.</p>
          <p>Only its fingerprint goes on the chain, into a public registry next to your address. One entry per address.</p>
          <p>
            The registry follows the draft standard{" "}
            <a href="https://github.com/ethereum/ERCs/pull/2313" target="_blank" rel="noreferrer">
              ERC-8543
            </a>{" "}
            and is, byte for byte, the one already running on Ethereum. Your 24 words work there too.
          </p>
        </>
      }
    >
      <Gate title="Name a second key" say="Connect the wallet whose address should get one.">
        {(account) => <Deed key={account} account={account} />}
      </Gate>
    </Desk>
  );
}

function Deed({ account }: { account: Address }) {
  const { data: person, problem, reload } = useRead(() => readPerson(client, account), [account], 20);
  if (!person) return <Sheet>{problem ? <p className="problem">{problem}</p> : <p>Looking in the registry…</p>}</Sheet>;
  if (person.kind === "contract") {
    return (
      <Sheet>
        <h1>This is a contract wallet</h1>
        <p className="lead">
          A contract has to name its second key itself, through its own interface. This page can only do it for ordinary wallets.
        </p>
      </Sheet>
    );
  }
  return person.entry ? <Named person={person} reload={reload} /> : <Name person={person} onDone={reload} />;
}

// ------------------------------------------------------------------ naming a key

function Name({ person, onDone }: { person: Person; onDone: () => Promise<void> }) {
  const account = person.address;
  const { state, open } = useKey(account);
  const [fresh, setFresh] = useState(state === "none");

  if (fresh) return <MakeKey account={account} title="Name a second key" onSaved={() => setFresh(false)} />;

  const register = async (say: Say) => {
    const { key, seed } = openKey(account);
    if (person.kind !== "delegated") return send(registerCall(key, seed, chainId), say);
    // code runs in this wallet, so its own transaction would not count as its key's word
    const block = await client.getBlock();
    const typed = registerTypedData(key, seed, chainId, Number(block.timestamp));
    return send(registerForCall(typed, await sign(typed, say)), say);
  };

  return (
    <Sheet>
      <h1>Name a second key</h1>
      <p className="deed">
        I, the holder of <Addr of={account} />, name a second key for this address.
        {open && <> Its mark is {short(open.key.commitment)}.</>} From this day a contract may ask me for both.
      </p>
      {person.kind === "unused" && (
        <p className="notice">
          This address has never sent a transaction, so its public key is still private. Registering sends one and publishes it. If this
          is cold storage, leave it alone until you move the coins.
        </p>
      )}
      <Funds account={account} />
      <Unlock account={account}>
        <Press label="Press the seal" run={register} onDone={() => setTimeout(() => void onDone(), 900)} note="One small transaction. An entry can't be deleted, only moved to new words." />
      </Unlock>
      <p>
        <button type="button" className="link" onClick={() => setFresh(true)}>
          Start over with new words
        </button>
      </p>
    </Sheet>
  );
}

interface MakeKeyProps {
  account: Address;
  title: string;
  /** Set when the words replace older ones: the present seed, and the password that locks it. */
  replaces?: { seed: Uint8Array; password: string };
  onSaved: () => void;
}

function MakeKey({ account, title, replaces, onSaved }: MakeKeyProps) {
  const [step, setStep] = useState<"words" | "own" | "confirm" | "password">("words");
  const [words, setWords] = useState(newWords);
  const [seen, setSeen] = useState(false);
  const [asked] = useState(() => pickThree());
  const [answers, setAnswers] = useState(["", "", ""]);
  const [own, setOwn] = useState("");
  const [password, setPassword] = useState(replaces?.password ?? "");
  const [again, setAgain] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const list = words.split(" ");
  const ready = password.length >= 10 && password === again;

  const save = async (secret: string) => {
    setBusy(true);
    setProblem("");
    try {
      const seed = wordsToSeed(secret);
      if (replaces) await saveKey(account, { seed: replaces.seed, next: seed }, replaces.password);
      else await saveKey(account, { seed }, password);
      onSaved();
    } catch (error) {
      setProblem(explain(error));
      setBusy(false);
    }
  };

  const confirm = () => {
    const wrong = asked.find((n, i) => answers[i]?.trim().toLowerCase() !== list[n]);
    if (wrong !== undefined) return setProblem(`Word ${wrong + 1} is not the one on the list.`);
    setProblem("");
    if (replaces) void save(words);
    else setStep("password");
  };

  const takeOwn = () => {
    try {
      wordsToSeed(own);
      setWords(own.trim().toLowerCase().split(/\s+/).join(" "));
      setProblem("");
      setStep("password");
    } catch (error) {
      setProblem(explain(error));
    }
  };

  return (
    <Sheet>
      <h1>{title}</h1>
      {step === "words" && (
        <>
          <p className="lead">Write these 24 words on paper, in this order. They bring the key back if this browser is lost.</p>
          <div className="words" data-seen={seen}>
            <ol>
              {list.map((word, i) => (
                <li key={`${i}-${word}`}>{seen ? word : "········"}</li>
              ))}
            </ol>
            {!seen && (
              <button type="button" className="button" onClick={() => setSeen(true)}>
                Nobody is looking, show them
              </button>
            )}
          </div>
          <div className="row">
            <button type="button" className="button" disabled={!seen} onClick={() => setStep("confirm")}>
              I have them on paper
            </button>
            {!replaces && (
              <button type="button" className="link" onClick={() => setStep("own")}>
                Use words I already have
              </button>
            )}
          </div>
        </>
      )}
      {step === "own" && (
        <>
          <p className="lead">Type the 24 words of a key you made with this standard before.</p>
          <Field label="24 words" value={own} onChange={setOwn} onEnter={takeOwn} problem={problem} long autoFocus />
          <div className="row">
            <button type="button" className="button" onClick={takeOwn}>
              Continue
            </button>
            <button type="button" className="link" onClick={() => setStep("words")}>
              Back to new words
            </button>
          </div>
        </>
      )}
      {step === "confirm" && (
        <>
          <p className="lead">Now from the paper. Three of them will do.</p>
          <div className="fields">
            {asked.map((n, i) => (
              <Field
                key={n}
                label={`Word ${n + 1}`}
                value={answers[i]!}
                autoFocus={i === 0}
                onChange={(value) => setAnswers(answers.map((a, j) => (j === i ? value : a)))}
                onEnter={confirm}
              />
            ))}
          </div>
          {problem && <p className="problem">{problem}</p>}
          <div className="row">
            <button type="button" className="button" disabled={busy} onClick={confirm}>
              {busy ? "Locking the words away" : "They match"}
            </button>
            <button
              type="button"
              className="link"
              onClick={() => {
                setProblem("");
                setStep("words");
              }}
            >
              Show the words again
            </button>
          </div>
        </>
      )}
      {step === "password" && (
        <>
          <p className="lead">Choose a password. It locks the key in this browser, and you type it whenever the key signs.</p>
          <div className="fields">
            <Field label="Password" type="password" value={password} onChange={setPassword} autoFocus hint="At least 10 characters" />
            <Field
              label="Once more"
              type="password"
              value={again}
              onChange={setAgain}
              onEnter={() => ready && !busy && void save(words)}
              problem={again.length >= password.length && password !== again ? "Not the same as the first" : undefined}
            />
          </div>
          {problem && <p className="problem">{problem}</p>}
          <div className="row">
            <button
              type="button"
              className="button"
              disabled={busy || !ready}
              onClick={() => void save(words)}
            >
              {busy ? "Locking the key" : "Lock the key"}
            </button>
          </div>
        </>
      )}
    </Sheet>
  );
}

function pickThree(): number[] {
  const picked = new Set<number>();
  while (picked.size < 3) picked.add(crypto.getRandomValues(new Uint8Array(1))[0]! % 24);
  return [...picked].sort((a, b) => a - b);
}

// ------------------------------------------------------------------ an address that has one

function Named({ person, reload }: { person: Person; reload: () => Promise<void> }) {
  const entry = person.entry!;
  const account = person.address;
  const { state, open } = useKey(account);
  const [panel, setPanel] = useState<"try" | "words" | "move" | "back">();
  const here = state === "locked" || (state === "open" && open?.key.commitment === entry.commitment);
  const show = (name: typeof panel) => setPanel(panel === name ? undefined : name);

  return (
    <>
      <Sheet>
        <div className="two-seals">
          <Seal kind="amber" size={168} label="Wallet key" />
          <Seal kind="green" size={168} label="Second key" />
        </div>
        <h1>This address has two seals</h1>
        <dl>
          <dt>Address</dt>
          <dd>
            <Addr of={account} />
          </dd>
          <dt>Second key named</dt>
          <dd>{day(entry.registeredAt)}</dd>
          <dt>Its mark</dt>
          <dd title={entry.commitment}>{short(entry.commitment)}</dd>
          <dt>On QMS</dt>
          <dd>{person.active ? "In use: contracts can ask for it" : "Named, not put to use yet"}</dd>
          <dt>In this browser</dt>
          <dd>{!here ? "Not here" : state === "open" ? "Unlocked" : "Locked"}</dd>
        </dl>
        {entry.contestedAt > 0 && (
          <p className="problem">
            On {day(entry.contestedAt)} somebody with your wallet key tried to name another key. It changed nothing. If that was not you,
            your wallet key is broken: move your coins now.
          </p>
        )}
        {!entry.keyAuthorized && (
          <p className="notice">This entry was written by code acting for the address, not by the address's own key. Some readers may not accept it.</p>
        )}
        {here && (
          <div className="row">
            <button type="button" className="button" onClick={() => show("try")}>
              Try the key
            </button>
            <button type="button" className="link" onClick={() => show("words")}>
              Check my 24 words
            </button>
            <button type="button" className="link" onClick={() => show("move")}>
              Move to new words
            </button>
            {state === "locked" && (
              <button type="button" className="link" onClick={() => show("back")}>
                I lost the password
              </button>
            )}
          </div>
        )}
      </Sheet>
      {(!here || (panel === "back" && state === "locked")) && <BringBack account={account} commitment={entry.commitment} arrives={here} />}
      {panel === "try" && here && <TryKey person={person} reload={reload} />}
      {panel === "words" && here && <CheckWords account={account} commitment={entry.commitment} />}
      {panel === "move" && here && <MoveWords account={account} nonce={entry.nonce} reload={reload} />}
    </>
  );
}

function BringBack({ account, commitment, arrives }: { account: Address; commitment: Hex; arrives: boolean }) {
  const [words, setWords] = useState("");
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const bring = async () => {
    setBusy(true);
    setProblem("");
    try {
      const seed = wordsToSeed(words);
      if (secondKey(seed, account).commitment !== commitment) throw new Error("These words make a different key, not the one this address has named.");
      await saveKey(account, { seed }, password);
    } catch (error) {
      setProblem(explain(error));
      setBusy(false);
    }
  };
  return (
    <Sheet arrives={arrives}>
      <h2>Bring the key to this browser</h2>
      <Field label="Your 24 words" value={words} onChange={setWords} long />
      <Field
        label="A password for this browser"
        type="password"
        value={password}
        onChange={setPassword}
        onEnter={() => password.length >= 10 && !busy && void bring()}
        hint="At least 10 characters"
      />
      {problem && <p className="problem">{problem}</p>}
      <div className="row">
        <button type="button" className="button" disabled={busy || password.length < 10} onClick={() => void bring()}>
          {busy ? "Locking the key" : "Bring it back"}
        </button>
      </div>
    </Sheet>
  );
}

const askChain = (account: Address, hash: Hex, signature: Hex) =>
  client.readContract({ address: deployed.keyring, abi: keyringAbi, functionName: "isSignedBy", args: [account, hash, signature] });

function TryKey({ person, reload }: { person: Person; reload: () => Promise<void> }) {
  const account = person.address;
  const [result, setResult] = useState<{ hash: Hex; signature: Hex; mine: boolean; other: boolean }>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const attempt = async () => {
    setBusy(true);
    setProblem("");
    try {
      const { key } = openKey(account);
      const random = () => crypto.getRandomValues(new Uint8Array(32));
      const hash = bytesToHex(random());
      const signature = key.sign(hash);
      const stranger = secondKey(random(), account).sign(hash);
      const [mine, other] = await Promise.all([askChain(account, hash, signature), askChain(account, hash, stranger)]);
      setResult({ hash, signature, mine, other });
    } catch (error) {
      setProblem(explain(error));
    }
    setBusy(false);
  };

  return (
    <Sheet arrives>
      <h2>Try the key</h2>
      <Unlock account={account}>
        {person.active ? (
          <>
            <p>Your key signs a random number and a contract on QMS checks it. Then a key somebody else made signs the same number.</p>
            <div className="row">
              <button type="button" className="button" disabled={busy} onClick={() => void attempt()}>
                {busy ? "Asking the chain" : result ? "Again" : "Sign and ask the chain"}
              </button>
            </div>
            {result && (
              <dl>
                <dt>The number</dt>
                <dd>{short(result.hash)}</dd>
                <dt>Your signature</dt>
                <dd>
                  {short(result.signature)}, {((result.signature.length - 2) / 2).toLocaleString("en")} bytes
                </dd>
                <dt>The chain on yours</dt>
                <dd>
                  <strong>{result.mine ? "Yes, that is the key of this address" : "No"}</strong>
                </dd>
                <dt>And on the other one</dt>
                <dd>
                  <strong>{result.other ? "Yes" : "No, that is not it"}</strong>
                </dd>
              </dl>
            )}
          </>
        ) : (
          <>
            <p>Contracts can only ask for a key that has signed on QMS once. That publishes the key itself, and proves that it works.</p>
            <Funds account={account} />
            <Press
              label="Put it to use"
              run={(say) => send(activateCall(chainId, openKey(account).key), say)}
              onDone={() => setTimeout(() => void reload(), 900)}
              note="A large transaction, 7.8 million gas. Still under a thousandth of a test coin."
            />
          </>
        )}
        {problem && <p className="problem">{problem}</p>}
      </Unlock>
    </Sheet>
  );
}

function CheckWords({ account, commitment }: { account: Address; commitment: Hex }) {
  const [words, setWords] = useState("");
  const [verdict, setVerdict] = useState<{ good: boolean; text: string }>();
  const check = () => {
    try {
      const good = secondKey(wordsToSeed(words), account).commitment === commitment;
      setVerdict({ good, text: good ? "Yes, these words bring this key back." : "These words make a different key." });
    } catch (error) {
      setVerdict({ good: false, text: explain(error) });
    }
  };
  return (
    <Sheet arrives>
      <h2>Check my 24 words</h2>
      <Field label="Type them from the paper" value={words} onChange={setWords} onEnter={check} long />
      <div className="row">
        <button type="button" className="button" onClick={check}>
          Compare
        </button>
        {verdict && <p className={verdict.good ? "good" : "problem"}>{verdict.text}</p>}
      </div>
    </Sheet>
  );
}

// ------------------------------------------------------------------ moving to new words

function MoveWords({ account, nonce, reload }: { account: Address; nonce: number; reload: () => Promise<void> }) {
  const { open } = useKey(account);
  const [password, setPassword] = useState("");
  const [checked, setChecked] = useState(false);
  const [problem, setProblem] = useState("");

  const move = open?.next && moveToNewWords(open.seed, open.next, chainId, account, nonce);
  const { data: since, reload: look } = useRead(
    async () => (move ? { at: await announcedAt(client, move.seal), time: Number((await client.getBlock()).timestamp) } : undefined),
    [move?.seal],
    20,
  );
  const now = useNow();

  if (open && !open.next && checked) {
    return <MakeKey account={account} title="Your new words" replaces={{ seed: open.seed, password }} onSaved={() => setChecked(false)} />;
  }

  const start = async () => {
    setProblem("");
    try {
      await unlock(account, password);
      setChecked(true);
    } catch (error) {
      setProblem(explain(error));
    }
  };

  const finish = async (say: Say) => {
    await unlock(account, password); // a wrong password must show before anything is sent
    await send(move!.finish, say);
    await saveKey(account, { seed: openKey(account).next! }, password);
  };
  const due = since?.at && since.at + MOVE_DELAY;

  return (
    <Sheet arrives>
      <h2>Move to new words</h2>
      <p>
        For when somebody may have seen the old ones. You announce the move, wait seven days, and finish it. Until then the old words keep
        working. Every guard sees the new key at once.
      </p>
      <Unlock account={account}>
        {!move ? (
          <>
            <Field label="Password of your second key" type="password" value={password} onChange={setPassword} problem={problem} onEnter={() => void start()} />
            <div className="row">
              <button type="button" className="button" disabled={!password} onClick={() => void start()}>
                Make new words
              </button>
            </div>
          </>
        ) : !since ? (
          <p>Looking in the registry…</p>
        ) : !due ? (
          <Press key="announce" label="Announce the move" run={(say) => send(move.announce, say)} onDone={() => void look()} note="It goes on the chain as a fingerprint. Nobody can tell whose it is." />
        ) : since.time < due ? (
          <p className="lead">Announced. You can finish the move {now < due ? `in ${countdown(due - now)}` : "with the next block"}.</p>
        ) : (
          <>
            <Field label="Password of your second key" type="password" value={password} onChange={setPassword} />
            <Press key="finish" label="Finish the move" disabled={!password} run={finish} onDone={() => setTimeout(() => void reload(), 900)} note="After this, put the new key to use once with “Try the key”." />
          </>
        )}
      </Unlock>
    </Sheet>
  );
}
