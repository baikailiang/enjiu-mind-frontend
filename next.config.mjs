/** @type {import('next').NextConfig} */

// 同源转发：浏览器只请求面板自己的域名，于是跨域与后端 CORS 名单都不再参与，
// 分享出去的页面在别人机器上也能正常工作。
//
// 注意生效时机：生产模式下 rewrites() 只在 `next build` 时求值，结果会写进
// .next/routes-manifest.json，`next start` 直接读这份产物、不会重新调用本文件。
// 因此 API_PROXY_ORIGIN 必须在 build 之前设置，部署后改环境变量再重启是无效的。
// 前后端同机部署（后端在本机 8000）时用下面的默认值即可，无需设置；
// 后端在别的机器/容器上时才需要覆盖它，并重新打包。
const BACKEND_ORIGIN =
  process.env.API_PROXY_ORIGIN || "http://127.0.0.1:8000";

const nextConfig = {
  reactStrictMode: true,
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: `${BACKEND_ORIGIN}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
