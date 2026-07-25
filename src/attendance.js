import { Router } from "express";
import { db, redis } from "./db.js";
import { httpError, requireAuth, requireRole } from "./auth.js";
import { codeKey, sessionKey } from "./sessions.js";

const router = Router();
router.use(requireAuth);

/**
 * Records one student in one session, and returns false if they were already
 * counted. Two guards: the table has a UNIQUE (session_id, student_id), and a
 * Redis `SET NX` claim stops two simultaneous requests from both reaching the
 * insert.
 */
async function mark(sessionId, studentId) {
  if (!(await redis.exists(sessionKey(sessionId)))) throw httpError(404, "Session expired");

  const seen = await db.query(
    "SELECT 1 FROM attendance_records WHERE session_id = $1 AND student_id = $2",
    [sessionId, studentId],
  );
  if (seen.rowCount) return false;

  const ttl = await redis.ttl(sessionKey(sessionId));
  const claimed = await redis.set(`marked:${sessionId}:${studentId}`, "1", "EX", ttl > 0 ? ttl : 120, "NX");
  if (!claimed) return false;

  await db.query(
    "INSERT INTO attendance_records (session_id, student_id) VALUES ($1, $2)",
    [sessionId, studentId],
  );
  return true;
}

/** What a student's device calls once it has decoded the code out of the audio. */
router.post("/mark-by-code", requireRole("student"), async (req, res, next) => {
  try {
    const code = String(req.body.code ?? "").trim();
    if (!/^\d{6}$/.test(code)) throw httpError(400, "Code must be exactly 6 digits");

    const sessionId = await redis.get(codeKey(code));
    if (!sessionId) throw httpError(404, "Invalid or expired code");

    const marked = await mark(sessionId, req.user.userId);
    res.status(marked ? 201 : 200).json({
      marked,
      sessionId,
      code,
      message: marked ? "Attendance marked" : "Already marked",
    });
  } catch (error) {
    next(error);
  }
});

/** The signed-in student's own history. */
router.get("/me", requireRole("student"), async (req, res, next) => {
  try {
    const { rows } = await db.query(
      `SELECT a.id, a.session_id, a.timestamp, s.class_id, s.code AS session_code
         FROM attendance_records a
         LEFT JOIN sessions s ON s.id = a.session_id
        WHERE a.student_id = $1
        ORDER BY a.id DESC
        LIMIT 20`,
      [req.user.userId],
    );
    res.json(rows);
  } catch (error) {
    next(error);
  }
});

/** Every mark across every session of one of the teacher's classes. */
router.get("/class/:classId", requireRole("teacher"), async (req, res, next) => {
  try {
    const { rows } = await db.query(
      `SELECT a.id, a.session_id, a.student_id, a.timestamp,
              s.code AS session_code, s.created_at AS session_date,
              u.email AS student_email
         FROM attendance_records a
         JOIN sessions s ON s.id = a.session_id
         LEFT JOIN users u ON u.id::text = a.student_id
        WHERE s.class_id = $1 AND s.teacher_id = $2
        ORDER BY s.created_at DESC, a.id DESC
        LIMIT 1000`,
      [req.params.classId, req.user.userId],
    );
    res.json(rows);
  } catch (error) {
    next(error);
  }
});

/** Live list behind the teacher's broadcast screen, polled every few seconds. */
router.get("/session/:sessionId", async (req, res, next) => {
  try {
    const { rows } = await db.query(
      `SELECT a.id, a.session_id, a.student_id, a.timestamp, u.email AS student_email
         FROM attendance_records a
         LEFT JOIN users u ON u.id::text = a.student_id
        WHERE a.session_id = $1
        ORDER BY a.id DESC
        LIMIT 500`,
      [req.params.sessionId],
    );
    res.json(rows);
  } catch (error) {
    next(error);
  }
});

export default router;
