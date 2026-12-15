import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { cleanupLegacyStorage } from "./lib/legacy-storage";
import "./index.css";

cleanupLegacyStorage();

const root = document.getElementById("root");
if (!root) throw new Error("#root element missing");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
