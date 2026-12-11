import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@shoppulse/shared-types', '@shoppulse/realtime-client'],
  async redirects() {
    return [{ source: '/', destination: '/admin', permanent: false }];
  },
};

export default nextConfig;
