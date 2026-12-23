import { type ReactNode, useEffect, useState } from "react";
import { getAddress, isAddress } from "viem";
import { Builders } from "./pages/Builders.tsx";
import { Carry } from "./pages/Carry.tsx";
import { Check } from "./pages/Check.tsx";
import { Contracts } from "./pages/Contracts.tsx";
import { GuardPage } from "./pages/Guard.tsx";
import { Home } from "./pages/Home.tsx";
import { KeyPage } from "./pages/Key.tsx";
import { Numbers } from "./pages/Numbers.tsx";
import { WalletButton } from "./ui/Wallet.tsx";

const readHash = () => location.hash.replace(/^#\/?/, "").split("/");

function useRoute(): string[] {
  const [route, setRoute] = useState(readHash);
  useEffect(() => {
    const change = () => {
      setRoute(readHash());
      scrollTo(0, 0);
    };
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  return route;
}

const pages = [
  ["key", "My key"],
  ["contracts", "My contracts"],
  ["check", "Check an address"],
  ["builders", "For builders"],
] as const;

/** True once the front page has been scrolled past its film. */
function usePast(watching: boolean): boolean {
  const [past, setPast] = useState(false);
  useEffect(() => {
    if (!watching) return setPast(false);
    const look = () => setPast((document.querySelector(".story")?.getBoundingClientRect().bottom ?? 1e6) < innerHeight * 0.45);
    addEventListener("scroll", look, { passive: true });
    return () => removeEventListener("scroll", look);
  }, [watching]);
  return past;
}

export function App() {
  const [page = "", rest = ""] = useRoute();
  const address = isAddress(rest, { strict: false }) ? getAddress(rest) : undefined;

  useEffect(() => {
    const name = pages.find(([id]) => id === page)?.[1] ?? { guard: "Guard", numbers: "Who uses it", carry: "A signed letter" }[page];
    document.title = name ? `${name} · Counterseal` : "Counterseal: a second key for your QMS address";
  }, [page]);

  const home = !["key", "contracts", "check", "builders", "carry", "numbers"].includes(page) && !(page === "guard" && address);
  const solid = usePast(home);

  let content: ReactNode;
  if (page === "key") content = <KeyPage />;
  else if (page === "contracts") content = <Contracts start={address} />;
  else if (page === "guard" && address) content = <GuardPage key={address} address={address} />;
  else if (page === "check") content = <Check key={rest} start={address} />;
  else if (page === "builders") content = <Builders />;
  else if (page === "numbers") content = <Numbers />;
  else if (page === "carry") content = <Carry key={rest} payload={rest} />;
  else content = <Home />;

  return (
    <>
      <header className="top" data-stays={home ? (solid ? "solid" : "clear") : undefined}>
        <a className="brand" href="#/">
          Counterseal
        </a>
        <nav aria-label="Pages">
          {pages.map(([id, name]) => (
            <a key={id} href={`#/${id}`} aria-current={page === id || (page === "guard" && id === "contracts") ? "page" : undefined}>
              {name}
            </a>
          ))}
        </nav>
        <WalletButton />
      </header>
      {content}
    </>
  );
}
