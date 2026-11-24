/**
 * 文档级「问 AI」的就绪门槛：
 * - 处理中 / 失败 / 未向量化都不能提问；
 * - 文档地图未就绪（building / failed / 缺失）也不能提问，避免静默降级 RAG；
 * - 旧任务没有 indexed 字段时按「已向量化」处理。
 */
import { describe, expect, it } from "vitest";

import {
  chatUnavailableReason,
  isChatReady,
  type ImportTask,
} from "@/types/knowledge";

function task(overrides: Partial<ImportTask>): ImportTask {
  return {
    status: "success",
    progress: 100,
    result: null,
    ...overrides,
  } as ImportTask;
}

describe("isChatReady", () => {
  it("解析中不能提问，并给出当前进度", () => {
    const pending = task({ status: "processing", progress: 42 });
    expect(isChatReady(pending, "ready")).toBe(false);
    expect(chatUnavailableReason(pending, "ready")).toContain("42%");
    expect(chatUnavailableReason(pending, "ready")).toContain("处理中");
  });

  it("导入失败不能提问", () => {
    const failed = task({ status: "failed", progress: 0 });
    expect(isChatReady(failed, "ready")).toBe(false);
    expect(chatUnavailableReason(failed, "ready")).toContain("失败");
  });

  it("解析成功但未向量化不能提问", () => {
    const notIndexed = task({
      result: { indexed: false, warning: "未向量化" },
    });
    expect(isChatReady(notIndexed, "ready")).toBe(false);
    expect(chatUnavailableReason(notIndexed, "ready")).toContain("向量化");
  });

  it("解析成功、已向量化且地图 ready 才能提问", () => {
    const ready = task({ result: { indexed: true } });
    expect(isChatReady(ready, "ready")).toBe(true);
    expect(chatUnavailableReason(ready, "ready")).toBe("");
  });

  it("地图生成中不能提问", () => {
    const ready = task({ result: { indexed: true } });
    expect(isChatReady(ready, "building")).toBe(false);
    expect(chatUnavailableReason(ready, "building")).toContain("生成中");
  });

  it("地图生成失败或缺失不能提问", () => {
    const ready = task({ result: { indexed: true } });
    expect(isChatReady(ready, "failed")).toBe(false);
    expect(chatUnavailableReason(ready, "failed")).toContain("失败");
    expect(isChatReady(ready, null)).toBe(false);
    expect(chatUnavailableReason(ready, null)).toContain("尚未就绪");
  });

  it("旧任务没有 indexed 字段时按已向量化处理", () => {
    const legacy = task({ result: {} });
    expect(isChatReady(legacy, "ready")).toBe(true);
    expect(chatUnavailableReason(legacy, "ready")).toBe("");
  });
});
