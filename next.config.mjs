import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
export default {
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  // The desktop app ships its own small server (see desktop/build.mjs).
  ...(process.env.ESB_DESKTOP_BUILD ? { output: 'standalone', distDir: '.next-desktop' } : {}),
  turbopack: { root },
  outputFileTracingRoot: root,
  serverExternalPackages: ['postgres'],
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Referrer-Policy', value: 'same-origin' },
      ],
    }];
  },
};
