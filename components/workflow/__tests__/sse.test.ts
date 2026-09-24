/**
 * 运行事件流（SSE）解析测试。
 *
 * `streamSSE` 是手写的 fetch + ReadableStream 解析（不引第三方库），所以「怎么切块、
 * 怎么拼块」全是我们自己的责任 —— 这类代码最容易在**跨 chunk 边界**上出问题：
 * 本地测试一次喂一整个响应看着都对，真机上网络一抖动、一个 JSON 被拆成两个 chunk，
 * 事件就解析不出来或者整个断流。所以这里专门按字节边界切开来喂。
 *
 * 另外几条是**用户能直接感知的行为**，也一并钉死：
 * 心跳注释不能当事件、终止事件之后要停、用户主动停止不算失败。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { streamSSE, type StreamHandlers } from "@/components/workflow/sse";

/** 造一个 SSE 响应；chunks 会按顺序逐个 enqueue，用来模拟网络分片 */
function sseResponse(chunks: string[], init: { status?: number; noBody?: boolean } = {}) {
  const status = init.status ?? 200;
  if (init.noBody) {
    return new Response(null, { status });
  }
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(encoder.encode(c));
      controller.close();
    },
  });
  return new Response(stream, { status, headers: { "Content-Type": "text/event-stream" } });
}

/** 收集所有回调，方便断言 */
function collector() {
  const events: { event: string; data: Record<string, unknown> }[] = [];
  const state = { errors: [] as string[], done: 0 };
  const handlers: StreamHandlers = {
    onEvent: (event, data) => events.push({ event, data }),
    onError: (e) => state.errors.push(e.message),
    onDone: () => {
      state.done += 1;
    },
  };
  return { events, state, handlers };
}

const run = (handlers: StreamHandlers) =>
  streamSSE("http://test/run", { body: { inputs: {} }, token: "t" }, handlers);

beforeEach(() => {
  vi.restoreAllMocks();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("streamSSE：事件解析", () => {
  it("按空行分块，逐条派发事件与 JSON 数据", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        sseResponse([
          'event: node.started\ndata: {"node_id":"llm_1"}\n\n',
          'event: node.finished\ndata: {"node_id":"llm_1","status":"succeeded"}\n\n',
        ]),
      ),
    );
    const { events, state, handlers } = collector();

    await run(handlers);

    expect(events).toEqual([
      { event: "node.started", data: { node_id: "llm_1" } },
      { event: "node.finished", data: { node_id: "llm_1", status: "succeeded" } },
    ]);
    // 流正常结束（没有终止事件）也要收尾，否则界面会一直停在「运行中」
    expect(state.done).toBe(1);
    expect(state.errors).toEqual([]);
  });

  it("**跨 chunk 边界**的事件能正确拼起来（最容易出 bug 的地方）", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        sseResponse([
          // 一条完整事件被切成三段：事件名 / JSON 前半 / JSON 后半
          "event: node.finish",
          'ed\ndata: {"node_id":"ll',
          'm_1","status":"succeeded"}\n\n',
        ]),
      ),
    );
    const { events, state, handlers } = collector();

    await run(handlers);

    expect(events).toEqual([{ event: "node.finished", data: { node_id: "llm_1", status: "succeeded" } }]);
    expect(state.errors).toEqual([]);
  });

  it("心跳注释行（: ping）不产生事件", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        sseResponse([": ping\n\n", ": ping\n\n", 'event: answer\ndata: {"chunk":"你好"}\n\n']),
      ),
    );
    const { events, handlers } = collector();

    await run(handlers);

    expect(events).toEqual([{ event: "answer", data: { chunk: "你好" } }]);
  });

  it("多行 data 用换行拼成一个字符串", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => sseResponse(['event: log\ndata: {"a":1}\ndata: 第二行\n\n'])),
    );
    const { events, handlers } = collector();

    await run(handlers);

    // 两行 data 拼起来不是合法 JSON，会走降级分支（见下一条）
    expect(events).toHaveLength(1);
    expect(events[0].data).toEqual({ raw: '{"a":1}\n第二行' });
  });

  it("JSON 解析不了时降级成 { raw }，不抛错也不丢事件", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => sseResponse(["event: node.log\ndata: 不是 JSON\n\n"])));
    const { events, state, handlers } = collector();

    await run(handlers);

    expect(events).toEqual([{ event: "node.log", data: { raw: "不是 JSON" } }]);
    expect(state.errors).toEqual([]);
  });

  it("没有 event: 字段时按默认事件名 message 处理", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => sseResponse(['data: {"x":1}\n\n'])));
    const { events, handlers } = collector();

    await run(handlers);

    expect(events).toEqual([{ event: "message", data: { x: 1 } }]);
  });
});

