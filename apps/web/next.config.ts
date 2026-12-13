import path from 'node:path';
import type { NextConfig } from 'next';
import { loadEnvConfig } from '@next/env';

// Один .env на весь проект — лежит в корне, рядом с главным package.json
const root = path.resolve(process.cwd(), '../..');
loadEnvConfig(root);

const nextConfig: NextConfig = {
  transpilePackages: ['@rdc/core', '@rdc/db'],
  serverExternalPackages: ['postgres'],
  outputFileTracingRoot: root,
  turbopack: { root },
  poweredByHeader: false,
  // Чтобы мини-приложение открывалось через временный туннель при разработке
  allowedDevOrigins: ['*.trycloudflare.com'],
};

export default nextConfig;
