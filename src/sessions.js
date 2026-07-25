import { Router } from "express";
import { randomUUID } from "node:crypto";
import { db, redis } from "./db.js";
import { httpError, requireAuth, requireRole } from "./auth.js";

/**
 * A session is a class the teacher is currently taking attendance for.
 *
 * While it is live it exists as two Redis keys with a TTL: one keyed by id
 * holding the details, one keyed by the 6-digit code pointing back at the id.
 * The code lookup is what students hit, and the TTL is what makes a session
 * expire without anyone having to clean it up. Postgres keeps the permanent
 * row for history.
 */

export const sessionKey = (id) => `session:${id}`;
export const codeKey = (code) => `code:${code}`;

const MIN_DURATION = 30;
const MAX_DURATION = 3600;

const randomCode = () => String(Math.floor(Math.random() * 1_000_000)).padStart(6, "0");

const router = Router();
router.use(requireAuth, requireRole("teacher"));

router.post("/start", async (req, res, next) => {
  try {
    const classId = String(req.body.classId || "").trim();
    const duration = Number(req.body.duration);

    if (!classId) throw httpError(400, "classId is required");
    if (!(duration >= MIN_DURATION && duration <= MAX_DURATION)) {
      throw httpError(400, `duration must be ${MIN_DURATION}-${MAX_DURATION} seconds`);
    }

    // Only codes of live sessions are taken, so collisions are rare and retrying is enough.
    let code;
    for (let attempt = 0; ; attempt += 1) {
      code = randomCode();
      if (!(await redis.exists(codeKey(code)))) break;
      if (attempt === 9) throw httpError(500, "Could not allocate a session code");
    }

    const sessionId = randomUUID();
    const teacherId = req.user.userId;

    await redis.set(sessionKey(sessionId), JSON.stringify({ classId, teacherId, code }), "EX", duration);
    await redis.set(codeKey(code), sessionId, "EX", duration);
    await db.query(
      "INSERT INTO sessions (id, class_id, code, teacher_id, duration) VALUES ($1, $2, $3, $4, $5)",
      [sessionId, classId, code, teacherId, duration],
    );

    res.status(201).json({ sessionId, code, expiresIn: duration });
  } catch (error) {
    next(error);
  }
});

router.get("/active", async (req, res, next) => {
  try {
    const keys = await redis.keys(sessionKey("*"));
    const mine = [];

    for (const key of keys) {
      const raw = await redis.get(key);
      if (!raw) continue;

      const { classId, teacherId, code } = JSON.parse(raw);
      if (teacherId !== req.user.userId) continue;

      mine.push({
        sessionId: key.slice(sessionKey("").length),
        classId,
        code,
        remainingSeconds: await redis.ttl(key),
      });
    }

    res.json(mine);
  } catch (error) {
    next(error);
  }
});

router.get("/history", async (req, res, next) => {
  try {
    const { rows } = await db.query(
      `SELECT s.id, s.class_id, s.code, s.duration, s.created_at,
              COUNT(a.id)::int AS student_count
         FROM sessions s
         LEFT JOIN attendance_records a ON a.session_id = s.id
        WHERE s.teacher_id = $1
        GROUP BY s.id
        ORDER BY s.created_at DESC
        LIMIT 100`,
      [req.user.userId],
    );
    res.json(rows);
  } catch (error) {
    next(error);
  }
});

export default router;
