import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import "./app/standin-tokens.css";

/**
 * The look's shared styles (tokens, element defaults, components) come from web/src/styles/index.css, which the
 * kit part writes. Until it lands this glob finds nothing and the frame runs on app/standin-tokens.css alone;
 * once it lands its values load after the stand-in and win.
 */
import.meta.glob("./styles/index.css", { eager: true });

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
