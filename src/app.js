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

if (clientDir) {
  app.use(express.static(clientDir));
} else {
  console.warn("No client build in dist/ - run `npm run build`. Serving the API only.");
}

/**
 * A page request that got this far is a client-side route, so return the app
 * shell and let React Router sort it out. Unmatched API paths must stay JSON,
 * otherwise a typo in a request would answer with a page.
 */
app.use((req, res) => {
  if (clientDir && req.method === "GET" && req.accepts("html") && !isApiPath(req.path)) {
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
