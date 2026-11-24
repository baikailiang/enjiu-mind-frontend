"use client";

import { ShieldCheck } from "lucide-react";

import type { SecurityPolicySettings } from "@/lib/api";
import { Switch } from "@/components/ui/switch";

const APPROVAL_OPTIONS = [
  { value: "shell", label: "Shell / 代码执行" },
  { value: "write", label: "写入文件" },
  { value: "network", label: "外部网络" },
  { value: "mcp", label: "MCP 工具调用" },
];

function preset(kind: "read_only" | "standard" | "code"): SecurityPolicySettings {
  if (kind === "read_only") {
    return {
      tools: { allow: [], deny: [] },
      mcp_servers: { allow: [], deny: [] },
      execution: { shell: false, editor: false, subagent: false },
      read_only: true,
      write_scopes: [],
      network: { mode: "deny", allow_hosts: [] },
      approval: { required_for: ["write", "shell"], timeout_s: 300 },
      limits: { timeout_s: 900, max_turns: 60, max_tokens_budget: 500000 },
      memory: { recall: true, capture: true },
    };
  }
  if (kind === "code") {
    return {
      tools: { allow: [], deny: [] },
      mcp_servers: { allow: [], deny: [] },
      execution: { shell: true, editor: true, subagent: true },
      read_only: false,
      write_scopes: ["workspace", "attachments"],
      network: { mode: "server-default", allow_hosts: [] },
      approval: { required_for: ["shell", "write"], timeout_s: 300 },
      limits: { timeout_s: 900, max_turns: 60, max_tokens_budget: 500000 },
      memory: { recall: true, capture: true },
    };
  }
  return {
    tools: { allow: [], deny: [] },
    mcp_servers: { allow: [], deny: [] },
    execution: { shell: false, editor: true, subagent: false },
    read_only: false,
    write_scopes: ["workspace", "attachments"],
    network: { mode: "deny", allow_hosts: [] },
    approval: { required_for: ["write", "network"], timeout_s: 300 },
    limits: { timeout_s: 900, max_turns: 60, max_tokens_budget: 500000 },
    memory: { recall: true, capture: true },
  };
}

function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 py-1.5">
      <div>
        <div className="text-[13px] text-slate-700 dark:text-stone-200">{label}</div>
        {hint ? (
          <div className="mt-0.5 text-[11.5px] text-slate-400 dark:text-stone-500">{hint}</div>
        ) : null}
      </div>
      {children}
    </div>
  );
}

