import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { resolveLanguage, setLanguage } from "./i18n";
import "./styles.css";

void setLanguage(resolveLanguage("system")).finally(() => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
