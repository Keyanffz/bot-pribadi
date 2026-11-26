import type { NextConfig } from "next";

const dev = process.env.NODE_ENV === "development";

const nextConfig: NextConfig = dev
  ? { rewrites: async () => [{ source: "/api/:path*", destination: "http://127.0.0.1:20130/api/:path*" }] }
  : { output: "export", images: { unoptimized: true } };

export default nextConfig;