export function PolicyForm({
  value,
  onChange,
  baseline,
  disabled = false,
  showPresets = true,
}: {
  value: SecurityPolicySettings;
  onChange: (next: SecurityPolicySettings) => void;
  baseline?: SecurityPolicySettings | null;
  disabled?: boolean;
  showPresets?: boolean;
}) {
  const update = (patch: Partial<SecurityPolicySettings>) =>
    onChange({ ...value, ...patch });

  const setExecution = (key: "shell" | "editor" | "subagent", next: boolean) =>
    update({ execution: { ...value.execution, [key]: next } });

  const setApproval = (key: string, next: boolean) => {
    const set = new Set(value.approval.required_for);
    if (next) set.add(key);
    else set.delete(key);
    update({ approval: { ...value.approval, required_for: [...set] } });
  };

  const baselineHint = baseline
    ? [
        baseline.execution.shell ? null : "Shell 已锁定关闭",
        baseline.execution.editor ? null : "编辑器已锁定关闭",
        baseline.read_only ? "只读已锁定" : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  return (
    <div className="flex flex-col gap-4">
      {showPresets ? (
        <div className="grid gap-2 sm:grid-cols-3">
          {[
            { key: "read_only", label: "只读问答", hint: "不写文件、不执行 Shell" },
            { key: "standard", label: "标准办公", hint: "工作区可写，禁用 Shell" },
            { key: "code", label: "代码执行", hint: "启用 Shell，高风险需审批" },
          ].map((item) => (
            <button
              key={item.key}
              type="button"
              disabled={disabled}
              onClick={() => onChange(preset(item.key as "read_only" | "standard" | "code"))}
              className="rounded-xl border border-brand-100/80 bg-white/60 px-3 py-2.5 text-left transition-colors hover:border-brand-300 hover:bg-white/85 disabled:opacity-60 dark:border-white/10 dark:bg-white/5 dark:hover:border-brand-400/40"
            >
              <div className="text-[13px] font-semibold text-slate-800 dark:text-stone-100">
                {item.label}
              </div>
              <div className="mt-0.5 text-[11.5px] text-slate-500 dark:text-stone-400">
                {item.hint}
              </div>
            </button>
          ))}
        </div>
      ) : null}

      {baselineHint ? (
        <p className="flex items-center gap-1.5 rounded-lg bg-slate-50 px-3 py-2 text-[12px] text-slate-500 dark:bg-white/5 dark:text-stone-400">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
          平台基线：{baselineHint}
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-100/80 px-3.5 py-2 dark:border-white/10">
          <div className="pb-1 text-[12px] font-medium text-slate-500 dark:text-stone-400">
            执行能力
          </div>
          <Row label="只读模式" hint="开启后禁止写入与 Shell">
            <Switch
              checked={value.read_only}
              disabled={disabled}
              onCheckedChange={(next) => update({ read_only: next })}
            />
          </Row>
          <Row label="Shell / 代码执行">
            <Switch
              checked={value.execution.shell}
              disabled={disabled}
              onCheckedChange={(next) => setExecution("shell", next)}
            />
          </Row>
          <Row label="编辑器工具">
            <Switch
              checked={value.execution.editor}
              disabled={disabled}
              onCheckedChange={(next) => setExecution("editor", next)}
            />
          </Row>
          <Row label="原生子智能体">
            <Switch
              checked={value.execution.subagent}
              disabled={disabled}
              onCheckedChange={(next) => setExecution("subagent", next)}
            />
          </Row>
        </div>

        <div className="rounded-xl border border-slate-100/80 px-3.5 py-2 dark:border-white/10">
          <div className="pb-1 text-[12px] font-medium text-slate-500 dark:text-stone-400">
            审批与限额
          </div>
          <div className="flex flex-wrap gap-2 py-1.5">
            {APPROVAL_OPTIONS.map((item) => (
              <label
                key={item.value}
                className="inline-flex items-center gap-1.5 text-[12.5px] text-slate-600 dark:text-stone-300"
              >
                <input
                  type="checkbox"
                  checked={value.approval.required_for.includes(item.value)}
                  disabled={disabled}
                  onChange={(event) => setApproval(item.value, event.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-brand-600"
                />
                {item.label}
              </label>
            ))}
          </div>
          <Row label="审批超时（秒）">
            <input
              type="number"
              min={30}
              value={value.approval.timeout_s}
              disabled={disabled}
              onChange={(event) =>
                update({
                  approval: {
                    ...value.approval,
                    timeout_s: Number(event.target.value) || 300,
                  },
                })
              }
              className="w-24 rounded-lg border border-brand-200/70 bg-white/70 px-2 py-1 text-[12.5px] text-slate-700 outline-none disabled:opacity-60 dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
            />
          </Row>
          <Row label="超时（秒）">
            <input
              type="number"
              min={1}
              value={value.limits.timeout_s ?? ""}
              disabled={disabled}
              onChange={(event) =>
                update({
                  limits: {
                    ...value.limits,
                    timeout_s: event.target.value ? Number(event.target.value) : null,
                  },
                })
              }
              className="w-24 rounded-lg border border-brand-200/70 bg-white/70 px-2 py-1 text-[12.5px] text-slate-700 outline-none disabled:opacity-60 dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
            />
          </Row>
          <Row label="最大轮次">
            <input
              type="number"
              min={1}
              value={value.limits.max_turns ?? ""}
              disabled={disabled}
              onChange={(event) =>
                update({
                  limits: {
                    ...value.limits,
                    max_turns: event.target.value ? Number(event.target.value) : null,
                  },
                })
              }
              className="w-24 rounded-lg border border-brand-200/70 bg-white/70 px-2 py-1 text-[12.5px] text-slate-700 outline-none disabled:opacity-60 dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
            />
          </Row>
          <Row label="Token 预算">
            <input
              type="number"
              min={1}
              value={value.limits.max_tokens_budget ?? ""}
              disabled={disabled}
              onChange={(event) =>
                update({
                  limits: {
                    ...value.limits,
                    max_tokens_budget: event.target.value
                      ? Number(event.target.value)
                      : null,
                  },
                })
              }
              className="w-28 rounded-lg border border-brand-200/70 bg-white/70 px-2 py-1 text-[12.5px] text-slate-700 outline-none disabled:opacity-60 dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
            />
          </Row>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <label className="flex flex-col gap-1 text-[12px] text-slate-500 dark:text-stone-400">
          写入范围（逗号分隔；留空表示不额外限制）
          <input
            value={value.write_scopes.join(", ")}
            disabled={disabled}
            onChange={(event) =>
              update({
                write_scopes: event.target.value
                  .split(",")
                  .map((item) => item.trim())
                  .filter(Boolean),
              })
            }
            placeholder="workspace, attachments"
            className="rounded-lg border border-brand-200/70 bg-white/70 px-2.5 py-1.5 text-[12.5px] text-slate-700 outline-none disabled:opacity-60 dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
          />
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-slate-500 dark:text-stone-400">
          工具允许清单（逗号分隔；留空表示不额外限制）
          <input
            value={value.tools.allow.join(", ")}
            disabled={disabled}
            onChange={(event) =>
              update({
                tools: {
                  ...value.tools,
                  allow: event.target.value
                    .split(",")
                    .map((item) => item.trim())
                    .filter(Boolean),
                },
              })
            }
            placeholder="kb_search, web_search"
            className="rounded-lg border border-brand-200/70 bg-white/70 px-2.5 py-1.5 text-[12.5px] text-slate-700 outline-none disabled:opacity-60 dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
          />
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-slate-500 dark:text-stone-400">
          工具禁止清单（逗号分隔）
          <input
            value={value.tools.deny.join(", ")}
            disabled={disabled}
            onChange={(event) =>
              update({
                tools: {
                  ...value.tools,
                  deny: event.target.value
                    .split(",")
                    .map((item) => item.trim())
                    .filter(Boolean),
                },
              })
            }
            placeholder="http_fetch, office_create"
            className="rounded-lg border border-brand-200/70 bg-white/70 px-2.5 py-1.5 text-[12.5px] text-slate-700 outline-none disabled:opacity-60 dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
          />
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-slate-500 dark:text-stone-400">
          MCP 服务器白名单（逗号分隔；留空表示不额外限制）
          <input
            value={value.mcp_servers.allow.join(", ")}
            disabled={disabled}
            onChange={(event) =>
              update({
                mcp_servers: {
                  ...value.mcp_servers,
                  allow: event.target.value
                    .split(",")
                    .map((item) => item.trim())
                    .filter(Boolean),
                },
              })
            }
            placeholder="生产环境 MCP, 数据源 MCP"
            className="rounded-lg border border-brand-200/70 bg-white/70 px-2.5 py-1.5 text-[12.5px] text-slate-700 outline-none disabled:opacity-60 dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
          />
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-slate-500 dark:text-stone-400">
          MCP 服务器黑名单（逗号分隔）
          <input
            value={value.mcp_servers.deny.join(", ")}
            disabled={disabled}
            onChange={(event) =>
              update({
                mcp_servers: {
                  ...value.mcp_servers,
                  deny: event.target.value
                    .split(",")
                    .map((item) => item.trim())
                    .filter(Boolean),
                },
              })
            }
            placeholder="测试环境 MCP"
            className="rounded-lg border border-brand-200/70 bg-white/70 px-2.5 py-1.5 text-[12.5px] text-slate-700 outline-none disabled:opacity-60 dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
          />
        </label>
        <div className="flex items-center gap-4 text-[12.5px] text-slate-600 dark:text-stone-300">
          <label className="inline-flex items-center gap-1.5">
            <Switch
              checked={value.memory.recall}
              disabled={disabled}
              onCheckedChange={(next) =>
                update({ memory: { ...value.memory, recall: next } })
              }
            />
            记忆召回
          </label>
          <label className="inline-flex items-center gap-1.5">
            <Switch
              checked={value.memory.capture}
              disabled={disabled}
              onCheckedChange={(next) =>
                update({ memory: { ...value.memory, capture: next } })
              }
            />
            记忆沉淀
          </label>
        </div>
      </div>

      <div className="rounded-xl border border-slate-100/80 px-3.5 py-2 dark:border-white/10">
        <Row
          label="网络访问"
          hint="只有 OpenSandbox 后端支持白名单；本地沙箱由宿主机网络决定"
        >
          <select
            value={value.network.mode}
            disabled={disabled}
            onChange={(event) =>
              update({
                network: {
                  ...value.network,
                  mode: event.target.value as "server-default" | "whitelist" | "deny",
                },
              })
            }
            className="rounded-lg border border-brand-200/70 bg-white/70 px-2.5 py-1.5 text-[12.5px] text-slate-700 outline-none disabled:opacity-60 dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
          >
            <option value="server-default">平台默认</option>
            <option value="whitelist">域名白名单</option>
            <option value="deny">禁止联网</option>
          </select>
        </Row>
        {value.network.mode === "whitelist" ? (
          <label className="mt-1 flex flex-col gap-1 pb-1 text-[12px] text-slate-500 dark:text-stone-400">
            允许域名（逗号分隔，支持 * 通配符）
            <input
              value={value.network.allow_hosts.join(", ")}
              disabled={disabled}
              onChange={(event) =>
                update({
                  network: {
                    ...value.network,
                    allow_hosts: event.target.value
                      .split(",")
                      .map((item) => item.trim())
                      .filter(Boolean),
                  },
                })
              }
              placeholder="pypi.org, *.example.com"
              className="rounded-lg border border-brand-200/70 bg-white/70 px-2.5 py-1.5 text-[12.5px] text-slate-700 outline-none disabled:opacity-60 dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
            />
          </label>
        ) : null}
      </div>
    </div>
  );
}