/**
 * 纯链接导入时，「知识图谱」「知识概览」两张能力卡不出现。
 *
 * 后端 URL 配置链路不认 `enable_kg` / `enable_overview` —— 这两个键不在
 * URL 白名单里（见 `app/services/import_capabilities.reject_unconsumed_keys`），
 * 纯链接批次带上会被 400 拒掉。所以开关留在界面上等于骗用户：
 * 勾了也不会有任何效果。判定口径必须与提交侧 `utils.ts` 的 `hasFiles` 一致。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useForm } from "react-hook-form";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// 默认值现在会把知识图谱 / 知识概览打开，两张卡里的深度思考模型下拉随之挂载；
// Radix Select 会实例化 ResizeObserver，jsdom 里没有，补一个空实现
class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverMock;

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    // 模型列表拉空：本用例只关心两张卡在不在，不关心选择器里的选项
    listModels: vi.fn().mockResolvedValue({ items: [] }),
    getModelCatalog: vi.fn().mockResolvedValue({ model_types: [] }),
  };
});

import { defaultValues } from "../schema";
import { StepIntent } from "../step-intent";
import type { WizardFile, WizardFormData } from "../types";

function Harness({ files, url }: { files: WizardFile[]; url: string }) {
  const { control, setValue } = useForm<WizardFormData>({
    defaultValues: { ...defaultValues, files, url },
  });
  return <StepIntent control={control} setValue={setValue} />;
}

const mounted: { container: HTMLDivElement; root: Root }[] = [];

beforeEach(() => {
  // 与 components/knowledge/__tests__/knowledge-dialog-ref.test.tsx 同一套：
  // 不打开这个开关，React 会为每次 act 打一条 console.error 警告
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  for (const item of mounted.splice(0)) {
    act(() => item.root.unmount());
    item.container.remove();
  }
});

async function renderStep(files: WizardFile[], url: string): Promise<string> {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted.push({ container, root });
  await act(async () => {
    root.render(<Harness files={files} url={url} />);
  });
  return container.textContent ?? "";
}

function file(type: WizardFile["type"], name: string): WizardFile {
  return { id: `${type}-${name}`, name, size: 1024, type };
}

describe("step-intent · 知识图谱与知识概览的可见性", () => {
  it("纯链接批次：两张卡都不渲染", async () => {
    const text = await renderStep([], "https://example.com/feed");
    expect(text).not.toContain("知识图谱");
    expect(text).not.toContain("知识概览");
  });

  it("有音频文件：两张卡都渲染", async () => {
    const text = await renderStep([file("audio", "lecture.mp3")], "");
    expect(text).toContain("知识图谱");
    expect(text).toContain("知识概览");
  });

  it("有视频文件：两张卡都渲染", async () => {
    const text = await renderStep([file("video", "lesson.mp4")], "");
    expect(text).toContain("知识图谱");
    expect(text).toContain("知识概览");
  });

  it("文档 / 图片：不受影响（回归保护）", async () => {
    expect(await renderStep([file("pdf", "a.pdf")], "")).toContain("知识图谱");
    expect(await renderStep([file("image", "a.png")], "")).toContain("知识图谱");
  });

  it("链接 + 音视频混传：仍然渲染（后端按来源切开，文件侧认它）", async () => {
    const text = await renderStep(
      [file("audio", "a.mp3")],
      "https://example.com/feed",
    );
    expect(text).toContain("知识图谱");
  });

  it("解析策略文案：已移除自动匹配提示，图谱/概览使用新表述", async () => {
    const text = await renderStep([file("image", "a.png")], "");
    expect(text).not.toContain("下方配置项已按上传内容自动匹配");
    expect(text).not.toContain("构建可关联的知识网络");
    expect(text).not.toContain("为整份材料生成结构化的内容摘要");
    expect(text).toContain("构建知识网络");
    expect(text).toContain("为每个文件生成结构化的知识概览");
  });
});
