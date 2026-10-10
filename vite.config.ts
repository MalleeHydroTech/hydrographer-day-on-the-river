import { defineConfig } from "vitest/config";
import { scoreServicePlugin } from "./server/vite-plugin";

export default defineConfig(({ mode }) => ({
  base: "./",
  plugins: mode === "test" || process.env.VITEST ? [] : [scoreServicePlugin()],
  server: { host: "127.0.0.1", port: 4193, strictPort: true,
    fs: { deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/server/**"] } },
  preview: { host: "127.0.0.1", port: 4193, strictPort: true },
  build: { target: "es2022" },
  test: { include: ["tests/**/*.test.ts"], environment: "node" },
}));
