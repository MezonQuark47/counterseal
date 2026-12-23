// A wallet for `npm run local`: anvil's own published test accounts, talking to the local chain. Never part of a build.
import { type Hex, createPublicClient, createWalletClient, hexToBigInt, http, numberToHex } from "viem";
import { type PrivateKeyAccount, mnemonicToAccount } from "viem/accounts";
import { qmsTestnet } from "../chain/chain.ts";

if (import.meta.env.VITE_RPC_URL) {
  const transport = http(import.meta.env.VITE_RPC_URL);
  const node = createPublicClient({ chain: qmsTestnet, transport });
  const index = Number(new URLSearchParams(location.search).get("person") ?? 0);
  const account = mnemonicToAccount("test test test test test test test test test test test junk", {
    addressIndex: index,
  }) as unknown as PrivateKeyAccount;
  const wallet = createWalletClient({ account, chain: qmsTestnet, transport });

  const provider = {
    on() {},
    removeListener() {},
    async request({ method, params = [] }: { method: string; params?: unknown[] }): Promise<unknown> {
      if (method === "eth_accounts" || method === "eth_requestAccounts") return [account.address];
      if (method === "eth_chainId") return numberToHex(qmsTestnet.id);
      if (method === "wallet_switchEthereumChain") return null;
      if (method === "eth_signTypedData_v4") return account.signTypedData(JSON.parse(params[1] as string));
      if (method === "eth_sendTransaction") {
        const { to, data, value, gas } = params[0] as { to: Hex; data?: Hex; value?: Hex; gas?: Hex };
        return wallet.sendTransaction({
          to,
          data,
          value: value ? hexToBigInt(value) : 0n,
          gas: gas ? hexToBigInt(gas) : undefined,
        });
      }
      return node.request({ method, params } as never);
    },
  };
  const detail = { info: { rdns: "local.test", name: `Test wallet ${index + 1}`, icon: "" }, provider };
  const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail }));
  window.addEventListener("eip6963:requestProvider", announce);
}
