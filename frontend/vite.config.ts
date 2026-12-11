/// <reference types="vitest/config" />
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";
import { defineConfig, type UserConfig } from "vite";

const config: UserConfig = {
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  server: {
    // Local dev: the browser calls /api on the Vite server, which forwards to FastAPI. In production
    // FastAPI serves the built app itself, so /api is the same address there too (no CORS).
    proxy: { "/api": { target: "http://localhost:8000", changeOrigin: false, ws: true } },
  },
  build: { sourcemap: false, target: "es2022" },
  test: {
    environment: "jsdom",
    environmentOptions: { jsdom: { url: "http://localhost/" } },
    setupFiles: ["./src/test/setup.ts"],
    css: false,
    restoreMocks: true,
  },
};

export default defineConfig(config);
