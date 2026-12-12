import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root");
// No StrictMode: its double-run of effects in development would open two live interview connections.
createRoot(root).render(<App />);
