/**
 * End-to-end check of every endpoint, against a real Postgres and Redis.
 *
 *   docker compose up -d postgres redis
 *   npm start
 *   npm test
 *
 * Each case asserts the status code and, where it matters, that the response
 * body is actually correct rather than merely well-formed.
 */
const BASE = process.env.BASE || "http://localhost:3000";

let pass = 0;
const failures = [];

async function call(method, path, { token, body } = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    ...(body && { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = { raw: text.slice(0, 120) };
  }
  return { status: response.status, body: parsed };
}

/** Asserts the status code, and optionally runs an extra check on the body. */
async function check(label, expectedStatus, promise, verify) {
  const { status, body } = await promise;
  const statusOk = status === expectedStatus;
  let detail = "";

  if (!statusOk) detail = `expected ${expectedStatus}, got ${status}: ${JSON.stringify(body)}`;
  else if (verify) {
    const problem = verify(body);
    if (problem) detail = `status ok but ${problem}: ${JSON.stringify(body)}`;
  }

  if (detail) {
    failures.push(`${label} — ${detail}`);
    console.log(`  FAIL  ${label}\n          ${detail}`);
  } else {
    pass += 1;
    console.log(`  ok    ${label}  [${status}]`);
  }
  return body;
}

const section = (name) => console.log(`\n${name}\n${"-".repeat(name.length)}`);
const stamp = Date.now();
const teacherEmail = `teacher.${stamp}@school.edu`;
const studentEmail = `student.${stamp}@school.edu`;
const teacher2Email = `teacher2.${stamp}@school.edu`;
const classId = `CS101-${stamp}`;

const state = {};

section("AUTH — register");

state.teacher = await check(
  "register teacher",
  201,
  call("POST", "/auth/register", { body: { email: teacherEmail, password: "pw123456", role: "teacher" } }),
  (b) => (b?.accessToken && b?.refreshToken && b.user?.role === "teacher" ? null : "missing tokens or wrong role"),
);

state.student = await check(
  "register student",
  201,
  call("POST", "/auth/register", { body: { email: studentEmail, password: "pw123456", role: "student" } }),
  (b) => (b?.accessToken && b.user?.role === "student" ? null : "missing tokens or wrong role"),
);

await check(
  "register rejects duplicate email",
  409,
  call("POST", "/auth/register", { body: { email: teacherEmail, password: "pw123456", role: "teacher" } }),
);

await check(
  "register rejects missing password",
  400,
  call("POST", "/auth/register", { body: { email: `x.${stamp}@school.edu` } }),
);

state.teacher2 = await check(
  "register second teacher",
  201,
  call("POST", "/auth/register", { body: { email: teacher2Email, password: "pw123456", role: "teacher" } }),
);

section("AUTH — login and refresh");

await check(
  "login with correct password",
  200,
  call("POST", "/auth/login", { body: { email: teacherEmail, password: "pw123456" } }),
  (b) => {
    if (!b?.accessToken || !b?.refreshToken) return "missing tokens";
    if (b.user?.email !== teacherEmail) return "wrong user";
    if ("password_hash" in (b.user || {})) return "leaked password_hash";
    return null;
  },
);

await check(
  "login rejects wrong password",
  401,
  call("POST", "/auth/login", { body: { email: teacherEmail, password: "wrong" } }),
);

await check(
  "login rejects unknown email",
  401,
  call("POST", "/auth/login", { body: { email: `nobody.${stamp}@school.edu`, password: "pw123456" } }),
);

await check("login rejects missing fields", 400, call("POST", "/auth/login", { body: { email: teacherEmail } }));

const refreshed = await check(
  "refresh returns a new access token",
  200,
  call("POST", "/auth/refresh", { body: { refreshToken: state.teacher.refreshToken } }),
  (b) => (b?.accessToken ? null : "no accessToken"),
);

await check(
  "refreshed access token is usable",
  200,
  call("GET", "/sessions/active", { token: refreshed.accessToken }),
);

await check("refresh rejects garbage token", 401, call("POST", "/auth/refresh", { body: { refreshToken: "a.b.c" } }));
await check("refresh rejects missing token", 400, call("POST", "/auth/refresh", { body: {} }));

await check(
  "access token cannot be used as a refresh token",
  401,
  call("POST", "/auth/refresh", { body: { refreshToken: state.teacher.accessToken } }),
);

section("AUTH — guards");

await check("no token is rejected", 401, call("GET", "/sessions/active"));
await check("malformed token is rejected", 401, call("GET", "/sessions/active", { token: "not.a.jwt" }));
await check(
  "student cannot reach a teacher route",
  403,
  call("GET", "/sessions/active", { token: state.student.accessToken }),
);
await check(
  "teacher cannot reach a student route",
  403,
  call("GET", "/attendance/me", { token: state.teacher.accessToken }),
);

section("SESSIONS");

const started = await check(
  "teacher starts a session",
  201,
  call("POST", "/sessions/start", { token: state.teacher.accessToken, body: { classId, duration: 300 } }),
  (b) => {
    if (!b?.sessionId) return "no sessionId";
    if (!/^\d{6}$/.test(b.code || "")) return "code is not 6 digits";
    if (b.expiresIn !== 300) return "expiresIn not echoed";
    return null;
  },
);
state.session = started;

await check(
  "start rejects missing classId",
  400,
  call("POST", "/sessions/start", { token: state.teacher.accessToken, body: { duration: 300 } }),
);
await check(
  "start rejects duration below 30s",
  400,
  call("POST", "/sessions/start", { token: state.teacher.accessToken, body: { classId, duration: 10 } }),
);
await check(
  "start rejects duration above 3600s",
  400,
  call("POST", "/sessions/start", { token: state.teacher.accessToken, body: { classId, duration: 99999 } }),
);
await check(
  "student cannot start a session",
  403,
  call("POST", "/sessions/start", { token: state.student.accessToken, body: { classId, duration: 300 } }),
);

await check(
  "active sessions include the new one with a TTL",
  200,
  call("GET", "/sessions/active", { token: state.teacher.accessToken }),
  (b) => {
    const found = (b || []).find((s) => s.sessionId === state.session.sessionId);
    if (!found) return "session missing";
    if (found.code !== state.session.code) return "code mismatch";
    if (found.classId !== classId) return "classId mismatch";
    if (!(found.remainingSeconds > 0 && found.remainingSeconds <= 300)) return "bad remainingSeconds";
    return null;
  },
);

await check(
  "history includes the session with a head count",
  200,
  call("GET", "/sessions/history", { token: state.teacher.accessToken }),
  (b) => {
    const found = (b || []).find((s) => s.id === state.session.sessionId);
    if (!found) return "session missing from history";
    if (found.student_count !== 0) return `student_count should be 0, got ${found.student_count}`;
    return null;
  },
);

await check(
  "another teacher does not see this session as active",
  200,
  call("GET", "/sessions/active", { token: state.teacher2.accessToken }),
  (b) => ((b || []).some((s) => s.sessionId === state.session.sessionId) ? "leaked across teachers" : null),
);

section("ATTENDANCE — marking");

await check(
  "student marks attendance with the decoded code",
  201,
  call("POST", "/attendance/mark-by-code", { token: state.student.accessToken, body: { code: state.session.code } }),
  (b) => {
    if (b?.marked !== true) return "marked should be true";
    if (b.sessionId !== state.session.sessionId) return "sessionId mismatch";
    return null;
  },
);

await check(
  "marking twice is a no-op, not a duplicate",
  200,
  call("POST", "/attendance/mark-by-code", { token: state.student.accessToken, body: { code: state.session.code } }),
  (b) => (b?.marked === false ? null : "marked should be false the second time"),
);

await check(
  "concurrent double-tap only records once",
  200,
  (async () => {
    const both = await Promise.all([
      call("POST", "/attendance/mark-by-code", {
        token: state.student.accessToken,
        body: { code: state.session.code },
      }),
      call("POST", "/attendance/mark-by-code", {
        token: state.student.accessToken,
        body: { code: state.session.code },
      }),
    ]);
    const marked = both.filter((r) => r.body?.marked === true).length;
    return { status: marked === 0 ? 200 : 500, body: { markedCount: marked } };
  })(),
  (b) => (b.markedCount === 0 ? null : "a repeat insert got through"),
);

await check(
  "rejects a code that is not 6 digits",
  400,
  call("POST", "/attendance/mark-by-code", { token: state.student.accessToken, body: { code: "12" } }),
);
await check(
  "rejects a non-numeric code",
  400,
  call("POST", "/attendance/mark-by-code", { token: state.student.accessToken, body: { code: "abcdef" } }),
);
await check(
  "rejects a well-formed but unknown code",
  404,
  call("POST", "/attendance/mark-by-code", { token: state.student.accessToken, body: { code: "000000" } }),
);
await check(
  "teacher cannot mark attendance",
  403,
  call("POST", "/attendance/mark-by-code", { token: state.teacher.accessToken, body: { code: state.session.code } }),
);

section("ATTENDANCE — reading back");

await check(
  "student sees their own attendance",
  200,
  call("GET", "/attendance/me", { token: state.student.accessToken }),
  (b) => {
    const found = (b || []).find((r) => r.session_id === state.session.sessionId);
    if (!found) return "row missing";
    if (found.class_id !== classId) return "class_id not joined";
    if (found.session_code !== state.session.code) return "session_code not joined";
    return null;
  },
);

await check(
  "teacher sees the class roll with student emails",
  200,
  call("GET", `/attendance/class/${encodeURIComponent(classId)}`, { token: state.teacher.accessToken }),
  (b) => {
    if ((b || []).length !== 1) return `expected 1 row, got ${(b || []).length}`;
    const [row] = b;
    if (row.student_email !== studentEmail) return "student_email not joined";
    if (row.session_code !== state.session.code) return "session_code missing";
    if (!row.session_date) return "session_date missing";
    return null;
  },
);

await check(
  "another teacher sees nothing for that class",
  200,
  call("GET", `/attendance/class/${encodeURIComponent(classId)}`, { token: state.teacher2.accessToken }),
  (b) => ((b || []).length === 0 ? null : "attendance leaked across teachers"),
);

await check(
  "live session list shows the attendee",
  200,
  call("GET", `/attendance/session/${state.session.sessionId}`, { token: state.teacher.accessToken }),
  (b) => {
    if ((b || []).length !== 1) return `expected 1 row, got ${(b || []).length}`;
    if (b[0].student_email !== studentEmail) return "student_email not joined";
    return null;
  },
);

await check(
  "history head count now reflects the mark",
  200,
  call("GET", "/sessions/history", { token: state.teacher.accessToken }),
  (b) => {
    const found = (b || []).find((s) => s.id === state.session.sessionId);
    if (!found) return "session missing";
    return found.student_count === 1 ? null : `student_count should be 1, got ${found.student_count}`;
  },
);

await check(
  "student cannot read the class roll",
  403,
  call("GET", `/attendance/class/${encodeURIComponent(classId)}`, { token: state.student.accessToken }),
);

section("SESSION EXPIRY");

const expiring = await check(
  "start a short session to expire",
  201,
  call("POST", "/sessions/start", {
    token: state.teacher.accessToken,
    body: { classId: `${classId}-exp`, duration: 30 },
  }),
);

// Dropping the Redis keys is exactly what the TTL does when time runs out.
const { default: Redis } = await import("ioredis");
const redis = new Redis(process.env.REDIS_URL || "redis://localhost:6379");
const ttl = await redis.ttl(`session:${expiring.sessionId}`);
console.log(`  (TTL on the live session key: ${ttl}s)`);
await check(
  "session key carries a TTL matching the duration",
  200,
  Promise.resolve({ status: ttl > 0 && ttl <= 30 ? 200 : 500, body: { ttl } }),
);
await redis.del(`session:${expiring.sessionId}`, `code:${expiring.code}`);

await check(
  "marking an expired code is rejected",
  404,
  call("POST", "/attendance/mark-by-code", { token: state.student.accessToken, body: { code: expiring.code } }),
);
await check(
  "an expired session drops off the active list",
  200,
  call("GET", "/sessions/active", { token: state.teacher.accessToken }),
  (b) => ((b || []).some((s) => s.sessionId === expiring.sessionId) ? "still listed as active" : null),
);
await check(
  "but it is still in the permanent history",
  200,
  call("GET", "/sessions/history", { token: state.teacher.accessToken }),
  (b) => ((b || []).some((s) => s.id === expiring.sessionId) ? null : "missing from history"),
);
await redis.quit();

section("ROUTING");

await check("a client-side route returns the app shell", 200, call("GET", "/teacher"));
await check("an unmatched API path returns JSON 404", 404, call("GET", "/auth/nope"));
await check(
  "an unmatched path under an authed router needs a token first",
  401,
  call("GET", "/attendance/nope"),
);
await check(
  "an unmatched authed API path 404s once authenticated",
  404,
  call("GET", "/attendance/nope", { token: state.student.accessToken }),
);
await check("wrong method on a real endpoint is not the app shell", 404, call("GET", "/auth/login"));

console.log(`\n${"=".repeat(60)}`);
console.log(`${pass} passed, ${failures.length} failed`);
if (failures.length) {
  console.log("\nFailures:");
  for (const f of failures) console.log(`  - ${f}`);
}
console.log(`${"=".repeat(60)}`);
process.exit(failures.length ? 1 : 0);
