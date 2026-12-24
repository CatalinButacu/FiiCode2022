import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // Two applications, as the brief asks: citizens and town hall.
  // Small files stay files: the security policy does not allow data: addresses.
  build: { assetsInlineLimit: 0, rollupOptions: { input: ["index.html", "admin.html"] } },
});
