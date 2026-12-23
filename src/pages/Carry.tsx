import { useMemo, useState } from "react";
import type { Address } from "viem";
import { client } from "../chain/client.ts";
import { type Parcel, unpack, voteCall } from "../chain/hand.ts";
import { describe } from "../chain/look.ts";
import { isGuard } from "../chain/owner.ts";
import { send } from "../chain/send.ts";
import { guardAbi } from "../chain/abi.ts";
import { useRead } from "../state/read.ts";
import { Desk } from "../ui/Desk.tsx";
import { Press } from "../ui/Press.tsx";
import { Funds, Gate } from "../ui/Wallet.tsx";
import { Addr, Sheet, short } from "../ui/bits.tsx";

/** Somebody whose wallet is empty or broken has signed. Whoever opens this page sends it for them. */
export function Carry({ payload }: { payload: string }) {
  const parcel = useMemo(() => {
    try {
      return { parcel: unpack(payload) };
    } catch (error) {
      return { problem: (error as Error).message };
    }
  }, [payload]);

  return (
    <Desk
      aside={
        <>
          <h2>Why you got this</h2>
          <p>Somebody signed with both of their keys but can't pay the gas, perhaps because their wallet key is broken and every coin sent there is gone at once.</p>
          <p>Sending it gives you no rights and costs you the gas. The guard checks both signatures itself.</p>
        </>
      }
    >
      {parcel.parcel ? (
        <Gate title="Carry a signed letter" say="Connect any wallet with a little test QMS.">
          {(account) => <Letter account={account} parcel={parcel.parcel!} />}
        </Gate>
      ) : (
        <Sheet>
          <h1>This letter can't be read</h1>
          <p className="problem">{parcel.problem}</p>
        </Sheet>
      )}
    </Desk>
  );
}

const endings = { propose: "for this", approve: "to count an approval of this", withdraw: "to forget an approval of this" } as const;

function Letter({ account, parcel }: { account: Address; parcel: Parcel }) {
  const { guard, vote, by } = parcel;
  const [sent, setSent] = useState(false);
  const { data: calls, problem } = useRead(async () => {
    if (!(await isGuard(client, guard))) throw new Error("This letter is for something that is not a guard made by Counterseal. Don't send it.");
    const list =
      vote.what === "propose"
        ? vote.calls
        : (await client.readContract({ address: guard, abi: guardAbi, functionName: "proposal", args: [vote.id] })).calls;
    return Promise.all(list.map(async (call) => ({ call, reading: await describe(client, call) })));
  }, [parcel]);

  return (
    <Sheet>
      <h1>{sent ? "Delivered" : "Carry a signed letter"}</h1>
      <p className="deed">
        <Addr of={by.member} /> asks the guard <Addr of={guard} /> {endings[vote.what]}:
      </p>
      {problem && <p className="problem">{problem}</p>}
      {calls?.map(({ call, reading }, i) => (
        <dl key={`${call.target}-${i}`}>
          <dt>{reading.title}</dt>
          <dd>
            on <Addr of={call.target} />
          </dd>
          {reading.args.map((arg) => (
            <div key={arg.name}>
              <dt>{arg.name}</dt>
              <dd>{arg.value}</dd>
            </div>
          ))}
        </dl>
      ))}
      {sent ? (
        <p>
          <a className="button" href={`#/guard/${guard}`}>
            Open the guard {short(guard)}
          </a>
        </p>
      ) : (
        <>
          <Funds account={account} />
          <Press label="Send it" disabled={!calls} run={(say) => send(voteCall(guard, vote, by), say)} onDone={() => setTimeout(() => setSent(true), 900)} note="You pay the gas, and nothing else." />
        </>
      )}
    </Sheet>
  );
}
