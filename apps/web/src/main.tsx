import { Component, StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import "./styles.css";

// Dark by default; a saved light choice applies before first paint.
if (localStorage.getItem("tg-theme") === "light") document.documentElement.dataset.theme = "light";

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
