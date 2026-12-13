import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    fs: { allow: [".."] }, // the web app imports ../shared
    proxy: { "/api": "http://localhost:8080", "/health": "http://localhost:8080", "/phone": "http://localhost:8080" },
  },
  build: { outDir: "dist", sourcemap: false },
});
