import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

/** The handful of pieces both portals share, plus the date helpers they render with. */

export const pluralize = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

export function formatCountdown(totalSeconds) {
  const safe = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
}

const time = (value, options) => new Date(value).toLocaleTimeString([], options);

export const formatClock = (value) => time(value, { hour: "2-digit", minute: "2-digit" });
export const formatClockWithSeconds = (value) =>
  time(value, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
export const formatDay = (value) =>
  new Date(value).toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" });
export const formatDateTime = (value) => new Date(value).toLocaleString();

/**
 * A single self-hiding notification. Returns the element to drop into the page,
 * which is simpler than a context provider when only one page uses it at a time.
 */
export function useToast() {
  const [toast, setToast] = useState({ message: "", type: "success", visible: false });
  const timerRef = useRef(null);

  const notify = useCallback((message, type = "success") => {
    clearTimeout(timerRef.current);
    setToast({ message, type, visible: true });
    timerRef.current = setTimeout(() => setToast((current) => ({ ...current, visible: false })), 3000);
  }, []);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  // Stays mounted so the slide-in transition has a frame to animate from.
  const toastElement = (
    <div className={`toast ${toast.type}${toast.visible ? " show" : ""}`} role="status" aria-live="polite">
      {toast.message}
    </div>
  );

  return { notify, toastElement };
}

/** Sign in / register. `onSubmit(mode, email, password)` rejects with a message to show. */
export function AuthScreen({ brand, emailPlaceholder, altHref, altLabel, onSubmit }) {
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    setPending(true);
    try {
      await onSubmit(mode, email, password);
    } catch (problem) {
      setError(problem.message);
    } finally {
      setPending(false);
    }
  };

  return (
    <section className="screen">
      <div className="auth-card">
        <div className="auth-brand">
          <span>{brand}</span>
          <h2>Welcome Back</h2>
        </div>

        <div className="auth-tabs">
          {[
            ["login", "Sign In"],
            ["register", "Register"],
          ].map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={`auth-tab${mode === value ? " active" : ""}`}
              onClick={() => {
                setMode(value);
                setError("");
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label" htmlFor="auth-email">
              Email
            </label>
            <input
              id="auth-email"
              className="form-input"
              type="email"
              autoComplete="email"
              placeholder={emailPlaceholder}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="auth-password">
              Password
            </label>
            <input
              id="auth-password"
              className="form-input"
              type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              placeholder="••••••••"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </div>

          <button type="submit" className="btn btn-primary" disabled={pending}>
            {pending ? "Please wait..." : mode === "login" ? "Sign In" : "Create Account"}
          </button>

          {error && <div className="error-msg">{error}</div>}
        </form>

        <div className="auth-alt">
          <Link to={altHref}>{altLabel}</Link>
        </div>
      </div>
    </section>
  );
}

export function PortalHeader({ brand, email, onSignOut }) {
  return (
    <header className="header">
      <div className="header-brand">{brand}</div>
      <div className="header-right">
        <span className="header-email">{email}</span>
        <button type="button" className="btn-logout" onClick={onSignOut}>
          Logout
        </button>
      </div>
    </header>
  );
}
