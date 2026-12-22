import { Component, StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./theme.css";
import "./tpmb.css";

/** Penangkap error render: tampilkan pesan, jangan blank putih. */
class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("TPMB render error:", error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="auth-screen no-print">
        <div className="lock-card" role="alert">
          <h2>Aplikasi mengalami kendala tampilan</h2>
          <p className="text-muted">
            Data Anda tidak hilang. Muat ulang halaman ini; bila tetap gagal,
            hubungi pengelola aplikasi dan sebutkan waktu kejadiannya.
          </p>
          <button
            type="button"
            className="btn btn-primary u-full"
            onClick={() => window.location.reload()}
          >
            Muat Ulang Halaman
          </button>
        </div>
      </div>
    );
  }
}

const rootEl = document.querySelector<HTMLElement>("[data-generated-space-root]");
if (!rootEl) throw new Error("missing generated space root element");
createRoot(rootEl).render(
  <StrictMode>
    <div className="hatch-space-root" data-generated-space-root="">
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </div>
  </StrictMode>,
);
