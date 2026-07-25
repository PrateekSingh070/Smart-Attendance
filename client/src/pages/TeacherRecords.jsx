import { useEffect, useMemo, useState } from "react";
import { formatClock, formatClockWithSeconds, formatDay, pluralize } from "../ui.jsx";

/**
 * Attendance for one class. The server returns a flat row per mark, so this
 * groups them by session into collapsible blocks.
 */
export default function TeacherRecords({ api, notify }) {
  const [query, setQuery] = useState("");
  const [classes, setClasses] = useState([]);
  const [activeClass, setActiveClass] = useState("");
  const [rows, setRows] = useState(null); // null means "nothing searched yet"
  const [error, setError] = useState("");
  const [searching, setSearching] = useState(false);
  const [openId, setOpenId] = useState(null); // only one session expanded at a time

  useEffect(() => {
    // Past classes, offered as one-tap shortcuts. Optional, so failure is ignored.
    api("/sessions/history")
      .then((history) => setClasses([...new Set(history.map((item) => item.class_id))]))
      .catch(() => {});
  }, [api]);

  const search = async (rawClassId) => {
    const classId = rawClassId.trim();
    if (!classId) {
      notify("Enter a class code", "error");
      return;
    }

    setSearching(true);
    setError("");
    setQuery(classId);
    setActiveClass(classId);

    try {
      setRows(await api(`/attendance/class/${encodeURIComponent(classId)}`));
      setOpenId(null);
    } catch (problem) {
      setRows([]);
      setError(problem.message);
    } finally {
      setSearching(false);
    }
  };

  const sessions = useMemo(() => {
    const grouped = new Map();
    for (const row of rows ?? []) {
      const existing = grouped.get(row.session_id);
      if (existing) existing.students.push(row);
      else {
        grouped.set(row.session_id, {
          id: row.session_id,
          code: row.session_code,
          date: row.session_date,
          students: [row],
        });
      }
    }
    return [...grouped.values()];
  }, [rows]);

  return (
    <div className="card">
      <div className="card-header">📋 Attendance Records</div>

      <form
        className="search-row"
        onSubmit={(event) => {
          event.preventDefault();
          search(query);
        }}
      >
        <input
          className="form-input"
          type="text"
          placeholder="Enter class code e.g. CS101-A"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <button type="submit" className="btn-search" disabled={searching}>
          {searching ? "Searching..." : "Search"}
        </button>
      </form>

      {classes.length > 0 && (
        <div className="history-tabs">
          {classes.map((classId) => (
            <button
              key={classId}
              type="button"
              className={`ht-btn${activeClass === classId ? " active" : ""}`}
              onClick={() => search(classId)}
            >
              {classId}
            </button>
          ))}
        </div>
      )}

      {error && <div className="empty">{error}</div>}
      {!error && rows === null && <div className="empty">Search a class code to view attendance</div>}
      {!error && rows?.length === 0 && <div className="empty">No attendance records for this class</div>}

      {!error && sessions.length > 0 && (
        <div className="records-summary">
          {[
            [sessions.length, "Sessions"],
            [rows.length, "Total Marks"],
            [new Set(rows.map((row) => row.student_id)).size, "Unique Students"],
          ].map(([value, label]) => (
            <div className="rs-stat" key={label}>
              <div className="rs-stat-num">{value}</div>
              <div className="rs-stat-label">{label}</div>
            </div>
          ))}
        </div>
      )}

      {!error &&
        sessions.map((session) => {
          const open = openId === session.id;
          return (
            <div className="record-session" key={session.id}>
              <button
                type="button"
                className="rs-header"
                onClick={() => setOpenId(open ? null : session.id)}
                aria-expanded={open}
              >
                <span className="rs-left">
                  <span className="rs-date">
                    {formatDay(session.date)} at {formatClock(session.date)}
                  </span>
                  <span className="rs-code">Code: {session.code}</span>
                </span>
                <span className="rs-right">
                  <span className="rs-count">{pluralize(session.students.length, "student")}</span>
                  <span className={`rs-chevron${open ? " open" : ""}`}>›</span>
                </span>
              </button>

              <div className={`rs-body${open ? " open" : ""}`}>
                {session.students.map((student, index) => (
                  <div className="rs-student" key={`${student.student_id}-${student.timestamp}`}>
                    <span className="rs-snum">{index + 1}</span>
                    <span className="rs-semail">{student.student_email || student.student_id.slice(0, 8)}</span>
                    <span className="rs-stime">{formatClockWithSeconds(student.timestamp)}</span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
    </div>
  );
}
