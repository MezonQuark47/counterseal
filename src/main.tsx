import "@fontsource-variable/texturina/standard.css";
import "./style.css";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { lookForWallets } from "./state/wallet.ts";

if (import.meta.env.DEV) await import("./dev/testWallet.ts");
lookForWallets();
createRoot(document.getElementById("root")!).render(<App />);
