/**
 * 开发模式路由预热。
 *
 * `next dev` 是按需编译的：某个路由第一次被请求时才会走 webpack 编译，
 * 因此首次点击进入 /knowledge/[id] 要等编译（实测 5~30s），之后命中缓存才秒开。
 * App Router 的 <Link prefetch> 在开发模式下是空操作，靠 hover 预取救不回来。
 *
 * 这个脚本在 dev server 起来后按顺序请求一遍所有路由，把编译提前到你还在
 * 登录 / 看列表的时候完成。串行请求是有意的：并发会让 webpack 反复失效重编。
 */
import { readdirSync } from "node:fs";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";

const PORT = process.env.PORT || "4000";
const ORIGIN = `http://127.0.0.1:${PORT}`;
const APP_DIR = fileURLToPath(new URL("../app", import.meta.url));

/** 动态段用什么值去预热（只是为了触发编译，不要求真实存在） */
const DYNAMIC_PLACEHOLDER = "1";

/** 递归收集 app 目录下所有 page.tsx，转成可请求的 URL 路径 */
function collectRoutes(dir = APP_DIR, segments = []) {
  const routes = [];
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return routes;
  }

  for (const entry of entries) {
    if (entry.isDirectory()) {
      const name = entry.name;
      // 私有目录 / 并行路由 / 误建的目录一律跳过
      if (name.startsWith("_") || name.startsWith("@") || name.includes("$")) continue;

      if (/^\(.+\)$/.test(name)) {
        // 路由组不参与 URL
        routes.push(...collectRoutes(join(dir, name), segments));
      } else if (/^\[.+\]$/.test(name)) {
        routes.push(...collectRoutes(join(dir, name), [...segments, DYNAMIC_PLACEHOLDER]));
      } else {
        routes.push(...collectRoutes(join(dir, name), [...segments, name]));
      }
    } else if (/^page\.(tsx|ts|jsx|js)$/.test(entry.name)) {
      routes.push("/" + segments.join("/"));
    }
  }
  return routes;
}

async function waitForServer(timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      await fetch(ORIGIN, { method: "HEAD" });
      return true;
    } catch {
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  return false;
}

export async function warmDevRoutes() {
  if (!(await waitForServer())) {
    console.log("[warm] dev server 未就绪，跳过预热");
    return;
  }

  const routes = [...new Set(collectRoutes())].sort();
  console.log(`[warm] 预编译 ${routes.length} 个路由…`);

  for (const route of routes) {
    const started = Date.now();
    try {
      const res = await fetch(ORIGIN + route, { headers: { "User-Agent": "next-dev-warmup" } });
      const ms = Date.now() - started;
      // 慢的才打印，避免刷屏
      if (ms > 800) console.log(`[warm] ${route} ${res.status} ${(ms / 1000).toFixed(1)}s`);
    } catch (err) {
      console.log(`[warm] ${route} 失败: ${err.message}`);
    }
  }

  console.log("[warm] 预编译完成，现在点进任意页面都是秒开");
}

// 允许单独执行：node scripts/warm-dev-routes.mjs
const invokedDirectly =
  process.argv[1] && import.meta.url.endsWith(process.argv[1].split(sep).join("/"));
if (invokedDirectly) {
  await warmDevRoutes();
}
