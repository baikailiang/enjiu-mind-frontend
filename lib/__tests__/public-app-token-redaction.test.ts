/**
 * 公开分享的访问令牌不能出现在错误文案里（`lib/api.ts`）。
 *
 * 起因：令牌长在 `/public/apps/<token>` 路径中，网络失败时文案会把完整 URL 拼进去，
 * 而 `public-app-runner` 又直接把 `err.message` 渲染到页面上 —— 令牌等于显示在
 * 屏幕上，谁瞥见都能复制走。
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { getPublicWorkflowApp, invokePublicWorkflowApp } from "@/lib/api";

const TOKEN = "s3cr3t-share-token-value";
const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function failNetwork() {
  globalThis.fetch = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
}

async function errorMessageOf(promise: Promise<unknown>): Promise<string> {
  const err = await promise.then(
    () => {
      throw new Error("预期抛错，但请求成功了");
    },
    (e: Error) => e,
  );
  return err.message;
}

describe("公开分享令牌不进入错误文案", () => {
  it("详情接口连不上时隐藏令牌", async () => {
    failNetwork();
    const message = await errorMessageOf(getPublicWorkflowApp(TOKEN));
    expect(message).toContain("网络连接失败");
    expect(message).toContain("/public/apps/{token}");
    expect(message).not.toContain(TOKEN);
  });

  it("调用接口连不上时隐藏令牌", async () => {
    failNetwork();
    const message = await errorMessageOf(invokePublicWorkflowApp(TOKEN, { q: "x" }));
    expect(message).toContain("网络连接失败");
    expect(message).toContain("/public/apps/{token}");
    expect(message).not.toContain(TOKEN);
  });
});
