import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "../api.js";
import { CODE_LENGTH, useUltrasonicListener } from "../ultrasonic.js";
import { AuthScreen, PortalHeader, formatDateTime, useToast } from "../ui.jsx";

const ALREADY_MARKED = {
  type: "success",
  title: "Already Marked",
  subtitle: "You've already marked attendance for this session.",
};

export default function Student() {
  const session = useSession("student");
  const { notify, toastElement } = useToast();

  return (
    <div className="portal portal-student">
      {session.signedIn ? (
        <Dashboard session={session} notify={notify} />
      ) : (
        <AuthScreen
          brand="SMAT STUDENT"
          emailPlaceholder="student@school.edu"
          altHref="/teacher"
          altLabel="I'm a teacher →"
          onSubmit={session.signIn}
        />
      )}
      {toastElement}
    </div>
  );
}

function Dashboard({ session, notify }) {
  const { email, api, signOut } = session;
  const [history, setHistory] = useState([]);
  const [marking, setMarking] = useState(false);
  const [result, setResult] = useState(null);
  const [requesting, setRequesting] = useState(false);

  const loadHistory = useCallback(
    () =>
      api("/attendance/me")
        .then(setHistory)
        .catch(() => {}),
    [api],
  );

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  // Lets the callback below release the microphone without depending on the
  // hook it is being passed into.
  const listenerRef = useRef(null);

  /** Runs the moment the microphone has decoded a full code. */
  const handleCode = useCallback(
    async (code) => {
      listenerRef.current?.stop();
      notify(`Code decoded: ${code} — marking attendance...`);
      setMarking(true);

      try {
        const data = await api("/attendance/mark-by-code", {
          method: "POST",
          body: JSON.stringify({ code }),
        });
        setResult(
          data.marked
            ? { type: "success", title: "Attendance Marked!", subtitle: `Session ${data.code} — you're checked in.` }
            : ALREADY_MARKED,
        );
      } catch (error) {
        const duplicate = error.status === 409 || /already marked/i.test(error.message);
        setResult(duplicate ? ALREADY_MARKED : { type: "fail", title: "Failed", subtitle: error.message });
      } finally {
        setMarking(false);
      }
    },
    [api, notify],
  );

  const listener = useUltrasonicListener({ onCode: handleCode });
  useEffect(() => {
    listenerRef.current = listener;
  });

  const toggleListening = async () => {
    if (listener.listening) {
      listener.stop();
      return;
    }
    setRequesting(true);
    const { started, error } = await listener.start();
    setRequesting(false);
    if (!started) notify(error, "error");
  };

  if (marking) {
    return (
      <section className="screen">
        <div className="signal-received">
          <div className="sr-ring" />
          <div className="sr-ring" />
          <div className="sr-ring" />
          <div className="sr-center">📡</div>
        </div>
        <div className="loading-copy">Signal received — marking attendance...</div>
        <div className="loader" />
      </section>
    );
  }

  if (result) {
    return (
      <section className="screen">
        <div className={`result-icon ${result.type}`}>{result.type === "success" ? "✓" : "✗"}</div>
        <div className={`result-title ${result.type}`}>{result.title}</div>
        <div className="result-sub">{result.subtitle}</div>
        <button
          type="button"
          className="btn-back"
          onClick={() => {
            setResult(null);
            loadHistory();
          }}
        >
          ← Back to Dashboard
        </button>
      </section>
    );
  }

  return (
    <section className="screen">
      <PortalHeader brand="SMAT STUDENT" email={email} onSignOut={signOut} />

      <div className="dashboard student-dashboard">
        <div className="dash-title">Mark Attendance</div>
        <div className="dash-sub">Listen for your teacher&apos;s ultrasonic signal</div>

        <ListenerCard listener={listener} requesting={requesting} onToggle={toggleListening} />

        <div className="card">
          <div className="card-header">📋 My Attendance History</div>
          {history.length === 0 ? (
            <div className="empty">No attendance records yet</div>
          ) : (
            history.map((record) => (
              <div className="history-item" key={`${record.session_id}-${record.timestamp}`}>
                <span className="hi-session">{record.class_id || record.session_id.slice(0, 8)}</span>
                <span className="hi-time">{formatDateTime(record.timestamp)}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
}

const STATUS = {
  complete: "Session code decoded — marking attendance!",
  scanning: "Sync detected — decoding session code...",
  decoding: "Decoding session code...",
};

function ListenerCard({ listener, requesting, onToggle }) {
  const { listening, phase, digits, bars } = listener;
  const status = STATUS[phase] ?? "Listening for ultrasonic signal (18-19 kHz)...";

  return (
    <div className="card sonic-card">
      <div className="card-header">🎵 Ultrasonic Signal Listener</div>
      <p className="sonic-copy">
        Your microphone picks up the inaudible signal (18-19 kHz) from your teacher&apos;s device and
        decodes the {CODE_LENGTH}-digit session code. Attendance is marked the moment it is confirmed.
      </p>

      <button
        type="button"
        className={`btn-listen${listening ? " active" : ""}`}
        onClick={onToggle}
        disabled={requesting}
      >
        {requesting ? "Requesting microphone..." : listening ? "✖ Stop Listening" : "🎤 Start Listening"}
      </button>

      {listening && (
        <div className="listen-viz">
          {/* Live spectrum around the band we care about. */}
          {/* Both lists are fixed-length windows, so the position is the identity. */}
          <div className="freq-bars">
            {bars.map((bar, index) => (
              <div key={index} className={`freq-bar${bar.hot ? " hot" : ""}`} style={{ height: `${bar.height}px` }} />
            ))}
          </div>

          <div className="detect-progress">
            {Array.from({ length: CODE_LENGTH }, (_, index) => (
              <div key={index} className={slotClass(index, digits, phase)}>
                {phase === "scanning" ? "·" : (digits[index] ?? "_")}
              </div>
            ))}
          </div>

          <div className={`listen-status${STATUS[phase] ? " detected" : ""}`}>
            <span className="dot" /> {status}
          </div>
        </div>
      )}
    </div>
  );
}

function slotClass(index, digits, phase) {
  if (phase === "scanning") return "detect-char scanning";
  if (index >= digits.length) return "detect-char";
  return phase === "complete" ? "detect-char complete" : "detect-char filled";
}
