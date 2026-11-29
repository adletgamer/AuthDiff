import type { NextConfig } from "next";

const config: NextConfig = {
  transpilePackages: ["@authdiff/domain", "@authdiff/verification", "@authdiff/squads-adapter", "@authdiff/api-contracts"],
  serverExternalPackages: ["@sqds/multisig", "@solana/web3.js", "@vercel/sandbox"],
};

export default config;
