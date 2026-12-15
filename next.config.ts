import type { NextConfig } from "next";

// COOP + COEP make the page cross-origin isolated, which @aztec/bb.js needs for multi-threaded proving (SharedArrayBuffer).
// "credentialless" (not "require-corp") so cross-origin images and embeds without CORP headers keep loading.
// Fonts are self-hosted by next/font, so they are same-origin and unaffected.
const headers = [
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
];

const nextConfig: NextConfig = {
  transpilePackages: ["stellar-confidential-token-sdk"],
  webpack: (config, { isServer }) => {
    config.experiments = { ...config.experiments, asyncWebAssembly: true, topLevelAwait: true };
    // bb.js and noir reference Node built-ins the browser doesn't need.
    config.resolve.fallback = { ...config.resolve.fallback, fs: false, path: false, crypto: false };
    // bb.js is never bundled for the browser: it is served intact from /vendor/bb (see lib/client/bb-loader.ts).
    if (!isServer) config.resolve.alias = { ...config.resolve.alias, "@aztec/bb.js": false };
    return config;
  },
  async headers() {
    return [{ source: "/:path*", headers }];
  },
};

export default nextConfig;
