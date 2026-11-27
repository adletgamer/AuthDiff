import type { NextConfig } from "next";

const config: NextConfig = {
  transpilePackages: ["@authdiff/domain", "@authdiff/verification"],
};

export default config;
