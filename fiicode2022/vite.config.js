import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// A relative base works on GitHub Pages and on Cloudflare Pages.
export default defineConfig({
  base: "./",
  plugins: [react()],
  build: { rollupOptions: { input: ["index.html", "login.html", "admin.html", "demo.html"] } },
});
