import { BaseError, ContractFunctionRevertedError, type Hex, UserRejectedRequestError, decodeErrorResult, parseAbi } from "viem";

const sentences: Record<string, string> = {
  AlreadyRegistered: "This address already has this second key.",
  BadDeadline: "The signature is too old. Try again.",
  BadSignature: "The signature does not fit the key.",
  NotRegistered: "This address has no second key yet.",
  SealTooYoung: "The seven days are not over yet.",
  SealPredatesUpdate: "The key has changed since this move was announced. Announce it again.",
  AlreadySealed: "This move is announced already.",
  WrongSecret: "These words do not belong to the key in the registry.",
  NoUsableEntry: "This address has no second key in the registry yet.",
  WrongPublicKey: "This key is not the one in the registry.",
  NotAMember: "Only a member of this guard can do that.",
  BadWalletSignature: "The wallet's signature is missing or does not fit.",
  BadKeySignature: "The second key's signature does not fit. The key may have changed, or somebody voted in the meantime.",
  BadThreshold: "The guard can't ask for more members than it has.",
  BadDelay: "The wait can be 30 days at most.",
  BadMember: "That address can't be a member, or it is listed twice.",
  KeyNotActive: "One of the members has not put its second key to use on QMS yet.",
  TooFewActiveKeys: "Not enough members have a working second key.",
  NotAllowed: "The guard's own settings always wait.",
  AlreadyProposed: "This action has been proposed already.",
  AlreadyExecuted: "This action has been carried out already.",
  AlreadyRunning: "Another action is running.",
  NotApproved: "Not enough members have approved this.",
  TooEarly: "The wait is not over yet.",
  Expired: "This action was not carried out in time. Propose it again.",
  NotOwned: "The guard does not own this contract. Hand it over first.",
  OwnableUnauthorizedAccount: "Only the contract's owner can do that.",
  UnknownProposal: "The guard does not know this action.",
};

const inner = parseAbi([
  "error Error(string)",
  "error Panic(uint256)",
  "error OwnableUnauthorizedAccount(address)",
  "error OwnableInvalidOwner(address)",
]);

const fromCall = (reason: Hex): string => {
  try {
    const { errorName, args } = decodeErrorResult({ abi: inner, data: reason });
    if (errorName === "Error") return `The contract refused: ${args[0]}`;
    return sentences[errorName] ?? `The contract refused with ${errorName}.`;
  } catch {
    return reason === "0x" ? "The contract refused and gave no reason." : `The contract refused with ${reason.slice(0, 10)}.`;
  }
};

export const wasRejected = (error: unknown): boolean =>
  (error as { code?: number }).code === 4001 ||
  (error instanceof BaseError && error.walk((e) => e instanceof UserRejectedRequestError) !== null);

/** One sentence somebody can act on. */
export function explain(error: unknown): string {
  if (wasRejected(error)) return "You said no in your wallet. Nothing was sent.";
  if (error instanceof BaseError) {
    const revert = error.walk((e) => e instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    if (revert) {
      const name = revert.data?.errorName;
      if (name === "CallFailed") return fromCall(revert.data?.args?.[1] as Hex);
      return (name && sentences[name]) || (revert.reason ? `The contract refused: ${revert.reason}` : "The contract refused this.");
    }
    if (/insufficient funds/i.test(error.message)) return "This wallet has too little QMS for the gas.";
    if (/fetch failed|HTTP request failed|timed out/i.test(error.message)) return "QMS testnet does not answer right now. Try again in a moment.";
    return error.shortMessage;
  }
  return error instanceof Error ? error.message : String(error);
}
