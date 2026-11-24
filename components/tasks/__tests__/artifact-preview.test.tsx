/**
 * 任务产物 PDF 预览：带 Token 拉取原文件，生成 blob URL 后交给浏览器原生
 * PDF 查看器；对象 URL 在卸载时释放。图片仍走“请下载查看”兜底。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ArtifactPreview } from "../artifact-preview";

const mounted: { container: HTMLDivElement; root: Root }[] = [];
const originalCreateObjectURL = URL.createObjectURL;
const originalRevokeObjectURL = URL.revokeObjectURL;

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  window.localStorage.setItem("enjiu_token", "token-1");
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn(() => "blob:pdf-preview"),
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    value: vi.fn(),
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      blob: async () => new Blob([new Uint8Array([37, 80, 68, 70])], {
        type: "application/pdf",
      }),
      text: async () => "",
    })),
  );
});

afterEach(() => {
  for (const item of mounted.splice(0)) {
    act(() => item.root.unmount());
    item.container.remove();
  }
  vi.unstubAllGlobals();
  window.localStorage.clear();
  if (originalCreateObjectURL) {
    URL.createObjectURL = originalCreateObjectURL;
  } else {
    delete (URL as unknown as Record<string, unknown>).createObjectURL;
  }
  if (originalRevokeObjectURL) {
    URL.revokeObjectURL = originalRevokeObjectURL;
  } else {
    delete (URL as unknown as Record<string, unknown>).revokeObjectURL;
  }
});

async function renderArtifact(kind: "pdf" | "image") {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted.push({ container, root });
  await act(async () => {
    root.render(
      <ArtifactPreview
        kind={kind}
        content=""
        url="http://api.test/agent-tasks/1/artifacts/2/download"
      />,
    );
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return container;
}

describe("ArtifactPreview PDF", () => {
  it("拉取原文件并用 iframe 渲染", async () => {
    const container = await renderArtifact("pdf");
    const fetchMock = vi.mocked(fetch);

    expect(fetchMock).toHaveBeenCalledWith(
      "http://api.test/agent-tasks/1/artifacts/2/download",
      { headers: { Authorization: "Bearer token-1" } },
    );
    const frame = container.querySelector("iframe");
    expect(frame).toBeTruthy();
    expect(frame?.getAttribute("src")).toBe("blob:pdf-preview");
    expect(container.textContent).not.toContain("暂不支持在线预览");
  });

  it("卸载时释放 blob URL", async () => {
    await renderArtifact("pdf");
    act(() => {
      for (const item of mounted.splice(0)) {
        item.root.unmount();
        item.container.remove();
      }
    });
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:pdf-preview");
  });

  it("图片仍提示下载查看", async () => {
    const container = await renderArtifact("image");
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
    expect(container.textContent).toContain("暂不支持在线预览");
  });
});
