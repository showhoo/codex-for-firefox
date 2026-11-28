import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { applyLanguageOverride } from "../../i18n";
import App from "./App";
import "./popup.css";
import "./compact.css";

const root = document.getElementById("root");
if (!root) throw new Error("Popup root element is missing");

// The stored language override must be active before the first render.
void applyLanguageOverride().then(() => {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
