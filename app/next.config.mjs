import { createRequire } from "node:module";
// Use Next's own bundled webpack (a standalone `webpack` install conflicts
// with it at build time — ProvidePlugin then throws `path.range is not a function`).
import webpack from "next/dist/compiled/webpack/webpack-lib.js";

const require = createRequire(import.meta.url);

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "export",
  basePath: "/strike-predict",
  images: { unoptimized: true },
  webpack: (config) => {
    // @solana/web3.js needs Buffer in the browser; @anchor-lang/core's
    // browser build references Node-only modules — stub them out.
    config.resolve.fallback = {
      ...config.resolve.fallback,
      buffer: require.resolve("buffer"),
      fs: false,
      net: false,
      tls: false,
      child_process: false,
      os: false,
      path: false,
      crypto: false,
    };
    config.plugins.push(
      new webpack.ProvidePlugin({ Buffer: ["buffer", "Buffer"] }),
    );
    return config;
  },
};

export default nextConfig;
