import { Router } from "express";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { db, redis } from "./db.js";

/**
 * Email + password accounts with JWTs. A short-lived access token is sent with
 * every request; a long-lived refresh token buys a new one without re-login.
 */

const ACCESS_TTL = "2h";
const REFRESH_TTL = "7d";

export function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function secret(kind) {
  const base = process.env.JWT_SECRET?.trim();
  if (!base) throw httpError(500, "JWT_SECRET is not configured");
  // Refresh tokens are signed with a different key, so an access token can
  // never be replayed as a refresh token.
  if (kind === "access") return base;
  return process.env.JWT_REFRESH_SECRET?.trim() || `${base}_refresh`;
}

const sign = (user, kind) =>
  jwt.sign({ userId: user.id, role: user.role }, secret(kind), {
    expiresIn: kind === "access" ? ACCESS_TTL : REFRESH_TTL,
  });

/** Puts `{ userId, role }` on req.user, or answers 401. */
export function requireAuth(req, res, next) {
  const token = (req.headers.authorization || "")
    .replace(/^bearer\s+/i, "")
    .replace(/^["']|["']$/g, "")
    .trim();

  if (!token) return res.status(401).json({ message: "Unauthorized" });

  try {
    req.user = jwt.verify(token, secret("access"));
    next();
  } catch {
    res.status(401).json({ message: "Invalid token" });
  }
}

export const requireRole = (role) => (req, res, next) =>
  req.user?.role === role ? next() : res.status(403).json({ message: "Forbidden" });

/**
 * Fixed window per IP, counted in Redis. Fails open: if Redis is unreachable
 * we would rather allow a login than lock everyone out.
 */
const rateLimit = (name, max, windowSeconds) => async (req, _res, next) => {
  let hits;
  try {
    const key = `ratelimit:${name}:${req.ip}`;
    hits = await redis.incr(key);
    if (hits === 1) await redis.expire(key, windowSeconds);
  } catch {
    return next();
  }
  next(hits > max ? httpError(429, "Too many requests, try again shortly") : undefined);
};

const router = Router();

router.post("/register", rateLimit("register", 5, 60), async (req, res, next) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const { password, role = "student" } = req.body;
    if (!email || !password) throw httpError(400, "Email and password are required");

    const { rows } = await db.query(
      `INSERT INTO users (email, password_hash, role) VALUES ($1, $2, $3)
       RETURNING id, email, role`,
      [email, await bcrypt.hash(password, 12), role],
    );

    const user = rows[0];
    res.status(201).json({ user, accessToken: sign(user, "access"), refreshToken: sign(user, "refresh") });
  } catch (error) {
    // 23505 is Postgres' unique violation, i.e. the email is taken.
    next(error.code === "23505" ? httpError(409, "Email already registered") : error);
  }
});

router.post("/login", rateLimit("login", 10, 60), async (req, res, next) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const { password } = req.body;
    if (!email || !password) throw httpError(400, "Email and password are required");

    const { rows } = await db.query(
      "SELECT id, email, role, password_hash FROM users WHERE email = $1",
      [email],
    );

    const found = rows[0];
    if (!found || !(await bcrypt.compare(password, found.password_hash))) {
      // Same message either way, so this can't be used to enumerate accounts.
      throw httpError(401, "Invalid credentials");
    }

    const user = { id: found.id, email: found.email, role: found.role };
    res.json({ user, accessToken: sign(user, "access"), refreshToken: sign(user, "refresh") });
  } catch (error) {
    next(error);
  }
});

router.post("/refresh", async (req, res, next) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) throw httpError(400, "Refresh token is required");

    let payload;
    try {
      payload = jwt.verify(refreshToken, secret("refresh"));
    } catch {
      throw httpError(401, "Invalid or expired refresh token");
    }

    const { rows } = await db.query("SELECT id, email, role FROM users WHERE id = $1", [payload.userId]);
    if (!rows[0]) throw httpError(401, "User not found");

    res.json({ user: rows[0], accessToken: sign(rows[0], "access") });
  } catch (error) {
    next(error);
  }
});

export default router;
