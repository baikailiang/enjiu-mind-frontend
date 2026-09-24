import { defineConfig } from "vitest/config";
import path from "node:path";

/**
 * 前端单测配置。
 *
 * 目前只覆盖 zustand store 的纯逻辑（选中态、复制粘贴、删除），所以用 jsdom 环境
 * 就够 —— store 里只有 copySelection / pasteClipboard 用到了 window 上的剪贴板变量。
 *
 * 用 process.cwd() 而不是 __dirname / import.meta.url：本项目 package.json 没有
 * "type" 字段，配置在不同加载路径下可能被当 CJS 或 ESM 处理，cwd 是两者都稳的写法
 * （npm script 一定从项目根目录执行）。
 */
export default defineConfig({
  // 本项目 tsconfig 里是 "jsx": "preserve"（交给 Next 编译），vitest 用的 esbuild 拿到这个
  // 设置会退回经典的 React.createElement —— 测试文件里写 JSX 就会报
  // 「React is not defined」。这里显式指定 automatic，和 Next 的行为一致。
  esbuild: { jsx: "automatic" },
  resolve: {
    // 与 tsconfig.json 的 paths 保持一致：@/* -> 项目根
    alias: { "@": path.resolve(process.cwd()) },
  },
  test: {
    environment: "jsdom",
    include: ["components/**/*.test.{ts,tsx}", "lib/**/*.test.{ts,tsx}"],
  },
});
