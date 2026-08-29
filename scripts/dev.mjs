/**
 * dev 入口：启动 next dev，并在其就绪后预热所有路由。
 *
 * 纯 Node 实现（不引入 concurrently 之类的依赖），Windows / macOS / Linux 通用。
 * 透传参数，例如 `npm run dev -- --turbo` 或 `npm run dev -- -p 3001`。
 */
import { spawn } from "node:child_process";
import { warmDevRoutes } from "./warm-dev-routes.mjs";

const args = process.argv.slice(2);

// 让预热脚本用到正确端口
const portFlagIndex = args.findIndex((a) => a === "-p" || a === "--port");
if (portFlagIndex !== -1 && args[portFlagIndex + 1]) {
  process.env.PORT = args[portFlagIndex + 1];
}

const child = spawn("next", ["dev", ...args], {
  stdio: "inherit",
  shell: true, // Windows 上需要 shell 才能解析 .cmd
});

child.on("exit", (code, signal) => {
  process.exit(signal ? 1 : (code ?? 0));
});

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => child.kill(sig));
}

// 预热失败不应影响 dev server
warmDevRoutes().catch((err) => console.log(`[warm] 预热异常: ${err.message}`));
