/**
 * 流式接口（SSE）客户端：聊天 / 知识库 / 智能体任务 / 安全审批共用。
 *
 * 用 fetch + ReadableStream 手写解析（不引入额外依赖）：
 * - POST 携带 JSON body 与 Bearer Token（EventSource 做不到）；
 * - 兼容心跳注释行（": ping"）；
 * - 通过 AbortSignal 支持用户主动停止。
 */

export interface StreamHandlers {
  onEvent: (event: string, data: Record<string, unknown>) => void;
  /** SSE 的 id 行；任务中心用它做断线续传 */
  onId?: (id: string) => void;
  onError?: (error: Error) => void;
  /** 服务端正常结束（收到终止事件）或连接关闭 */
  onDone?: () => void;
  /**
   * 非 2xx 响应：返回 true 表示调用方已接管（例如智能体不可用要降级），
   * 不再调用 onError。默认不接管。
   */
  onHttpError?: (status: number, detail: string) => boolean;
}

function parseBlock(
  block: string,
): { event: string; data: string; id?: string } | null {
  let event = "";
  let id = "";
  const dataLines: string[] = [];
  for (const rawLine of block.split("\n")) {
    if (!rawLine || rawLine.startsWith(":")) continue; // 心跳/注释
    if (rawLine.startsWith("event:")) {
      event = rawLine.slice(6).trim();
    } else if (rawLine.startsWith("id:")) {
      id = rawLine.slice(3).trim();
    } else if (rawLine.startsWith("data:")) {
      dataLines.push(rawLine.slice(5).trimStart());
    }
  }
  if (!event && dataLines.length === 0) return null;
  return {
    event: event || "message",
    data: dataLines.join("\n"),
    id: id || undefined,
  };
}

export async function streamSSE(
  url: string,
  options: {
    method?: "GET" | "POST";
    body?: unknown;
    token?: string | null;
    signal?: AbortSignal;
    /** 额外的终止事件名：收到后立即结束流，不等连接关闭。
     *  workflow 的三个终止事件始终内置，无需重复声明。 */
    terminal?: Iterable<string>;
  },
  handlers: StreamHandlers,
): Promise<void> {
  const { method = "POST", body, token, signal } = options;
  const finalSignal = signal ?? new AbortController().signal;

  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: {
        Accept: "text/event-stream",
        "Cache-Control": "no-cache",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: finalSignal,
    });
  } catch (err) {
    if ((err as Error).name === "AbortError") {
      handlers.onDone?.();
      return;
    }
    handlers.onError?.(new Error(`连接运行服务失败：${(err as Error).message}`));
    return;
  }

  if (!res.ok || !res.body) {
    let detail = `运行请求失败 (${res.status})`;
    try {
      const data = (await res.json()) as { detail?: string };
      if (typeof data.detail === "string") detail = data.detail;
    } catch {
      // ignore
    }
    if (handlers.onHttpError?.(res.status, detail)) return;
    handlers.onError?.(new Error(detail));
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  const TERMINAL = new Set([
    "workflow.completed", "workflow.failed", "workflow.stopped",
    ...(options.terminal ?? []),
  ]);

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const parsed = parseBlock(block);
        if (!parsed) continue;
        let data: Record<string, unknown> = {};
        try {
          data = JSON.parse(parsed.data) as Record<string, unknown>;
        } catch {
          data = { raw: parsed.data };
        }
        if (parsed.id) handlers.onId?.(parsed.id);
        handlers.onEvent(parsed.event, data);
        if (TERMINAL.has(parsed.event)) {
          handlers.onDone?.();
          return;
        }
      }
    }
    // 服务端异常断流（没有终止事件）
    handlers.onDone?.();
  } catch (err) {
    if ((err as Error).name === "AbortError") {
      handlers.onDone?.();
      return;
    }
    handlers.onError?.(new Error(`读取运行事件流中断：${(err as Error).message}`));
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }
}
