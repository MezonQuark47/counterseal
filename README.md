# Counterseal

A second, quantum-safe key for your QMS address, and contracts that ask for both.

![An amber wax seal with a green counterseal pressed into its back](public/og.jpg)

QMS signs its blocks with ML-DSA-44, a signature made to hold against quantum computers. The wallets that own
the contracts on it still sign with secp256k1, which is not. On 23 December 2026 we looked at every contract with published
source on QMS testnet: of the 48 that have an owner, 44 hang from one such key.

In the twelfth century people pressed a second seal into the back of the first. That is a counterseal, and this is the same idea
for an address.

**[Open Counterseal](https://mezonquark47.github.io/counterseal/)**. It runs on QMS testnet and has not been audited.

## What you can do with it

**Name a second key.** Your browser makes an ML-DSA-44 key out of 24 words. Its fingerprint goes into a public registry, next
to your address. You keep your wallet and your address.

**Put a contract under two seals.** You hand its ownership to a guard: a small contract that acts only when enough of its
members have signed with both of their keys, and then waits in public before it does.

**Check an address.** Paste a contract or a wallet and see how many keys hold it. Behind a proxy that includes whoever can
replace the code, which owner() says nothing about.

**Rob us.** The front page shows the private key of a wallet that stands behind
[a contract](https://testnet.qmsscan.io/address/0x0baEf127D21BEDBA3abd8e6BFe15C00461709f4e). Take the contract if you can.

![The front page: the wallet's private key, and three attempts to take the contract with it, all refused](docs/rob-us.jpg)

## Try it on your own computer

```sh
npm install
npm install --prefix contracts
npm run local
```

This starts a throwaway copy of the chain, deploys everything to it and opens the site on http://localhost:5174 with a test
wallet. Nothing leaves your computer. You need Node 22.22 or newer and nothing else.

`npm run local -- --fork` starts from the real testnet instead, so that you can look at the contracts there.

## How it works

**The registry** is the one from [draft ERC-8543](https://github.com/ethereum/ERCs/pull/2313), byte for byte the code that runs
on Ethereum, Base, Arbitrum One and OP Mainnet. It keeps the hash of your second key. The wallet key can write that entry once and
never change it: whoever breaks the wallet later can try, and only leaves a mark. You can move to new words yourself. You announce it
with a secret made from the old ones, wait seven days, and finish.

**The keyring** answers one question for any contract: did the second key of this address sign this hash? It asks the registry
every time, so a key you have left behind stops working in the same block. [Till.sol](contracts/src/examples/Till.sol) shows how
to use it.

**A guard** owns contracts for up to 16 members.

- A vote is two signatures over the same EIP-712 message, one from the wallet and one from the second key.
- Anybody can send a signed vote. A member whose wallet is emptied the moment a coin arrives still has a say.
- An approved action waits for as long as the members chose, up to 30 days. After that anybody can carry it out, for 14 days.
- When the members or the rules change, approvals given under the old ones no longer count.
- Nobody owns a guard. It has no fee and can't be upgraded.

| On QMS testnet | |
| --- | --- |
| Registry | [`0x5ea1d0848523d2371fF18134fd82431BDD8DA77B`](https://testnet.qmsscan.io/address/0x5ea1d0848523d2371fF18134fd82431BDD8DA77B) |
| Keyring | [`0x5eA1B51d6D073677947e1402071A5E4A0a03a998`](https://testnet.qmsscan.io/address/0x5eA1B51d6D073677947e1402071A5E4A0a03a998) |
| Guards | [`0x5EA1eF3141b6F1D3310fA8368E34Dccb86525BA4`](https://testnet.qmsscan.io/address/0x5EA1eF3141b6F1D3310fA8368E34Dccb86525BA4) |
| Verifier | [`0x5ea104Cc8DAE578e113a93A3a6D2a15C630dfdb9`](https://testnet.qmsscan.io/address/0x5ea104Cc8DAE578e113a93A3a6D2a15C630dfdb9) |
| Practice contracts | [`0x5Ea160220855D7c6A15CE6689323F521BE3d9DFD`](https://testnet.qmsscan.io/address/0x5Ea160220855D7c6A15CE6689323F521BE3d9DFD) |

Their source is published on the explorer. The addresses follow from the code: `npm run contracts` works them out from this
source, and `npm run deploy` puts the same contracts at the same addresses on any chain that has the usual CREATE2 deployer.

| What it costs | Gas, about |
| --- | ---: |
| Name a second key | 0.09 million |
| Make a first guard, which also puts the key to use | 11.1 million |
| Hand a contract over, the accepting step | 0.9 million |
| Ask for something and approve it | 1.1 million |

At testnet's 0.1 gwei the most expensive of these is about a thousandth of a QMS.

## What it does not do

- It has not been audited, and neither has the signature verifier it builds on. Use it on testnet.
- It does not protect coins in an ordinary wallet. Those still move with the wallet key alone.
- Whether QMS would honour the registry after a break is for its governance to decide. Nobody has promised it.
- A guard whose members lose their keys keeps what it owns for good.
- Guards work through owner(). Contracts that hand out roles keep those roles.
- Other sites can't ask your second key for a signature yet.

## Tests

```sh
npm test                 # keys, words, the locked box in the browser, what people type
npm run test:contracts   # guards, keyring and verifier
npm run test:registry    # the draft's own tests, against our copy
npm run e2e              # the whole story on a throwaway chain
```

The verifier is held to vectors from NIST and from Wycheproof, neither written by its authors. The guard has 41 tests and two
invariants that random sequences of calls try to break. The end-to-end run uses the code of the site itself: it breaks a wallet key
on purpose, lets the thief try, and has the owner carry on with an empty wallet.

## What is where

| | |
| --- | --- |
| `contracts/src` | the guard, the keyring, the practice contract |
| `contracts/lib` | code by others, unchanged |
| `src/chain` | everything that talks to the chain or handles keys, without any interface |
| `src/pages`, `src/ui` | the site |
| `scripts` | deployment, the local chain, the end-to-end run, the survey of owners |
| `scene` | the wax, the vellum and the desk, modelled in Blender with Python |

The second key never leaves the browser. It is kept encrypted with your password and is in memory only while you use it. There is no
server, no account and no tracking.

[MIT](LICENSE). [Work by others](THIRD_PARTY.md) that this builds on.
