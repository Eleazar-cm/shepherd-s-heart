import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { initInstallPrompt } from "@/lib/install";
import { registerServiceWorker } from "@/lib/registerServiceWorker";

initInstallPrompt();
registerServiceWorker();

createRoot(document.getElementById("root")!).render(<App />);
