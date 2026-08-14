import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

const src = path.resolve(__dirname, "src");

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": src,
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
  server: {
    proxy: {
      "/api": "http://127.0.0.1:7777",
    },
  },
  preview: {
    host: "0.0.0.0",
  },
});
