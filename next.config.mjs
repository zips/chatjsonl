/** @type {import('next').NextConfig} */
const nextConfig = {
  // A static site: everything runs in the browser, so it can be hosted anywhere.
  output: "export",
  // GitHub Pages serves the site under /chatjsonl; the Pages workflow sets this.
  basePath: process.env.PAGES_BASE_PATH || "",
};

export default nextConfig;
