import { Component, StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import "./styles.css";

// Dark by default; a saved light choice applies before first paint.
if (localStorage.getItem("tg-theme") === "light") document.documentElement.dataset.theme = "light";
const savedLanguage = localStorage.getItem("tg-language");
if (savedLanguage) document.documentElement.lang = savedLanguage;
const textSizes: Record<string, string> = { small: "0.9rem", medium: "0.97rem", large: "1.06rem" };
document.documentElement.style.setProperty("--msg-size", textSizes[localStorage.getItem("tg-text-size") ?? "medium"] ?? "0.97rem");
if (localStorage.getItem("tg-animations") === "off") document.documentElement.classList.add("reduce-animations");

class Fallback extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError = () => ({ broken: true });
  override render() {
    if (!this.state.broken) return this.props.children;
    return (
      <main className="empty">
        <h1>This page stopped working</h1>
        <p>Your chats are safe. Reload to carry on.</p>
        <button className="main" onClick={() => location.reload()}>Reload</button>
      </main>
    );
  }
}

createRoot(document.getElementById("root")!).render(<StrictMode><Fallback><App /></Fallback></StrictMode>);
