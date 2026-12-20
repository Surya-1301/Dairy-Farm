import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 3000
  },
  preview: {
    host: true,
    allowedHosts: true,
    port: parseInt(process.env.PORT ?? "4173")
  }
});
