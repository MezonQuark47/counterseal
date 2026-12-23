import { type ReactNode, useEffect, useRef } from "react";
import type { Address } from "viem";
import { guardAbi, guardFactoryAbi } from "../chain/abi.ts";
import { deployed } from "../chain/chain.ts";
import { client } from "../chain/client.ts";
import survey from "../chain/survey.json";
import { registrations } from "../chain/usage.ts";
import { useRead } from "../state/read.ts";
import { Sheet } from "../ui/bits.tsx";
import { Film } from "../ui/film.ts";
import { REPO } from "./Builders.tsx";
import { Canary, facts as canary } from "./Canary.tsx";
import { Lookup } from "./Check.tsx";

const REST = 17; // the still the page opens with; the mouse turns the seal between 0 and 34

const smooth = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

export function Home() {
  return (
    <>
      <Story />
      <div className="desk home">
        <main>
          <Sheet>
            <h2>How many keys hold it?</h2>
            <Lookup
              examples={[
                { text: "the busiest contract on QMS", address: survey.busiest as Address },
                ...(canary ? [{ text: "the one whose key we gave away", address: canary.contract }] : []),
              ]}
            />
          </Sheet>
        </main>
        <aside>
          <p className="figure">
            {survey.oneKey} of {survey.owned}
          </p>
          <p>
            contracts with an owner on QMS testnet hang from one wallet key. We looked at all {survey.published} with published source on{" "}
            {survey.date}.
          </p>
          <Counters />
        </aside>
        <Canary />
      </div>
      <Closing />
    </>
  );
}

interface ChapterProps {
  from: number;
  to: number;
  children: ReactNode;
}

/** Text that is visible while the film shows the stills `from` to `to`. */
const Chapter = ({ from, to, children }: ChapterProps) => (
  <section className="chapter" data-from={from} data-to={to}>
    {children}
  </section>
);

function Story() {
  const strip = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const film = new Film(canvas.current!, REST);
    const chapters = [...strip.current!.querySelectorAll<HTMLElement>(".chapter")].map((element) => ({
      element,
      from: Number(element.dataset.from),
      to: Number(element.dataset.to),
    }));
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let mouse = 0;
    let at = REST;
    let frame = 0;

    const tick = () => {
      frame = requestAnimationFrame(tick);
      const box = strip.current!.getBoundingClientRect();
      if (box.bottom < -50) return;
      const progress = Math.min(1, Math.max(0, -box.top / (box.height - innerHeight)));
      const told = REST + (film.last - REST) * Math.min(1, progress / 0.93);
      const turn = calm ? 0 : mouse * 16 * (1 - smooth(0.015, 0.09, progress));
      const target = Math.max(0, told + turn);
      at = calm || Math.abs(target - at) < 0.02 ? target : at + (target - at) * 0.13;
      film.show(at);
      for (const { element, from, to } of chapters) {
        const shown = Math.min(smooth(from, from + 7, told), 1 - smooth(to - 7, to, told));
        element.style.opacity = String(shown);
        element.style.transform = `translateY(${calm ? 0 : (told < (from + to) / 2 ? 1 - shown : shown - 1) * 28}px)`;
        element.style.visibility = shown < 0.01 ? "hidden" : "visible";
      }
    };
    const move = (event: PointerEvent) => {
      mouse = (event.clientX / innerWidth) * 2 - 1;
    };
    addEventListener("pointermove", move);
    addEventListener("resize", film.fit);
    tick();
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener("pointermove", move);
      removeEventListener("resize", film.fit);
      film.stop();
    };
  }, []);

  return (
    <div className="story" ref={strip}>
      <div className="screen">
        <canvas ref={canvas} aria-hidden="true" />
        <Chapter from={-20} to={44}>
          <h1>Your address needs a second seal</h1>
          <p>Counterseal ties a quantum-safe key to your QMS address, and makes your contracts ask for both.</p>
          <div className="row">
            <a className="button brass" href="#/key">
              Name my second key
            </a>
            <a className="link" href="#/check">
              Check an address
            </a>
          </div>
        </Chapter>
        <Chapter from={52} to={92}>
          <h2>The front breaks first</h2>
          <p>
            Your wallet rests on a single curve, secp256k1. A large quantum computer could work the private key out of the public one, and your
            first transaction already published it.
          </p>
        </Chapter>
        <Chapter from={106} to={158}>
          <h2>So we seal the back</h2>
          <p>
            In the twelfth century careful people pressed a second seal into the back of the first. Yours is ML-DSA-44, the signature QMS already
            puts on its blocks.
          </p>
        </Chapter>
        <Chapter from={168} to={400}>
          <h2>Nothing leaves without both</h2>
          <p>
            Hand a contract to a guard. From then on every move its owner may make needs your wallet and your second key, and waits in the open
            before it happens.
          </p>
          <div className="row">
            <a className="button brass" href="#/contracts">
              Put a contract under two seals
            </a>
          </div>
        </Chapter>
      </div>
    </div>
  );
}

function Counters() {
  const { data } = useRead(async () => {
    const guards = await client.readContract({ address: deployed.guardFactory, abi: guardFactoryAbi, functionName: "guards" });
    const [held, named] = await Promise.all([
      Promise.all(guards.map((guard) => client.readContract({ address: guard, abi: guardAbi, functionName: "contracts" }))),
      registrations().catch(() => undefined),
    ]);
    return { named, guards: guards.length, held: held.flat().length };
  }, []);
  if (!data) return null;
  return (
    <dl className="counters">
      {data.named !== undefined && (
        <>
          <dt>{data.named.toLocaleString("en")}</dt>
          <dd>
            <a href="#/numbers">{data.named === 1 ? "address has" : "addresses have"} a second key</a>
          </dd>
        </>
      )}
      <dt>{data.guards.toLocaleString("en")}</dt>
      <dd>{data.guards === 1 ? "guard" : "guards"} on duty</dd>
      <dt>{data.held.toLocaleString("en")}</dt>
      <dd>{data.held === 1 ? "contract" : "contracts"} under two seals</dd>
    </dl>
  );
}

function Closing() {
  return (
    <footer className="closing">
      <p>
        On QMS testnet. Not audited yet. Made by{" "}
        <a href="https://mezonquark.dev" target="_blank" rel="noreferrer">
          MezonQuark
        </a>
        .
      </p>
      <nav aria-label="More">
        <a href="#/numbers">Who uses it</a>
        <a href="#/builders">For builders</a>
        <a href={REPO} target="_blank" rel="noreferrer">
          Source code
        </a>
        <a href="https://qms.finance" target="_blank" rel="noreferrer">
          QMS
        </a>
      </nav>
    </footer>
  );
}
