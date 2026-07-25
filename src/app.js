import "dotenv/config";
import express from "express";
import cors from "cors";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import authRouter from "./auth.js";
import sessionsRouter from "./sessions.js";
import attendanceRouter from "./attendance.js";

const app = express();

if (process.env.VERCEL) app.set("trust proxy", 1);

app.use(cors());
app.use(express.json());

/** Temporary: surface how Vercel presents the request so we can fix "/" routing. */
app.use((req, res, next) => {
  res.setHeader("x-smat-url", req.url || "");
  res.setHeader("x-smat-path", req.path || "");
  res.setHeader("x-smat-original", req.originalUrl || "");
  next();
});

/**
 * Vercel rewrites every request to /api. Depending on the runtime, Express may
 * see the original path ("/") or the rewrite target ("/api"). Treat both as the
 * app root so the landing page is not a JSON 404.
 */
app.use((req, _res, next) => {
  if (req.url === "/api" || req.url === "/api/") {
    req.url = "/";
  } else if (req.url.startsWith("/api?")) {
    req.url = `/${req.url.slice(4)}`; // keeps ?query
  }
  next();
});

/** The API surface. Anything outside these prefixes belongs to the React app. */
const API = { "/auth": authRouter, "/sessions": sessionsRouter, "/attendance": attendanceRouter };


for (const [prefix, router] of Object.entries(API)) app.use(prefix, router);

const isApiPath = (path) =>
  Object.keys(API).some((prefix) => path === prefix || path.startsWith(`${prefix}/`));

/** The React app built by `npm run build`. Vercel and Docker resolve it differently. */
const clientDir = [
  path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist"),
  path.join(process.cwd(), "dist"),
].find((dir) => fs.existsSync(path.join(dir, "index.html")));

app.use((req, res, next) => {
  res.setHeader("x-smat-client", clientDir ? "yes" : "no");
  next();
});

if (clientDir) {
  const indexHtml = path.join(clientDir, "index.html");
  const sendApp = (_req, res) => res.sendFile(indexHtml);

  // Handle the landing page before static middleware. Express 5 + Vercel rewrites
  // have been unreliable for app.get("/") alone.
  app.use((req, res, next) => {
    if (req.method === "GET" && (req.path === "/" || req.path === "")) {
      return sendApp(req, res);
    }
    next();
  });

  app.use(express.static(clientDir, { index: false, fallthrough: true }));
  app.get("/index.html", sendApp);
} else {
  console.warn("No client build in dist/ - run `npm run build`. Serving the API only.");
}

/**
 * A page request that got this far is a client-side route, so return the app
 * shell and let React Router sort it out. Unmatched API paths must stay JSON,
 * otherwise a typo in a request would answer with a page.
 */
app.use((req, res) => {
  if (clientDir && req.method === "GET" && !isApiPath(req.path) && !req.path.includes(".")) {
    res.sendFile(path.join(clientDir, "index.html"));
  } else {
    res.status(404).json({ message: "Route not found" });
  }
});

/**
 * Errors we raised ourselves carry a status and a message written for the user.
 * Anything else is a bug or an outage, so it gets logged and the caller gets
 * something generic rather than the internals of a failing driver.
 */
app.use((error, _req, res, _next) => {
  if (error.status) {
    res.status(error.status).json({ message: error.message });
    return;
  }
  console.error(error);
  res.status(500).json({ message: "Something went wrong, please try again" });
});

export default app;
