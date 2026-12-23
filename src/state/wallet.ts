import { type Address, type EIP1193Provider, createWalletClient, custom, getAddress, numberToHex } from "viem";
import { qmsTestnet } from "../chain/chain.ts";
import { rpcUrl } from "../chain/client.ts";
import { wasRejected } from "../chain/errors.ts";
import { store } from "./store.ts";

export interface FoundWallet {
  id: string;
  name: string;
  icon: string;
  provider: EIP1193Provider;
}

interface Connection {
  wallet?: FoundWallet;
  account?: Address;
  chainId?: number;
}

export const found = store<FoundWallet[]>([]);
export const connection = store<Connection>({});
const remembered = "counterseal:wallet";

export function useAccount(): Address | undefined {
  return connection.use().account;
}

export function onQms(): boolean {
  return connection.get().chainId === qmsTestnet.id;
}

/** Wallets introduce themselves (EIP-6963). An older one that only sets window.ethereum is listed after a moment. */
export function lookForWallets() {
  const offer = (wallet: FoundWallet) => {
    if (found.get().some((w) => w.id === wallet.id)) return;
    found.set([...found.get(), wallet]);
    if (localStorage.getItem(remembered) === wallet.id && !connection.get().account) connect(wallet, false).catch(() => {});
  };
  window.addEventListener("eip6963:announceProvider", (event) => {
    const { info, provider } = (event as CustomEvent).detail;
    offer({ id: info.rdns, name: info.name, icon: info.icon, provider });
  });
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  setTimeout(() => {
    const provider = (window as { ethereum?: EIP1193Provider }).ethereum;
    if (provider && found.get().length === 0) offer({ id: "window.ethereum", name: "Browser wallet", icon: "", provider });
  }, 600);
}

let stopListening = () => {};

export async function connect(wallet: FoundWallet, ask = true): Promise<void> {
  const accounts = await wallet.provider.request({ method: ask ? "eth_requestAccounts" : "eth_accounts" });
  if (!accounts[0]) return;
  const chainId = Number(await wallet.provider.request({ method: "eth_chainId" }));
  connection.set({ wallet, account: getAddress(accounts[0]), chainId });
  localStorage.setItem(remembered, wallet.id);

  stopListening();
  const onAccounts = (list: Address[]) => {
    if (list[0]) connection.set({ ...connection.get(), account: getAddress(list[0]) });
    else disconnect();
  };
  const onChain = (id: string) => connection.set({ ...connection.get(), chainId: Number(id) });
  wallet.provider.on("accountsChanged", onAccounts);
  wallet.provider.on("chainChanged", onChain);
  stopListening = () => {
    wallet.provider.removeListener("accountsChanged", onAccounts);
    wallet.provider.removeListener("chainChanged", onChain);
  };
}

export function disconnect() {
  stopListening();
  localStorage.removeItem(remembered);
  connection.set({});
}

export async function switchToQms(): Promise<void> {
  const { wallet } = connection.get();
  if (!wallet) return;
  const chainId = numberToHex(qmsTestnet.id);
  const ask = () => wallet.provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
  const where = async () => Number(await wallet.provider.request({ method: "eth_chainId" }));
  try {
    await ask();
  } catch (problem) {
    if (wasRejected(problem)) throw problem;
    await wallet.provider.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId,
          chainName: qmsTestnet.name,
          nativeCurrency: qmsTestnet.nativeCurrency,
          rpcUrls: [rpcUrl],
          blockExplorerUrls: [qmsTestnet.blockExplorers.default.url],
        },
      ],
    });
    // some wallets add a network and stay where they are
    if ((await where()) !== qmsTestnet.id) await ask();
  }
  const now = await where();
  connection.set({ ...connection.get(), chainId: now });
  if (now !== qmsTestnet.id) throw new Error("Your wallet is still on another network. Switch it to QMS Testnet and try again.");
}

export function walletClient() {
  const { wallet, account } = connection.get();
  if (!wallet || !account) throw new Error("Connect a wallet first.");
  return createWalletClient({ account, chain: qmsTestnet, transport: custom(wallet.provider) });
}
