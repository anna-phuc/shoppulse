import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@shoppulse/shared-types', '@shoppulse/realtime-client'],
};

export default nextConfig;
