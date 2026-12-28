import type { NextConfig } from 'next';

const SECURITY_HEADERS = [
  {
    key: 'X-Content-Type-Options',
    value: 'nosniff',
  },
  {
    key: 'Referrer-Policy',
    value: 'strict-origin-when-cross-origin',
  },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=()',
  },
  {
    key: 'X-DNS-Prefetch-Control',
    value: 'off',
  },
];

const NO_STORE_HEADERS = [
  {
    key: 'Cache-Control',
    value: 'no-store, no-cache, must-revalidate, private',
  },
  {
    key: 'Pragma',
    value: 'no-cache',
  },
  {
    key: 'Expires',
    value: '0',
  },
];

const isLowMemoryDev = process.env.ELIGIBLEIQ_LOW_MEMORY_DEV === 'true';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ['@electric-sql/pglite', 'firebase-admin'],
  onDemandEntries: {
    maxInactiveAge: isLowMemoryDev ? 10 * 1000 : 25 * 1000,
    pagesBufferLength: isLowMemoryDev ? 1 : 2,
  },
  experimental: {
    webpackMemoryOptimizations: true,
    preloadEntriesOnStart: false,
    workerThreads: false,
    cpus: 1,
  },
  // Firestore loads its optional transport and protobuf descriptors at runtime.
  outputFileTracingIncludes: {
    '/*': ['node_modules/@google-cloud/firestore/build/protos/**/*', 'node_modules/google-gax/build/protos/**/*'],
  },
  outputFileTracingExcludes: {
    '*': [
      'node_modules/@electric-sql/**',
      'node_modules/firebase-tools/**',
      'node_modules/typescript/**',
      'node_modules/eslint/**',
    ],
  },
  // Allow access to remote image placeholder.
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'picsum.photos',
        port: '',
        pathname: '/**', // This allows any path under the hostname
      },
    ],
  },
  transpilePackages: ['motion'],
  async redirects() {
    return ['tab','view'].map(key=>({
      source:'/',
      has:[{type:'query' as const,key,value:'dashboard'}],
      destination:'/smart-apply',
      permanent:false,
    }));
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: SECURITY_HEADERS,
      },
      {
        source: '/api/v1/auth/:path*',
        headers: NO_STORE_HEADERS,
      },
      {
        source: '/api/v1/users/:path*',
        headers: NO_STORE_HEADERS,
      },
      {
        source: '/api/v1/admin/:path*',
        headers: NO_STORE_HEADERS,
      },
      {
        source: '/api/v1/organizations/workspace',
        headers: NO_STORE_HEADERS,
      },
      {
        source: '/api/v1/organizations/:id/:path*',
        headers: NO_STORE_HEADERS,
      },
      {
        source: '/api/v1/notifications/:path*',
        headers: NO_STORE_HEADERS,
      },
      {
        source: '/api/v1/analytics/:path*',
        headers: NO_STORE_HEADERS,
      },
      {
        source: '/admin/:path*',
        headers: NO_STORE_HEADERS,
      },
      {
        source: '/organization/:path*',
        headers: NO_STORE_HEADERS,
      },
      {
        source: '/settings/:path*',
        headers: NO_STORE_HEADERS,
      },
    ];
  },
  webpack: (config, { dev }) => {
    config.parallelism = 1;
    // HMR is disabled in AI Studio via DISABLE_HMR env var.
    // Do not modify—file watching is disabled to prevent flickering during agent edits.
    if (dev && process.env.DISABLE_HMR === 'true') {
      config.watchOptions = {
        ignored: /.*/,
      };
    }
    if (!dev || isLowMemoryDev) {
      config.cache = false;
    }
    return config;
  },
};

export default nextConfig;
