import type { Address, Hex, PublicClient } from "viem";
import { registryAbi } from "./abi.ts";
import { deployed } from "./chain.ts";
import { ML_DSA_44, type SecondKey, rotationHash, rotationSecret, sealHash, secondKey } from "./keys.ts";

export interface Entry {
  commitment: Hex;
  rotationHash: Hex;
  registeredAt: number;
  updatedAt: number;
  nonce: number;
  alg: number;
  /** False if code acting for the account wrote the entry, not the account's own key. */
  keyAuthorized: boolean;
  /** When somebody with the wallet key tried to register a different key, or 0. */
  contestedAt: number;
}

export async function readEntry(client: PublicClient, account: Address): Promise<Entry | undefined> {
  const e = await client.readContract({
    address: deployed.registry,
    abi: registryAbi,
    functionName: "entryOf",
    args: [account],
    blockTag: "latest",
  });
  if (e.registeredAt === 0n) return undefined;
  return {
    ...e,
    registeredAt: Number(e.registeredAt),
    updatedAt: Number(e.updatedAt),
    contestedAt: Number(e.contestedAt),
  };
}

export type AccountKind = "plain" | "unused" | "delegated" | "contract";

/** `unused` has never sent a transaction, so its public key is still private and registering would publish it. */
export async function accountKind(client: PublicClient, account: Address): Promise<AccountKind> {
  const [code, sent] = await Promise.all([
    client.getCode({ address: account }),
    client.getTransactionCount({ address: account }),
  ]);
  if (code?.toLowerCase().startsWith("0xef0100")) return "delegated";
  if (code && code !== "0x") return "contract";
  return sent === 0 ? "unused" : "plain";
}

const firstRotation = (seed: Uint8Array, chainId: number, account: Address) =>
  rotationHash(chainId, deployed.registry, account, rotationSecret(seed, chainId, account, 0));

export const registerCall = (key: SecondKey, seed: Uint8Array, chainId: number) =>
  ({
    address: deployed.registry,
    abi: registryAbi,
    functionName: "register",
    args: [ML_DSA_44, key.commitment, firstRotation(seed, chainId, key.account)],
  }) as const;

/** What a wallet with EIP-7702 code signs instead. Its own transaction would count as written by that code. */
export function registerTypedData(key: SecondKey, seed: Uint8Array, chainId: number, blockTime: number) {
  return {
    domain: { name: "PQRecoveryRegistry", version: "1", chainId, verifyingContract: deployed.registry },
    types: {
      Register: [
        { name: "account", type: "address" },
        { name: "alg", type: "uint8" },
        { name: "commitment", type: "bytes32" },
        { name: "rotationHash", type: "bytes32" },
        { name: "deadline", type: "uint256" },
      ],
    },
    primaryType: "Register",
    message: {
      account: key.account,
      alg: ML_DSA_44,
      commitment: key.commitment,
      rotationHash: firstRotation(seed, chainId, key.account),
      deadline: BigInt(blockTime + 3600),
    },
  } as const;
}

export const registerForCall = (data: ReturnType<typeof registerTypedData>, signature: Hex) =>
  ({
    address: deployed.registry,
    abi: registryAbi,
    functionName: "registerFor",
    args: [
      data.message.account,
      data.message.alg,
      data.message.commitment,
      data.message.rotationHash,
      data.message.deadline,
      signature,
    ],
  }) as const;

/** Everything a move to new words needs. `nonce` is the entry's present one. */
export function moveToNewWords(seed: Uint8Array, next: Uint8Array, chainId: number, account: Address, nonce: number) {
  const { commitment } = secondKey(next, account);
  const secret = rotationSecret(seed, chainId, account, nonce);
  const nextRotationHash = rotationHash(
    chainId,
    deployed.registry,
    account,
    rotationSecret(next, chainId, account, nonce + 1),
  );
  const seal = sealHash(chainId, deployed.registry, { account, commitment, nextRotationHash, secret });
  const registry = { address: deployed.registry, abi: registryAbi } as const;
  return {
    seal,
    announce: { ...registry, functionName: "seal", args: [seal] },
    finish: {
      ...registry,
      functionName: "rotate",
      args: [account, ML_DSA_44, commitment, nextRotationHash, secret],
    },
  } as const;
}

export const announcedAt = async (client: PublicClient, seal: Hex): Promise<number> =>
  Number(await client.readContract({ address: deployed.registry, abi: registryAbi, functionName: "sealedAt", args: [seal] }));
