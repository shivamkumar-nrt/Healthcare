import type { NextConfig } from 'next';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeBasePath } from './src/lib/basePath';

const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN || 'localhost';
const projectRoot = dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The repo already has its own AGENTS.md at the root; a generated one here
  // would shadow it for anything reading the nearest file.
  agentRules: false,
  // `/pharmacy` in production, where the terminal shares the EMR's host; empty
  // in development, where it has its own port. See src/lib/basePath.ts.
  basePath: normalizeBasePath(process.env.NEXT_PUBLIC_BASE_PATH),
  // The Docker build sets NEXT_OUTPUT_STANDALONE=1: a self-contained server.js
  // carrying only the traced node_modules, so the image does not ship the whole
  // dependency tree. Off otherwise, because `npm start` cannot serve that output.
  ...(process.env.NEXT_OUTPUT_STANDALONE === '1' ? { output: 'standalone' as const } : {}),
  turbopack: {
    root: projectRoot,
  },
  experimental: {
    // proxy.ts buffers request bodies before forwarding them upstream. Next
    // truncates that buffer at this limit rather than failing, which would
    // corrupt an import upload on its way to the backend.
    proxyClientMaxBodySize: '16mb',
  },
  allowedDevOrigins: [
    `http://${rootDomain}:3020`,
    `http://*.${rootDomain}:3020`,
    'http://localhost:3020',
    'localtest.me',
    '*.localtest.me',
    rootDomain,
  ],
};

export default nextConfig;
