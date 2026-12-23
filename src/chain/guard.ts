import { type AbiParameterToPrimitiveType, type Address, type Hex, type PublicClient, hashTypedData } from "viem";
import { encodeAbiParameters, keccak256, padHex } from "viem";
import { guardAbi, guardFactoryAbi, keyringAbi } from "./abi.ts";
import { deployed } from "./chain.ts";
import type { SecondKey } from "./keys.ts";

export interface Call {
  target: Address;
  value: bigint;
  data: Hex;
}

export interface SignedBy {
  member: Address;
  wallet: Hex;
  key: Hex;
}

// Every digest a key signs is put together here. A guard's own answer is never signed, because a page that lies about
// its address could otherwise collect signatures for another guard.

const callsType = guardAbi.find((item) => item.type === "function" && item.name === "proposalId")!.inputs[0]!;

export const proposalId = (calls: readonly Call[], salt: Hex): Hex =>
  keccak256(
    encodeAbiParameters([callsType, { type: "bytes32" }], [
      calls as AbiParameterToPrimitiveType<typeof callsType>,
      salt,
    ]),
  );

const guardDomain = (chainId: number, guard: Address) => ({
  name: "Counterseal Guard",
  version: "1",
  chainId,
  verifyingContract: guard,
});

export const voteTypedData = (
  chainId: number,
  guard: Address,
  vote: { proposal: Hex; member: Address; approve: boolean; turn: bigint },
) =>
  ({
    domain: guardDomain(chainId, guard),
    types: {
      Vote: [
        { name: "proposal", type: "bytes32" },
        { name: "member", type: "address" },
        { name: "approve", type: "bool" },
        { name: "turn", type: "uint256" },
      ],
    },
    primaryType: "Vote",
    message: vote,
  }) as const;

export const adoptTypedData = (
  chainId: number,
  guard: Address,
  adopt: { target: Address; member: Address; turn: bigint },
) =>
  ({
    domain: guardDomain(chainId, guard),
    types: {
      Adopt: [
        { name: "target", type: "address" },
        { name: "member", type: "address" },
        { name: "turn", type: "uint256" },
      ],
    },
    primaryType: "Adopt",
    message: adopt,
  }) as const;

export const activationDigest = (chainId: number, key: SecondKey): Hex =>
  hashTypedData({
    domain: { name: "Counterseal Keyring", version: "1", chainId, verifyingContract: deployed.keyring },
    types: {
      Activate: [
        { name: "account", type: "address" },
        { name: "commitment", type: "bytes32" },
      ],
    },
    primaryType: "Activate",
    message: { account: key.account, commitment: key.commitment },
  });

/** Both halves of a vote are signatures of the same digest. `wallet` stays empty if the member sends it itself. */
export const signedBy = (key: SecondKey, digest: Hex, wallet: Hex = "0x"): SignedBy => ({
  member: key.account,
  wallet,
  key: key.sign(digest),
});

const turnOf = (client: PublicClient, guard: Address, subject: Hex, member: Address) =>
  client.readContract({ address: guard, abi: guardAbi, functionName: "turnOf", args: [subject, member] });

export async function voteData(
  client: PublicClient,
  chainId: number,
  guard: Address,
  id: Hex,
  member: Address,
  approve: boolean,
) {
  const turn = await turnOf(client, guard, id, member);
  return voteTypedData(chainId, guard, { proposal: id, member, approve, turn });
}

export async function adoptData(
  client: PublicClient,
  chainId: number,
  guard: Address,
  target: Address,
  member: Address,
) {
  const turn = await turnOf(client, guard, padHex(target, { size: 32 }), member);
  return adoptTypedData(chainId, guard, { target, member, turn });
}

export const proposeCall = (guard: Address, calls: readonly Call[], salt: Hex, by: SignedBy) =>
  ({ address: guard, abi: guardAbi, functionName: "propose", args: [calls, salt, by] }) as const;

export const approveCall = (guard: Address, id: Hex, by: SignedBy) =>
  ({ address: guard, abi: guardAbi, functionName: "approve", args: [id, by] }) as const;

export const withdrawCall = (guard: Address, id: Hex, by: SignedBy) =>
  ({ address: guard, abi: guardAbi, functionName: "withdraw", args: [id, by] }) as const;

export const executeCall = (guard: Address, id: Hex) =>
  ({ address: guard, abi: guardAbi, functionName: "execute", args: [id] }) as const;

export const adoptCall = (guard: Address, target: Address, by: SignedBy) =>
  ({ address: guard, abi: guardAbi, functionName: "adopt", args: [target, by] }) as const;

export const activateCall = (chainId: number, key: SecondKey) =>
  ({
    address: deployed.keyring,
    abi: keyringAbi,
    functionName: "activate",
    args: [key.account, key.publicKey, key.sign(activationDigest(chainId, key))],
  }) as const;

export const createCall = (members: readonly Address[], threshold: number, delay: number, salt: Hex) =>
  ({
    address: deployed.guardFactory,
    abi: guardFactoryAbi,
    functionName: "create",
    args: [members, threshold, delay, salt],
  }) as const;

export const activateAndCreateCall = (
  chainId: number,
  key: SecondKey,
  members: readonly Address[],
  threshold: number,
  delay: number,
  salt: Hex,
) =>
  ({
    address: deployed.guardFactory,
    abi: guardFactoryAbi,
    functionName: "activateAndCreate",
    args: [key.publicKey, key.sign(activationDigest(chainId, key)), members, threshold, delay, salt],
  }) as const;
