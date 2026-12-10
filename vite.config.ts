import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const api = `http://127.0.0.1:${process.env.PORT ?? 3417}`;

export default defineConfig({
  root: "client",
  plugins: [react()],
  build: { outDir: "../dist", emptyOutDir: true },
  server: {
    port: Number(process.env.CLIENT_PORT ?? 5280),
    strictPort: true,
    host: true, // reachable from other computers and phones on your home network, so friends can join

    proxy: {
      "/api": api,
      "/socket.io": { target: api, ws: true },
    },
  },
});
