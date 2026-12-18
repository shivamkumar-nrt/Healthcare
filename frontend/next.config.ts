import type { NextConfig } from "next";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN || "localhost";
const projectRoot = dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  output: "standalone",
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
    ],
  },
  turbopack: {
    root: projectRoot,
  },
  experimental: {
    // proxy.ts buffers multipart bodies before forwarding them. Next truncates
    // that buffer at this limit (default 10MB) instead of failing, which
    // corrupts the upstream request. Must stay above the largest upload the API
    // accepts - currently 14MB consultation audio.
    proxyClientMaxBodySize: "16mb",
  },
  allowedDevOrigins: [
    `http://admin.${rootDomain}:3000`,
    `http://apollo.${rootDomain}:3000`,
    `http://${rootDomain}:3000`,
    `https://admin.${rootDomain}:3443`,
    `https://apollo.${rootDomain}:3443`,
    `https://${rootDomain}:3443`,
    "http://localtest.me:3000",
    "http://*.localtest.me:3000",
    "https://localtest.me:3443",
    "https://*.localtest.me:3443",
    "http://localhost:3000",
    "https://localhost:3443",
    `admin.${rootDomain}`,
    `apollo.${rootDomain}`,
    "localtest.me",
    "*.localtest.me",
    rootDomain,
  ],
};

export default nextConfig;
