import type { NextConfig } from "next";

const config: NextConfig = {
  // Keep the development badge clear of the fixed mobile workspace navigation.
  devIndicators: false,
  // PGlite ships Postgres as WebAssembly with its own file loading; keep it out of the bundle.
  serverExternalPackages: ["@electric-sql/pglite"],
  // The backend packages are NodeNext ESM: they import "./x.js" for the file "./x.ts". Turbopack
  // cannot map extensions (its resolveAlias is per module), so the app builds with webpack
  // (`--webpack` in package.json scripts) and maps .js imports to the TypeScript source here.
  webpack(webpackConfig: { resolve: { extensionAlias?: Record<string, string[]> } }) {
    webpackConfig.resolve.extensionAlias = { ".js": [".ts", ".tsx", ".js"] };
    return webpackConfig;
  },
};

export default config;
