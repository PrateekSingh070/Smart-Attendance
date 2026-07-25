import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/** Express owns these prefixes; everything else is the SPA. */
const API_PREFIXES = ["/auth", "/sessions", "/attendance"];
const API_TARGET = process.env.VITE_API_TARGET || "http://localhost:3000";

export default defineConfig({
  root: "client",
  plugins: [react()],
  build: {
    outDir: "../dist",
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    proxy: Object.fromEntries(
      API_PREFIXES.map((prefix) => [prefix, { target: API_TARGET, changeOrigin: true }]),
    ),
  },
});
