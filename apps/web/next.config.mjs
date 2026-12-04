/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  output: "standalone",
  // Middleware redirects stay on the host the browser used. Without this, Next turns 127.0.0.1 into localhost in
  // middleware's req.url and in its redirect Location: another origin, without the session cookie.
  // (Route handlers are not covered by this flag; the sign-out route uses a relative Location instead.)
  skipMiddlewareUrlNormalize: true,
};
export default nextConfig;
