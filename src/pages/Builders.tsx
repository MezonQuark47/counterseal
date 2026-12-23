import type { Address } from "viem";
import till from "../../contracts/src/examples/Till.sol?raw";
import { deployed } from "../chain/chain.ts";
import { Desk } from "../ui/Desk.tsx";
import { Addr, Sheet } from "../ui/bits.tsx";

export const REPO = "https://github.com/MezonQuark47/counterseal";

const contracts: { name: string; address: Address; what: string }[] = [
  { name: "Registry", address: deployed.registry, what: "Which address has named which key. Draft ERC-8543, the same code as on Ethereum." },
  { name: "Keyring", address: deployed.keyring, what: "Tells any contract whether the second key of an address signed a hash." },
  { name: "Guards", address: deployed.guardFactory, what: "Makes guards and remembers which ones it made." },
  { name: "Verifier", address: deployed.verifier, what: "Checks ML-DSA-44 signatures, FIPS 204." },
  { name: "Practice", address: deployed.practiceFactory, what: "Makes small contracts to try a handover with." },
];

export function Builders() {
  return (
    <Desk
      aside={
        <>
          <h2>Why on QMS</h2>
          <p>QMS signs its blocks with ML-DSA-44. The accounts that own its contracts still sign with secp256k1.</p>
          <p>Counterseal brings the signature the chain trusts to the people who use it, without a new wallet or a new address.</p>
          <p>
            Everything is open source, under MIT.{" "}
            <a href={REPO} target="_blank" rel="noreferrer">
              Read the code
            </a>
          </p>
        </>
      }
    >
      <Sheet>
        <h1>Ask for the second key in your own contract</h1>
        <p className="lead">One call, answered with yes or no.</p>
        <pre>
          <code>{till.slice(till.indexOf("interface")).trim()}</code>
        </pre>
        <p>
          A withdrawal from this one costs about 850,000 gas, almost all of it for checking the signature. That is an ordinary ML-DSA-44
          signature over the 32 bytes of the hash, 2,420 bytes long.
        </p>
        <p>Always put the chain, your contract, the sender and a counter into the hash. The keyring binds nothing on its own.</p>
      </Sheet>
      <Sheet>
        <h2>Where it is</h2>
        <ul className="addresses">
          {contracts.map((contract) => (
            <li key={contract.name}>
              <strong>{contract.name}</strong>
              <Addr of={contract.address} full />
              <span>{contract.what}</span>
            </li>
          ))}
        </ul>
        <p>None of them has an owner. The addresses come from the code itself, so they are the same on every chain.</p>
      </Sheet>
      <Sheet>
        <h2>What it does not do</h2>
        <ul className="plain">
          <li>It has not been audited. That includes the signature verifier we build on. Testnet only.</li>
          <li>It does not protect coins in an ordinary wallet. Those still move with the wallet key alone.</li>
          <li>Whether QMS would honour the registry after a break is for its governance to decide. Nobody has promised it.</li>
          <li>A guard whose members lose their keys keeps what it owns for good.</li>
          <li>Guards work with contracts that have an owner() function. Roles come later.</li>
          <li>Other sites can't ask your second key for a signature yet. The script for that is planned for 1 March.</li>
        </ul>
      </Sheet>
      <Sheet>
        <h2>The next 90 days</h2>
        <dl className="plan">
          <dt>31 December 2026</dt>
          <dd>Registry, guards and this site on QMS testnet, with open code.</dd>
          <dt>30 January 2027</dt>
          <dd>More addresses than the 160 that Ethereum's registry had on 23 December 2026. The contracts reviewed by somebody outside.</dd>
          <dt>1 March 2027</dt>
          <dd>Guards used by at least three teams on QMS testnet. A small script with which any app can ask its users for the second key.</dd>
          <dt>31 March 2027</dt>
          <dd>The first wallet or bridge reads the registry. Contracts ready for QMS mainnet.</dd>
        </dl>
      </Sheet>
    </Desk>
  );
}
