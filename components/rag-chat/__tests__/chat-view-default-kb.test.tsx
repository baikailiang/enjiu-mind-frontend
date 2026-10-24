/**
 * 「默认知识库选择」的回归测试（修复「全部知识库」提问必失败）。
 *
 * 背景：下拉默认是「全部知识库」，而不同知识库可能登记不同向量模型 —— 按租户
 * 默认模型算出来的查询向量只能命中同模型的空间，「全部」会**静默漏检**（旧后端
 * 甚至直接报错）。所以列表加载后必须默认落到一个具体知识库。
 *
 * 这里不渲染下拉内部（radix 选项在弹层里，断言 DOM 很脆），改为断言传给
 * `useRagChat` 的 kbId —— 它才是真正发给后端的检索范围，最贴近缺陷本身。
 * 同时守住另一条边界：列表为空 / 加载失败时不许提问（否则照样发出 null）。
 * 「用户手动选过的全部不被覆盖」由组件里的 kbManuallyChosenRef + 函数式更新保证。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { KnowledgeBase } from "@/types/knowledge";

// vi.mock 工厂会被提升到文件顶部，里面不能引用普通顶层变量 —— 用 hoisted 建间谍
const { listKnowledgeBases } = vi.hoisted(() => ({ listKnowledgeBases: vi.fn() }));

const { useRagChat } = vi.hoisted(() => ({
  // 显式标注入参：否则 vi.fn 推断成无参签名，mock.calls 是长度 0 的元组，
  // 取 calls[n][0] 会直接报类型错误
  useRagChat: vi.fn<
    (kbId: number | null) => {
      conversations: never[];
      conversation: null;
      conversationId: null;
      messages: never[];
      streaming: boolean;
      ready: boolean;
      listError: boolean;
      hasMore: boolean;
      loadingOlder: boolean;
      send: () => Promise<void>;
      stop: () => void;
      regenerate: () => void;
      newConversation: () => void;
      selectConversation: () => Promise<void>;
      renameConversation: () => Promise<void>;
      deleteConversation: () => Promise<void>;
      loadOlder: () => Promise<void>;
    }
  >(() => ({
    conversations: [],
    conversation: null,
    conversationId: null,
    messages: [],
    streaming: false,
    ready: true,
    listError: false,
    hasMore: false,
    loadingOlder: false,
    send: vi.fn(),
    stop: vi.fn(),
    regenerate: vi.fn(),
    newConversation: vi.fn(),
    selectConversation: vi.fn(),
    renameConversation: vi.fn(),
    deleteConversation: vi.fn(),
    loadOlder: vi.fn(),
  })),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, listKnowledgeBases };
});

vi.mock("@/components/rag-chat/use-rag-chat", () => ({ useRagChat }));

// 播放器 / 溯源面板与本用例无关，用空桩避免引入 radix 与媒体元素的噪声
vi.mock("@/components/rag-chat/media-player-dialog", () => ({ MediaPlayerDialog: () => null }));
vi.mock("@/components/rag-chat/sources-panel", () => ({ SourcesPanel: () => null }));

import { RagChatView } from "@/components/rag-chat/chat-view";

function kb(id: number, name: string): KnowledgeBase {
  return {
    id,
    name,
    description: "",
    embedding_model_id: null,
    doc_count: 0,
    updated_at: "2026-01-01T00:00:00",
    created_at: "2026-01-01T00:00:00",
  };
}

describe("RAG 问答默认知识库选择", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    // jsdom 没有实现 scrollIntoView，消息流挂载时会调它，不打桩会抛 TypeError
    Element.prototype.scrollIntoView = vi.fn();
    listKnowledgeBases.mockReset();
    useRagChat.mockClear();
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  async function render(): Promise<void> {
    root = createRoot(host);
    await act(async () => {
      root.render(<RagChatView />);
    });
    // 列表请求是异步的，再放行一轮微任务让 setKbId 生效
    await act(async () => {
      await Promise.resolve();
    });
  }

  function lastKbId(): number | null {
    const calls = useRagChat.mock.calls;
    return calls[calls.length - 1][0];
  }

  it("列表加载后自动选中第一个知识库，不再以 null（全部）提问", async () => {
    listKnowledgeBases.mockResolvedValue({
      items: [kb(7, "机器学习"), kb(8, "岗位标准")],
      total: 2,
    });
    await render();

    expect(lastKbId()).toBe(7);
  });

  it("列表为空时禁用提问并提示先建库", async () => {
    listKnowledgeBases.mockResolvedValue({ items: [], total: 0 });
    await render();

    const textarea = document.querySelector("textarea") as HTMLTextAreaElement;
    expect(textarea.disabled).toBe(true);
    expect(document.body.textContent).toContain("请先创建并导入知识库");
    // 没自动选中任何库，kbId 仍是 null —— 但输入已被禁用，不会发出去
    expect(lastKbId()).toBeNull();
  });

  it("列表加载失败时禁用提问并提示刷新重试", async () => {
    listKnowledgeBases.mockRejectedValue(new Error("网络错误"));
    await render();

    const textarea = document.querySelector("textarea") as HTMLTextAreaElement;
    expect(textarea.disabled).toBe(true);
    expect(document.body.textContent).toContain("知识库列表加载失败");
  });
});
