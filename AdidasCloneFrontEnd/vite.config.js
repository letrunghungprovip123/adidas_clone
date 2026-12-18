import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: "0.0.0.0",
    port: 3001,
    allowedHosts: true,
    proxy: {
      "/_api": {
        target: "http://127.0.0.1:4300",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/_api/, ""),
        configure: (proxy) => {
          proxy.on("proxyReq", (proxyReq) => {
            // Normalize Origin header so Backend CORS always accepts proxied tunnel requests
            proxyReq.setHeader("origin", "http://localhost:3001");
          });
        },
      },
    },
  },
});
