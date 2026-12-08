import { Component, useCallback, useEffect, useRef, useState } from "react";

/* ---------- loading data with error handling ---------- */
export function useAsync(fn, deps) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const run = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(fn, deps);
  const reload = useCallback(async () => {
    const id = ++run.current;
    setState(s => ({ ...s, loading: true, error: null }));
    try {
      const data = await load();
      if (id === run.current) setState({ data, error: null, loading: false });
    } catch (error) {
      if (id === run.current) setState(s => ({ ...s, error, loading: false }));
    }
  }, [load]);
  useEffect(() => { reload(); }, [reload]);
  return { ...state, reload };
}

export function Loading({ text = "Loading..." }) {
  return <div className="loading" role="status"><span className="spinner" aria-hidden="true" /> {text}</div>;
}

export function Alert({ kind = "error", children, onClose }) {
  // nothing to say (empty text, or only empty parts) -> no box at all
  const parts = Array.isArray(children) ? children : [children];
  if (!parts.some(c => c !== "" && c != null && c !== false && c !== " ")) return null;
  return (
    <div className={"alert " + kind} role={kind === "error" ? "alert" : "status"}>
      <div>{children}</div>
      {onClose && <button type="button" className="alert-x" onClick={onClose} aria-label="Close">×</button>}
    </div>
  );
}

export function ErrorBox({ error, onRetry }) {
  if (!error) return null;
  return (
    <Alert kind="error">
      {error.message || String(error)}
      {onRetry && <> <button type="button" className="btn sm" onClick={onRetry}>Try again</button></>}
    </Alert>
  );
}

export function Field({ label, error, hint, children, wide }) {
  return (
    <div className={"field" + (wide ? " wide" : "") + (error ? " has-error" : "")}>
      <label>{label}{children}</label>
      {error ? <small className="err">{error}</small> : hint ? <small>{hint}</small> : null}
    </div>
  );
}

export function Modal({ title, onClose, children }) {
  useEffect(() => {
    const k = e => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-h"><h2>{title}</h2><button type="button" className="alert-x" onClick={onClose} aria-label="Close">×</button></div>
        {children}
      </div>
    </div>
  );
}

/* ---------- catches any crash so the whole screen does not go blank ---------- */
export class ErrorBoundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) { console.error(error, info); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="center-page">
        <div className="card narrow">
          <h1>Something went wrong</h1>
          <p className="muted">This screen had a problem. Your saved records are safe.</p>
          <pre className="errpre">{String(this.state.error.message || this.state.error)}</pre>
          <button className="btn primary" onClick={() => { this.setState({ error: null }); window.location.assign("/"); }}>Go to the dashboard</button>
        </div>
      </div>
    );
  }
}
