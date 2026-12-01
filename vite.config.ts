import { fileURLToPath, URL } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    cloudflare(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon.svg", "brand/favicon.svg", "brand/icon-192.png", "brand/icon-512.png", "brand/icon-maskable.png"],
      manifest: {
        name: "Pick merch - raspberrycardinal",
        short_name: "Pick merch",
        description: "Đặt merch ATVNCG và quản lý đơn hàng",
        lang: "vi",
        theme_color: "#ffd6e3",
        background_color: "#fff7f2",
        display: "standalone",
        start_url: "/admin",
        icons: [
          { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
          { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "/brand/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        // Không precache index.html hay bundle JS/CSS có hash để tránh phát bản cũ sau deploy
        navigateFallback: null,
        globPatterns: ["**/*.{svg,png,woff2}"],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@shared": fileURLToPath(new URL("./shared", import.meta.url)),
    },
  },
  server: { host: true },
});
