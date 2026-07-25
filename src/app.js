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

/**
 * Local / Docker: serve the Vite build from Express.
 * On Vercel the CDN serves `dist/` directly; this block is skipped there when
 * the folder is not bundled into the serverless function.
 */
const clientDir = [
  path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist"),
  path.join(process.cwd(), "dist"),
].find((dir) => fs.existsSync(path.join(dir, "index.html")));

if (clientDir) {
  app.use(express.static(clientDir, { index: false }));
}

app.use((req, res) => {
  if (clientDir && req.method === "GET" && !isApiPath(req.path) && !req.path.includes(".")) {
    res.sendFile(path.join(clientDir, "index.html"));
  } else {
    res.status(404).json({ message: "Route not found" });
  }
});

app.use((error, _req, res, _next) => {
  if (error.status) {
    res.status(error.status).json({ message: error.message });
    return;
  }
  console.error(error);
  res.status(500).json({ message: "Something went wrong, please try again" });
});

export default app;
