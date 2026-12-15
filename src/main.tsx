import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("#root element missing");

createRoot(root).render(
  <StrictMode>
    <main id="main" className="p-8">
      <h1 className="text-2xl font-semibold">Mailsieve</h1>
    </main>
  </StrictMode>,
);
