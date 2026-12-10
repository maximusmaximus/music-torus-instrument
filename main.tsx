import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { InstrumentApp } from "./app";

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <InstrumentApp />
    </StrictMode>,
  );
}
