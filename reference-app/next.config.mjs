// One codebase, two ways to host it:
//  - a Node server (Vercel, Netlify, a container…): Google sign-in, server-held GitHub token, Slack bot.
//  - a static site (GitHub Pages): `npm run build:pages`. No server, so each editor signs in with a GitHub token.
// Files named *.server.ts(x) exist only in the server build, *.static.tsx only in the static one.
const pages = process.env.NEXT_PUBLIC_HOSTING === "pages";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  pageExtensions: pages ? ["static.tsx", "tsx", "ts"] : ["server.tsx", "server.ts", "tsx", "ts"],
  ...(pages
    ? {
        output: "export",
        // A project site lives at https://USER.github.io/REPO, so every asset needs the /REPO prefix.
        basePath: process.env.NEXT_PUBLIC_BASE_PATH || "",
        images: { unoptimized: true },
      }
    : {}),
};
export default nextConfig;