describe("streamSSE：终止与停止", () => {
  it.each(["workflow.completed", "workflow.failed", "workflow.stopped"])(
    "收到终止事件 %s 后触发 onDone 并停止读取后面的内容",
    async (terminal) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          sseResponse([
            `event: ${terminal}\ndata: {"status":"ok"}\n\n`,
            // 终止事件之后的内容不应该再被派发
            'event: answer\ndata: {"chunk":"不该出现"}\n\n',
          ]),
        ),
      );
      const { events, state, handlers } = collector();

      await run(handlers);

      expect(events.map((e) => e.event)).toEqual([terminal]);
      expect(state.done).toBe(1);
    },
  );

  it("用户主动停止（AbortError）算正常收尾，不算失败", async () => {
    const abortErr = new Error("aborted");
    abortErr.name = "AbortError";
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(abortErr)));
    const { state, handlers } = collector();

    await run(handlers);

    expect(state.done).toBe(1);
    expect(state.errors).toEqual([]);
  });
});

describe("streamSSE：失败路径", () => {
  it("连接不上时报「连接运行服务失败」", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("ECONNREFUSED"))));
    const { state, handlers } = collector();

    await run(handlers);

    expect(state.errors).toEqual(["连接运行服务失败：ECONNREFUSED"]);
    expect(state.done).toBe(0);
  });

  it("非 2xx 时把后端的 detail 原样带出来", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ detail: "工作流还没有草稿图" }), { status: 400 })),
    );
    const { state, handlers } = collector();

    await run(handlers);

    expect(state.errors).toEqual(["工作流还没有草稿图"]);
  });

  it("非 2xx 且响应不是 JSON 时退回状态码文案", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("boom", { status: 502 })));
    const { state, handlers } = collector();

    await run(handlers);

    expect(state.errors).toEqual(["运行请求失败 (502)"]);
  });

  it("响应没有 body 时报错而不是静默结束", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => sseResponse([], { noBody: true })));
    const { state, handlers } = collector();

    await run(handlers);

    expect(state.errors).toEqual(["运行请求失败 (200)"]);
  });
});

describe("streamSSE：请求构造", () => {
  it("POST + JSON body + Bearer Token + SSE 头", async () => {
    const fetchMock = vi.fn(async () => sseResponse([]));
    vi.stubGlobal("fetch", fetchMock);

    await streamSSE("http://test/run", { body: { inputs: { q: 1 } }, token: "tk" }, collector().handlers);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://test/run");
    expect(init.method).toBe("POST");
    expect(init.body).toBe(JSON.stringify({ inputs: { q: 1 } }));
    const headers = init.headers as Record<string, string>;
    expect(headers.Accept).toBe("text/event-stream");
    expect(headers["Content-Type"]).toBe("application/json");
    expect(headers.Authorization).toBe("Bearer tk");
  });

  it("没有 token 时不带 Authorization 头", async () => {
    const fetchMock = vi.fn(async () => sseResponse([]));
    vi.stubGlobal("fetch", fetchMock);

    await streamSSE("http://test/run", {}, collector().handlers);

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
  });
});
