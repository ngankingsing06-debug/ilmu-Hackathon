import type { NextConfig } from "next";

const config: NextConfig = {
  // The dev-mode "N" badge sat over the sidebar in screenshots and demos (UI polish).
  devIndicators: false,
  // PGlite ships Postgres as WebAssembly with its own file loading; keep it out of the bundle.
  serverExternalPackages: ["@electric-sql/pglite"],
  // Setup files (a POS export for the setup check, a Supplier chat export) reach Server Actions as uploads of
  // up to 4 MB (ticket real-shop/09); the default is 1 MB. Vercel's own limit is 4.5 MB.
  experimental: { serverActions: { bodySizeLimit: "4.5mb" } },
  // The backend packages are NodeNext ESM: they import "./x.js" for the file "./x.ts". Turbopack
  // cannot map extensions (its resolveAlias is per module), so the app builds with webpack
  // (`--webpack` in package.json scripts) and maps .js imports to the TypeScript source here.
  webpack(webpackConfig: { resolve: { extensionAlias?: Record<string, string[]> } }) {
    webpackConfig.resolve.extensionAlias = { ".js": [".ts", ".tsx", ".js"] };
    return webpackConfig;
  },
};

export default config;
