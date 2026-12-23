import { guardFactoryAbi } from "../chain/abi.ts";
import { deployed } from "../chain/chain.ts";
import { client } from "../chain/client.ts";
import { accountUrl } from "../chain/explorer.ts";
import { OURS, readDeeds, usersOf } from "../chain/usage.ts";
import { useNow, useRead } from "../state/read.ts";
import { Desk } from "../ui/Desk.tsx";
import { Addr, Sheet, when } from "../ui/bits.tsx";

const SHOWN = 40;

export function Numbers() {
  const now = useNow();
  const { data: deeds, problem } = useRead(
    async () => readDeeds(await client.readContract({ address: deployed.guardFactory, abi: guardFactoryAbi, functionName: "guards" })),
    [],
  );
  const users = deeds && usersOf(deeds, now);
  return (
    <Desk
      aside={
        <>
          <h2>How it is counted</h2>
          <p>
            An address counts once if it named a second key, put it to use, made a guard or a practice contract, or approved an action in the
            last 30 days.
          </p>
          <p>The two wallets we test with are on the list, but not in the number.</p>
          <p>
            All of it comes from the events of{" "}
            <a href={accountUrl(deployed.registry)} target="_blank" rel="noreferrer">
              the registry
            </a>{" "}
            and the other contracts, read when this page opens.
          </p>
        </>
      }
    >
      <Sheet>
        <h1>Who uses it</h1>
        {problem && <p className="problem">{problem}</p>}
        {!deeds && !problem && <p>Asking the block explorer…</p>}
        {deeds && (
          <>
            {users ? (
              <p className="lead">
                <strong className="figure">{users.toLocaleString("en")}</strong> {users === 1 ? "address" : "addresses"} in the last 30 days
              </p>
            ) : (
              <p className="lead">Nobody but us in the last 30 days. It opened on 23 December 2026.</p>
            )}
            <ol className="deeds">
              {deeds.slice(0, SHOWN).map((deed) => (
                <li key={`${deed.tx}-${deed.what}`}>
                  <time>{when(deed.time)}</time>
                  <Addr of={deed.account} />
                  <span>
                    {deed.what}
                    {OURS.includes(deed.account) && <small>ours</small>}
                  </span>
                </li>
              ))}
            </ol>
            {deeds.length > SHOWN && <p className="note">The newest {SHOWN} of {deeds.length.toLocaleString("en")}.</p>}
          </>
        )}
      </Sheet>
    </Desk>
  );
}
