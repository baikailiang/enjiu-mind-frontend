/**
 * 「执行元数据」展示块的行为测试。
 *
 * 分两类数据验证：
 *  - 条件分支节点（branch + evaluated）→ 专有「走了哪条分支 + 逐条求值」渲染；
 *  - 其它节点 → 一句话摘要 + 字段名→中文的键值清单 + 底部「原始 JSON」折叠区。
 * 数据用的是**真实运行**里各执行器产出的 execution_metadata 原样。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { MetadataView } from "@/components/workflow/DebugPanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** 真实运行载荷：输入「我要申请退款」，分支1 命中、没轮到分支2 */
const IF_ELSE_METADATA = {
  branch: "case-c1",
  inputs: { cases: 2 },
  evaluated: [
    { case_id: "c1", title: "条件 1", passed: true, conditions: [{ left: "我要申请退款", operator: "contains", right: "退款", passed: true }] },
    { case_id: "c2", title: "条件 2", passed: false, conditions: [{ left: "我要申请退款", operator: "contains", right: "发票", passed: false }] },
  ],
};

/** HTTP 节点：method/url/body_type 在 inputs 里，actual_url/response_bytes 在顶层 */
const HTTP_METADATA = {
  inputs: { method: "GET", url: "https://httpbingo.org/get", headers: {}, params: {}, body_type: "none" },
  actual_url: "https://httpbingo.org/get",
  response_bytes: 849,
};

/** 知识库检索 */
const KB_METADATA = {
  inputs: { kb_id: 3, query: "退款政策", top_k: 5, score_threshold: 0.7, max_chars: 2000 },
  kb_id: 3,
  raw_hit_count: 8,
  filtered_by_threshold: 3,
};

/** LLM */
const LLM_METADATA = {
  inputs: { system_prompt: "你是一个助手。", prompt: "数到 10" },
  model: "qwen-plus",
  provider: "qwen",
  stream: true,
  reply_to_user: false,
  temperature: 0.7,
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

const renderMeta = (nodeType: string, metadata: Record<string, unknown> | null | undefined) => {
  act(() => root.render(<MetadataView nodeType={nodeType} metadata={metadata} />));
  return (container.textContent ?? "").replace(/\s+/g, " ");
};

describe("执行元数据展示块：条件分支", () => {
  it("显示走了哪条分支（含分支标题与标识）", () => {
    const t = renderMeta("if_else", IF_ELSE_METADATA);
    expect(t).toContain("走的分支");
    expect(t).toContain("条件 1");
    expect(t).toContain("case-c1");
  });
  it("每条分支标出命中/未命中", () => {
    const t = renderMeta("if_else", IF_ELSE_METADATA);
    expect(t).toContain("命中");
    expect(t).toContain("未命中");
  });
  it("逐条显示左值 + 运算符中文 + 右值 + 是否通过", () => {
    const t = renderMeta("if_else", IF_ELSE_METADATA);
    expect(t).toContain("我要申请退款");
    expect(t).toContain("包含");
    expect(t).toContain("退款");
    expect(t).toContain("发票");
    expect(t).toContain("通过");
    expect(t).toContain("不通过");
  });
  it("空值显示成「（空）」，走否则显示中文", () => {
    const t = renderMeta("if_else", {
      branch: "else",
      evaluated: [{ case_id: "c1", title: "条件 1", passed: false, conditions: [{ left: "", operator: "contains", right: "退款", passed: false }] }],
    });
    expect(t).toContain("否则");
    expect(t).toContain("（空）");
  });
  it("不需要右值的运算符不渲染右值", () => {
    const t = renderMeta("if_else", {
      branch: "case-c1",
      evaluated: [{ case_id: "c1", title: "条件 1", passed: true, conditions: [{ left: "x", operator: "empty", passed: true }] }],
    });
    expect(t).toContain("为空");
    expect(t).not.toContain("（空）");
  });
});

describe("执行元数据展示块：其它节点（摘要 + 中文键值 + 原始 JSON 折叠）", () => {
  it("HTTP 节点：一句话摘要", () => {
    const t = renderMeta("http_request", HTTP_METADATA);
    expect(t).toContain("GET 请求");
    expect(t).toContain("httpbingo.org/get");
    expect(t).toContain("849 B"); // 字节格式化
  });

  it("HTTP 节点：字段名翻译成中文，而不是英文 key", () => {
    const t = renderMeta("http_request", HTTP_METADATA);
    expect(t).toContain("请求方法");
    expect(t).toContain("实际请求地址");
    expect(t).toContain("响应大小");
    expect(t).toContain("正文类型");
  });

  it("知识库检索：摘要说明命中与过滤数", () => {
    const t = renderMeta("knowledge_retrieval", KB_METADATA);
    expect(t).toContain("召回 8 条");
    expect(t).toContain("3 条被分数阈值过滤");
    expect(t).toContain("TopK 5");
  });

  it("LLM：摘要说明模型/温度/流式/是否推给用户", () => {
    const t = renderMeta("llm", LLM_METADATA);
    expect(t).toContain("模型 qwen-plus");
    expect(t).toContain("温度 0.7");
    expect(t).toContain("流式 是");
    expect(t).toContain("推给用户 否");
  });

  it("布尔值显示成「是/否」", () => {
    const t = renderMeta("llm", LLM_METADATA);
    expect(t).toContain("是");
    expect(t).toContain("否");
  });

  it("保留「原始 JSON」折叠区（排查用）", () => {
    const t = renderMeta("http_request", HTTP_METADATA);
    expect(t).toContain("原始 JSON");
  });

  it("长文本折叠：默认截断、有「展开」入口", () => {
    const t = renderMeta("llm", { inputs: { prompt: "长".repeat(500) }, model: "qwen-plus" });
    expect(t).toContain("展开");
  });

  it("没有元数据时给一句说明", () => {
    expect(renderMeta("http_request", null)).toContain("没有执行元数据");
    expect(renderMeta("http_request", {})).toContain("没有执行元数据");
  });
});