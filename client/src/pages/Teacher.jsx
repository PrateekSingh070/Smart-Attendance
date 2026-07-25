import { useCallback, useEffect, useState } from "react";
import { useSession } from "../api.js";
import { useUltrasonicBroadcast } from "../ultrasonic.js";
import {
  AuthScreen,
  PortalHeader,
  formatClock,
  formatCountdown,
  pluralize,
  useToast,
} from "../ui.jsx";
import TeacherRecords from "./TeacherRecords.jsx";

/**
 * The teacher portal has exactly three states: signed out, the dashboard, and
 * broadcasting. Keeping "which one" in a single piece of state is simpler than
 * giving each its own URL, and there is nothing worth deep-linking to.
 */
export default function Teacher() {
  const session = useSession("teacher");
  const { notify, toastElement } = useToast();
  const [live, setLive] = useState(null);

  // Memoised so the effects in Broadcast that depend on it don't re-run on
  // every render of this component.
  const exitBroadcast = useCallback(() => setLive(null), []);

  return (
    <div className="portal portal-teacher">
      {!session.signedIn ? (
        <AuthScreen
          brand="SMAT TEACHER"
          emailPlaceholder="teacher@school.edu"
          altHref="/student"
          altLabel="I'm a student →"
          onSubmit={session.signIn}
        />
      ) : live ? (
        <Broadcast session={live} api={session.api} notify={notify} onExit={exitBroadcast} />
      ) : (
        <Dashboard session={session} notify={notify} onStarted={setLive} />
      )}
      {toastElement}
    </div>
  );
}

const DURATIONS = [
  [60, "1 min"],
  [120, "2 min"],
  [300, "5 min"],
  [600, "10 min"],
  [900, "15 min"],
  [1800, "30 min"],
];

function Dashboard({ session, notify, onStarted }) {
  const { email, api, signOut } = session;
  const [classId, setClassId] = useState("");
  const [duration, setDuration] = useState(300);
  const [starting, setStarting] = useState(false);
  const [active, setActive] = useState([]);

  useEffect(() => {
    // Sessions already running, e.g. after a reload. Failure just means an empty list.
    api("/sessions/active")
      .then(setActive)
      .catch(() => {});
  }, [api]);

  const handleStart = async (event) => {
    event.preventDefault();
    setStarting(true);
    try {
      const created = await api("/sessions/start", {
        method: "POST",
        body: JSON.stringify({ classId: classId.trim(), duration }),
      });
      notify("Session started — broadcasting!");
      onStarted({ ...created, classId: classId.trim(), expiresIn: created.expiresIn });
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setStarting(false);
    }
  };

  return (
    <section className="screen">
      <PortalHeader brand="SMAT TEACHER" email={email} onSignOut={signOut} />

      <div className="dashboard teacher-dashboard">
        <div className="dash-title">Dashboard</div>
        <div className="dash-sub">Start broadcasting a signal for your class</div>

        <div className="card">
          <div className="card-header">📡 Start New Session</div>
          <form onSubmit={handleStart}>
            <div className="form-group">
              <label className="form-label" htmlFor="class-id">
                Class / Subject ID
              </label>
              <input
                id="class-id"
                className="form-input"
                type="text"
                placeholder="e.g. CS101-A"
                value={classId}
                onChange={(event) => setClassId(event.target.value)}
                required
              />
            </div>

            <label className="form-label">Duration</label>
            <div className="dur-options">
              {DURATIONS.map(([seconds, label]) => (
                <button
                  key={seconds}
                  type="button"
                  className={`dur-btn${duration === seconds ? " active" : ""}`}
                  onClick={() => setDuration(seconds)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="form-group">
              <div className="form-hint">
                FSK encoding • 6-digit code • 18.1 kHz data tones • 19.5 kHz sync
              </div>
            </div>

            <button type="submit" className="btn btn-primary" disabled={starting}>
              {starting ? "Starting..." : "Start Broadcasting"}
            </button>
          </form>
        </div>

        <div className="card">
          <div className="card-header">Active Sessions</div>
          {active.length === 0 ? (
            <div className="empty">No active sessions</div>
          ) : (
            active.map((item) => (
              <button
                key={item.sessionId}
                type="button"
                className="session-item"
                onClick={() => onStarted({ ...item, expiresIn: item.remainingSeconds })}
              >
                <span className="si-left">
                  <span className="si-class">{item.classId}</span>
                  <span className="si-code">{item.code}</span>
                  <span className="si-timer">{formatCountdown(item.remainingSeconds)} remaining</span>
                </span>
                <span className="si-arrow">›</span>
              </button>
            ))
          )}
        </div>

        <TeacherRecords api={api} notify={notify} />
      </div>
    </section>
  );
}

function Broadcast({ session, api, notify, onExit }) {
  const [attendees, setAttendees] = useState([]);
  const [remaining, setRemaining] = useState(session.expiresIn);

  // Plays the code out of the speakers for as long as this screen is mounted.
  useUltrasonicBroadcast(session.code);

  // Tick the clock down. Clearing the interval on unmount is what stops it
  // running on after the teacher goes back to the dashboard.
  useEffect(() => {
    const timer = setInterval(() => setRemaining((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (remaining > 0) return;
    notify("Session expired", "error");
    onExit();
  }, [remaining, notify, onExit]);

  // Poll for new attendees while this screen is open.
  useEffect(() => {
    const load = () =>
      api(`/attendance/session/${session.sessionId}`)
        .then(setAttendees)
        .catch(() => {});

    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [api, session.sessionId]);

  const tone = remaining <= 30 ? " critical" : remaining <= 60 ? " warn" : "";

  return (
    <section className="signal-screen">
      <div className="signal-bg" />

      <div className="signal-content">
        <div className="signal-status">
          <span className="signal-dot" /> Broadcasting
        </div>

        <div className="broadcaster">
          <div className="ring" />
          <div className="ring" />
          <div className="ring" />
          <div className="ring" />
          <div className="ring-center">📡</div>
        </div>

        <div className="sig-code">{session.code}</div>
        <div className="sig-class">{session.classId}</div>
        <div className={`sig-timer${tone}`}>{formatCountdown(remaining)}</div>

        <div className="sig-count">
          <span>✅</span> <span>{pluralize(attendees.length, "student")} marked</span>
        </div>

        <div className="sonic-label">🔊 Ultrasonic Signal Active</div>
        <div className="vol-hint">
          Ensure device volume is at maximum — students nearby will auto-detect
        </div>

        {attendees.length > 0 && (
          <div className="student-list">
            {attendees.map((attendee, index) => (
              <div className="sl-item" key={`${attendee.student_id}-${attendee.timestamp}`}>
                <span className="sl-num">{index + 1}</span>
                <span className="sl-email">
                  {attendee.student_email || attendee.student_id.slice(0, 8)}
                </span>
                <span className="sl-time">{formatClock(attendee.timestamp)}</span>
              </div>
            ))}
          </div>
        )}

        <button type="button" className="btn-back" onClick={onExit}>
          ← Back to Dashboard
        </button>
      </div>
    </section>
  );
}

