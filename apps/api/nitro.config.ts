import { resolve } from "node:path";
import { defineNitroConfig } from "nitropack/config";
import "./dev-server";
import "./env";

// https://nitro.build/config
export default defineNitroConfig({
  compatibilityDate: "latest",
  srcDir: "server",
  imports: false,
  alias: {
    "@": resolve(__dirname, "."),
    server: resolve(__dirname, "server"),
  },
  devServer: {
    watch: ["server/**/*"],
  },
  sourceMap: true,
  vercel: {
    config: {
      // Files jobs (BZ-159, BZ-161, BZ-162), each guarded by its own *_CRON_SECRET. Vercel
      // Cron calls them with GET and `Authorization: Bearer $CRON_SECRET`. All daily or
      // slower: Vercel Hobby rejects any cron that runs more than once a day.
      crons: [
        { path: "/api/files/jobs/sweep", schedule: "0 3 * * *" },
        { path: "/api/files/jobs/reconcile", schedule: "30 3 * * 0" },
        { path: "/api/files/jobs/cleanup", schedule: "0 4 * * *" },
        { path: "/api/files/jobs/overages", schedule: "30 4 * * *" },
      ],
    },
  },
  typescript: {
    generateTsConfig: false,
  },
  experimental: {
    openAPI: true,
  },
  openAPI: {
    production: "prerender",
  },
  esbuild: {
    options: {
      jsx: "automatic",
      jsxImportSource: "react",
    },
  },
  rollupConfig: {
    external: [
      // Don't externalize these packages - bundle them instead
      // This prevents ESM resolution issues in Vercel
    ],
    plugins: [],
  },
  // Ensure proper node compatibility
  node: true,
  // Additional build configuration for better dependency handling
  externals: {
    // Inline these dependencies to avoid ESM resolution issues
    inline: ["@polar-sh/sdk", "@polar-sh/better-auth", "better-auth", "zod", "zod-to-json-schema"],
  },
});
