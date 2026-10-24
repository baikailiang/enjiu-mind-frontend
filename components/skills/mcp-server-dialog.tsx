"use client";

import { useEffect, useState } from "react";
import { HelpCircle, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { ApiError, createMcpServer, updateMcpServer } from "@/lib/api";
import type { McpAuthType, McpServer, McpServerCreate, McpTransport } from "@/types/mcp";
import { MCP_AUTH_LABELS, MCP_TRANSPORT_LABELS } from "@/types/mcp";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SecretInput } from "@/components/ui/secret-input";
import { Switch } from "@/components/ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

function DialogHelp() {
  return (
    <TooltipProvider delayDuration={100}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label="查看 MCP 服务器说明"
            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-brand-50 hover:text-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-500/30 dark:text-stone-500 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
          >
            <HelpCircle className="h-4 w-4" aria-hidden />
          </button>
        </TooltipTrigger>
        <TooltipContent
          side="bottom"
          align="start"
          className="max-w-sm px-3 py-2 text-sm leading-relaxed"
        >
          配置外部 MCP 服务器。保存后可「测试连接」并「同步」出它提供的工具。
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/**
 * 新增 / 编辑 MCP 服务器的弹窗。
 *
 * `server` 为 null 表示新增。编辑时**不回填明文令牌**（后端只给掩码），
 * 令牌留空即表示"不改动鉴权"。
 */
export function McpServerDialog({
  open,
  onOpenChange,
  server,
  isSuperuser,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null = 新增 */
  server: McpServer | null;
  /** stdio 传输只对平台超管开放 */
  isSuperuser: boolean;
  onSaved: () => void;
}) {
  const isEdit = server !== null;
  const [name, setName] = useState("");
  const [transport, setTransport] = useState<McpTransport>("streamable_http");
  const [url, setUrl] = useState("");
  const [command, setCommand] = useState("");
  const [argsText, setArgsText] = useState("");
  const [authType, setAuthType] = useState<McpAuthType>("none");
  const [token, setToken] = useState("");
  const [headerName, setHeaderName] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(server?.name ?? "");
    setTransport(server?.transport ?? "streamable_http");
    setUrl(server?.url ?? "");
    setCommand(server?.command ?? "");
    setArgsText((server?.args ?? []).join(" "));
    setAuthType(server?.auth_type ?? "none");
    // 令牌永远不预填：后端只回掩码
    setToken("");
    setHeaderName("");
    setEnabled(server?.is_enabled ?? true);
    setError(null);
    setBusy(false);
  }, [open, server]);

  async function submit() {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("请填写服务器名称");
      return;
    }
    if (transport === "stdio") {
      if (!isSuperuser) {
        setError("stdio 传输会在本机执行命令，仅平台超管可配置");
        return;
      }
      if (!command.trim()) {
        setError("stdio 传输必须填写要执行的命令");
        return;
      }
    } else if (!/^https?:\/\//i.test(url.trim())) {
      setError("请填写完整的 http(s) 地址");
      return;
    }

    const payload: McpServerCreate = {
      name: trimmedName,
      transport,
      url: transport === "stdio" ? null : url.trim(),
      command: transport === "stdio" ? command.trim() : null,
      args: transport === "stdio" && argsText.trim() ? argsText.trim().split(/\s+/) : null,
      auth_type: authType,
      is_enabled: enabled,
    };
    if (token.trim()) payload.token = token.trim();
    if (authType === "api_key_header" && headerName.trim()) payload.header_name = headerName.trim();

    setBusy(true);
    try {
      if (server) await updateMcpServer(server.id, payload);
      else await createMcpServer(payload);
      toast.success(isEdit ? "已保存" : "已新增 MCP 服务器");
      onSaved();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "保存失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-1.5">
            <DialogTitle>{isEdit ? "编辑 MCP 服务器" : "新增 MCP 服务器"}</DialogTitle>
            <DialogHelp />
          </div>
          <DialogDescription>填写服务器连接与鉴权信息。</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 pt-1">
          <div className="space-y-1.5">
            <Label>名称</Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：生产环境 MCP"
              maxLength={100}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>传输方式</Label>
              <Select value={transport} onValueChange={(v) => setTransport(v as McpTransport)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(["streamable_http", "sse"] as McpTransport[]).map((t) => (
                    <SelectItem key={t} value={t}>
                      {MCP_TRANSPORT_LABELS[t]}
                    </SelectItem>
                  ))}
                  {isSuperuser ? (
                    <SelectItem value="stdio">{MCP_TRANSPORT_LABELS.stdio}</SelectItem>
                  ) : null}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>鉴权方式</Label>
              <Select value={authType} onValueChange={(v) => setAuthType(v as McpAuthType)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(MCP_AUTH_LABELS) as McpAuthType[]).map((a) => (
                    <SelectItem key={a} value={a}>
                      {MCP_AUTH_LABELS[a]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {transport === "stdio" ? (
            <>
              <div className="space-y-1.5">
                <Label>命令</Label>
                <Input
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                  placeholder="例如：npx"
                  className="font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <Label>参数（空格分隔）</Label>
                <Input
                  value={argsText}
                  onChange={(e) => setArgsText(e.target.value)}
                  placeholder="-y @modelcontextprotocol/server-filesystem /tmp"
                  className="font-mono"
                />
              </div>
            </>
          ) : (
            <div className="space-y-1.5">
              <Label>服务器地址</Label>
              <Input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://example.com/mcp"
                className="font-mono"
              />
            </div>
          )}

          {authType !== "none" ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>{isEdit ? "令牌（留空不改）" : "令牌"}</Label>
                <SecretInput
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="令牌"
                />
              </div>
              {authType === "api_key_header" ? (
                <div className="space-y-1.5">
                  <Label>Header 名</Label>
                  <Input
                    value={headerName}
                    onChange={(e) => setHeaderName(e.target.value)}
                    placeholder="X-API-Key"
                    className="font-mono"
                  />
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="flex items-center gap-2">
            <Switch checked={enabled} onCheckedChange={setEnabled} id="mcp-enabled" />
            <Label htmlFor="mcp-enabled">启用（停用不影响已引用工具的历史运行记录）</Label>
          </div>

          {error ? (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-700 dark:bg-red-500/10 dark:text-red-300">
              {error}
            </p>
          ) : null}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button type="button" size="sm" disabled={busy} onClick={submit}>
            {busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
            {isEdit ? "保存" : "新增"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
