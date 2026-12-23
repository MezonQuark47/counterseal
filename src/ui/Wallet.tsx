import { type ReactNode, useState } from "react";
import { type Address, formatEther } from "viem";
import { FAUCET, qmsTestnet } from "../chain/chain.ts";
import { client } from "../chain/client.ts";
import { explain } from "../chain/errors.ts";
import { lockKey, unlockKey, useKey } from "../state/keys.ts";
import { useRead } from "../state/read.ts";
import { type FoundWallet, connect, connection, disconnect, found, switchToQms } from "../state/wallet.ts";
import { Addr, Field, Popover, Sheet, short } from "./bits.tsx";

export function WalletList({ onDone }: { onDone?: () => void }) {
  const wallets = found.use();
  const [asking, setAsking] = useState("");
  const [problem, setProblem] = useState("");
  const pick = async (wallet: FoundWallet) => {
    setProblem("");
    setAsking(wallet.id);
    try {
      await connect(wallet);
      onDone?.();
    } catch (error) {
      setProblem(explain(error));
    }
    setAsking("");
  };
  if (wallets.length === 0) return <p>No wallet found in this browser. MetaMask, Rabby and other Ethereum wallets work.</p>;
  return (
    <ul className="wallets">
      {wallets.map((wallet) => (
        <li key={wallet.id}>
          <button type="button" onClick={() => void pick(wallet)}>
            {wallet.icon && <img src={wallet.icon} alt="" width={28} height={28} />}
            {asking === wallet.id ? `Answer in ${wallet.name}` : wallet.name}
          </button>
        </li>
      ))}
      {problem && <li className="problem">{problem}</li>}
    </ul>
  );
}

export function WalletButton() {
  const { account, chainId } = connection.use();
  if (!account) {
    return (
      <Popover button="Connect wallet">
        {(close) => (
          <>
            <p>Choose a wallet</p>
            <WalletList onDone={close} />
          </>
        )}
      </Popover>
    );
  }
  const elsewhere = chainId !== qmsTestnet.id;
  return (
    <Popover button={elsewhere ? "Wrong network" : short(account)}>
      {(close) => <AccountMenu account={account} elsewhere={elsewhere} close={close} />}
    </Popover>
  );
}

function AccountMenu({ account, elsewhere, close }: { account: Address; elsewhere: boolean; close: () => void }) {
  const { data: balance } = useRead(() => client.getBalance({ address: account }), [account], 15);
  const { state } = useKey(account);
  const [problem, setProblem] = useState("");
  const move = async () => {
    setProblem("");
    try {
      await switchToQms();
    } catch (error) {
      setProblem(explain(error));
    }
  };
  return (
    <>
      <p>
        <Addr of={account} />
      </p>
      <p>
        {balance === undefined ? "…" : `${Number(formatEther(balance)).toLocaleString("en", { maximumFractionDigits: 4 })} QMS`}
        {" · "}
        <a href={FAUCET} target="_blank" rel="noreferrer">
          Faucet
        </a>
      </p>
      {elsewhere && (
        <button type="button" className="button small" onClick={() => void move()}>
          Switch to QMS testnet
        </button>
      )}
      {elsewhere && problem && <p className="problem">{problem}</p>}
      {state === "open" && (
        <button type="button" className="link" onClick={() => lockKey(account)}>
          Lock my second key
        </button>
      )}
      <button
        type="button"
        className="link"
        onClick={() => {
          disconnect();
          close();
        }}
      >
        Disconnect
      </button>
    </>
  );
}

/** Shows `children` once there is an account to show them for. */
export function Gate({ title, say, children }: { title: string; say: string; children: (account: Address) => ReactNode }) {
  const { account } = connection.use();
  if (account) return children(account);
  return (
    <Sheet>
      <h1>{title}</h1>
      <p className="lead">{say}</p>
      <WalletList />
    </Sheet>
  );
}

export function Funds({ account }: { account: Address }) {
  const { data: balance } = useRead(() => client.getBalance({ address: account }), [account], 15);
  if (balance !== 0n) return null;
  return (
    <p className="notice">
      This wallet has no test QMS for the gas yet.{" "}
      <a href={FAUCET} target="_blank" rel="noreferrer">
        The faucet gives you 10
      </a>
      , and this page notices when they arrive.
    </p>
  );
}

/** Asks for the password first if the second key is locked. */
export function Unlock({ account, children }: { account: Address; children: ReactNode }) {
  const { state } = useKey(account);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  if (state === "open") return children;
  if (state === "none") {
    return (
      <p className="notice">
        Your second key is not in this browser. <a href="#/key">Bring it back with your 24 words</a>
      </p>
    );
  }
  const open = async () => {
    setBusy(true);
    setProblem("");
    try {
      await unlockKey(account, password);
    } catch (error) {
      setProblem(explain(error));
    }
    setBusy(false);
  };
  return (
    <div className="unlock">
      <Field
        label="Password of your second key"
        type="password"
        value={password}
        onChange={setPassword}
        onEnter={() => void open()}
        problem={problem}
      />
      <button type="button" className="button" disabled={busy || !password} onClick={() => void open()}>
        {busy ? "Opening" : "Unlock"}
      </button>
    </div>
  );
}
