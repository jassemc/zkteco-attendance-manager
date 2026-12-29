import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // Both use native/CJS internals (raw sockets, a .node binary) that must not be
  // bundled by Next's server compiler.
  serverExternalPackages: ['better-sqlite3', 'node-zklib'],
}

export default nextConfig
