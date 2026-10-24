/**
 * 静态知识图谱概念向量自检卡片（设置 → 平台运营）。
 *
 * 守住三件事：
 * 1. 四种状态都能渲染出来，且 `stale` 会给出该跑的命令 —— 这块卡片存在的唯一理由
 *    就是把「换向量模型导致对齐静默失效」变成看得见的一行结论；
 * 2. `stale` / `empty` 才算「需要动作」，`ok` 不出现命令（避免正常态也吓人）；
 * 3. 「重跑体检」必须带 `refresh=true` —— 不带就打到服务端 5 分钟缓存上，
 *    点完看到还是旧结论，用户会以为按钮坏了。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { KgraphHealth } from "@/lib/api";

// vi.mock 的工厂会被提升到文件顶部，里面不能引用普通的顶层变量 —— 用 hoisted 建间谍
const { getKgraphHealth } = vi.hoisted(() => ({
  getKgraphHealth: vi.fn<(refresh?: boolean) => Promise<KgraphHealth>>(),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, getKgraphHealth };
});

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { KgraphHealthCard } from "@/components/settings/kgraph-health-card";

function health(partial: Partial<KgraphHealth> = {}): KgraphHealth {
  return {
    driver: "neo4j",
    ok: true,
    nodes: 251,
    rels: 333,
    degraded_reason: null,
    vector_check: {
      status: "ok",
      checked: 5,
      min_cosine: 1,
      avg_cosine: 1,
      model: "bge-m3",
      worst_concept: "PLC控制技术",
      detail: "存量概念向量与当前向量服务同源，正常",
    },
    ...partial,
  };
}

describe("概念向量自检卡片", () => {
  let host: HTMLDivElement;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    getKgraphHealth.mockReset();
  });

  afterEach(() => {
    errorSpy.mockRestore();
    document.body.innerHTML = "";
  });

  async function render(): Promise<void> {
    const root = createRoot(host);
    await act(async () => {
      root.render(<KgraphHealthCard />);
    });
  }

  function text(): string {
    return document.body.textContent ?? "";
  }

  function button(label: string): HTMLButtonElement {
    const el = Array.from(document.body.querySelectorAll("button")).find(
      (b) => b.textContent?.includes(label),
    );
    expect(el, `应存在「${label}」按钮`).toBeTruthy();
    return el!;
  }

  it("正常态：显示 ok 结论与余弦，且不出现重算命令", async () => {
    getKgraphHealth.mockResolvedValue(health());
    await render();

    expect(text()).toContain("静态知识图谱 · 概念向量");
    expect(text()).toContain("同源，正常");
    expect(text()).toContain("1.0000"); // 最低余弦
    expect(text()).toContain("bge-m3");
    expect(text()).not.toContain("force");
  });

  it("说清范围：只管静态本体的本地对齐，不涉及各知识库自己登记的向量模型", async () => {
    getKgraphHealth.mockResolvedValue(health());
    await render();

    expect(text()).toContain("本地对齐");
    expect(text()).toContain("不涉及各知识库");
  });

  it("stale 态：给出「向量模型已变」与 force 重算命令", async () => {
    getKgraphHealth.mockResolvedValue(
      health({
        vector_check: {
          status: "stale",
          checked: 5,
          min_cosine: -0.0472,
          avg_cosine: -0.0075,
          model: "bge-m3",
          worst_concept: "Hive数据仓库",
          detail: "存量概念向量不是当前模型算的",
        },
      }),
    );
    await render();

    expect(text()).toContain("向量模型已变，需重算");
    expect(text()).toContain("-0.0472");
    expect(text()).toContain("Hive数据仓库");
    expect(text()).toContain("force"); // 该跑的命令必须露出来
    expect(text()).toContain("/kgraph/ontology/seed");
  });

  it("unavailable 态：说明已在降级，不误导成需要重算", async () => {
    getKgraphHealth.mockResolvedValue(
      health({
        vector_check: { status: "unavailable", detail: "向量服务不可用，无法现算向量做比对" },
      }),
    );
    await render();

    expect(text()).toContain("无法判定");
    expect(text()).toContain("降级");
    expect(text()).not.toContain("force");
  });

  it("「重跑体检」带 refresh=true（否则打到服务端缓存上，看着像没反应）", async () => {
    getKgraphHealth.mockResolvedValue(health());
    await render();
    expect(getKgraphHealth).toHaveBeenCalledWith(false);

    getKgraphHealth.mockResolvedValue(
      health({ vector_check: { status: "ok", min_cosine: 1 } }),
    );
    await act(async () => {
      button("重跑体检").click();
    });

    expect(getKgraphHealth).toHaveBeenLastCalledWith(true);
  });

  it("请求失败时给出提示，不炸掉整个平台运营页", async () => {
    getKgraphHealth.mockRejectedValue(new Error("图存储暂不可用"));
    await render();

    expect(text()).toContain("读取失败");
    expect(text()).toContain("图存储暂不可用");
  });
});
