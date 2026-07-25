import { Link } from "react-router-dom";

export default function Landing() {
  return (
    <div className="landing">
      <div className="bg-grid" />
      <div className="bg-glow" />

      <main className="landing-container">
        <div className="landing-logo">⚡ SMAT</div>
        <h1>Smart Attendance</h1>
        <p className="landing-subtitle">
          Ultrasonic signal-based attendance. Fast, secure, proximity-verified.
        </p>

        <div className="landing-cards">
          <Link to="/teacher" className="landing-card">
            <div className="landing-card-icon teacher">📡</div>
            <div className="landing-card-title">Teacher</div>
            <div className="landing-card-desc">Broadcast an ultrasonic signal &amp; track attendance</div>
          </Link>

          <Link to="/student" className="landing-card">
            <div className="landing-card-icon student">📱</div>
            <div className="landing-card-title">Student</div>
            <div className="landing-card-desc">Detect the signal &amp; mark your presence</div>
          </Link>
        </div>
      </main>

      <div className="landing-footer">SMAT Attendance System</div>
    </div>
  );
}
