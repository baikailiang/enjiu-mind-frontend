"use client";

import {
  AlertCircle,
  Check,
  CircleDashed,
  ListTodo,
  Loader2,
  Square,
  Users,
} from "lucide-react";

import type {
  AgentTaskTeamMember,
  AgentTaskTeamState,
  AgentTaskTeamTask,
} from "@/lib/api";
import { cn } from "@/lib/utils";

const MEMBER_STATUS: Record<string, { label: string; tone: string }> = {
  active: {
    label: "执行中",
    tone: "bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300",
  },
  running: {
    label: "执行中",
    tone: "bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300",
  },
  inactive: {
    label: "待命",
    tone: "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-stone-400",
  },
  idle: {
    label: "待命",
    tone: "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-stone-400",
  },
  provisioning: {
    label: "准备中",
    tone: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300",
  },
  failed: {
    label: "失败",
    tone: "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300",
  },
};

const TASK_STATUS: Record<string, { label: string; tone: string }> = {
  pending: {
    label: "待执行",
    tone: "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-stone-400",
  },
  in_progress: {
    label: "进行中",
    tone: "bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300",
  },
  completed: {
    label: "完成",
    tone: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300",
  },
  deleted: {
    label: "已删除",
    tone: "bg-slate-100 text-slate-400 line-through dark:bg-white/5 dark:text-stone-500",
  },
};

function MemberStatusIcon({ status, label, tone }: { status: string; label: string; tone: string }) {
  return (
    <span
      title={label}
      aria-label={label}
      className={cn(
        "flex h-5 w-5 shrink-0 items-center justify-center rounded-full",
        tone,
      )}
    >
      {status === "active" || status === "running" || status === "provisioning" ? (
        <Loader2 className="h-3 w-3 animate-spin motion-reduce:animate-none" aria-hidden />
      ) : status === "failed" ? (
        <AlertCircle className="h-3 w-3" aria-hidden />
      ) : (
        <CircleDashed className="h-3 w-3" aria-hidden />
      )}
    </span>
  );
}

function TaskStatusIcon({ status, label, tone }: { status: string; label: string; tone: string }) {
  return (
    <span
      title={label}
      aria-label={label}
      className={cn(
        "flex h-5 w-5 shrink-0 items-center justify-center rounded-full",
        tone,
      )}
    >
      {status === "completed" ? (
        <Check className="h-3 w-3" aria-hidden />
      ) : status === "in_progress" ? (
        <Loader2 className="h-3 w-3 animate-spin motion-reduce:animate-none" aria-hidden />
      ) : status === "deleted" ? (
        <Square className="h-2.5 w-2.5" aria-hidden />
      ) : (
        <CircleDashed className="h-3 w-3" aria-hidden />
      )}
    </span>
  );
}

function MemberRow({ member, index }: { member: AgentTaskTeamMember; index: number }) {
  const meta = MEMBER_STATUS[member.status ?? "idle"] ?? MEMBER_STATUS.idle;
  return (
    <li className="flex items-center gap-2 rounded-xl border border-brand-100/60 bg-white/55 px-3 py-2 dark:border-white/10 dark:bg-white/[0.03]">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-[10px] font-semibold text-brand-700 dark:bg-brand-500/10 dark:text-brand-300">
        {String(index + 1).padStart(2, "0")}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-caption font-medium text-slate-700 dark:text-stone-200">
          {member.name}
        </span>
        {member.description ? (
          <span className="block truncate text-micro text-slate-400 dark:text-stone-500">
            {member.description}
          </span>
        ) : null}
        {member.write_scopes && member.write_scopes.length > 0 ? (
          <span className="block truncate text-micro text-slate-400 dark:text-stone-500">
            写入范围：{member.write_scopes.join("、")}
          </span>
        ) : null}
        {(member.tool_calls ?? 0) > 0 || (member.total_tokens ?? 0) > 0 ? (
          <span className="block truncate text-micro text-slate-400 dark:text-stone-500">
            {member.tool_calls ?? 0} 次工具 · {member.total_tokens ?? 0} tokens
          </span>
        ) : null}
        {member.last_error ? (
          <span className="block truncate text-micro text-rose-500 dark:text-rose-300">
            最近错误：{member.last_error}
          </span>
        ) : null}
      </span>
      <MemberStatusIcon
        status={member.status ?? "idle"}
        label={meta.label}
        tone={meta.tone}
      />
    </li>
  );
}

function TaskRow({
  task,
  tasks,
}: {
  task: AgentTaskTeamTask;
  tasks: AgentTaskTeamTask[];
}) {
  const meta = TASK_STATUS[task.status] ?? TASK_STATUS.pending;
  const blocked = task.blockedBy.filter(
    (id) => tasks.find((item) => item.id === id)?.status !== "completed",
  );
  return (
    <li className="rounded-xl border border-brand-100/60 bg-white/55 px-3 py-2.5 dark:border-white/10 dark:bg-white/[0.03]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-micro tabular-nums text-slate-400 dark:text-stone-500">
          {task.id}
        </span>
        <span className="min-w-0 flex-1 truncate text-caption font-medium text-slate-700 dark:text-stone-200">
          {task.subject}
        </span>
        <TaskStatusIcon
          status={task.status}
          label={meta.label}
          tone={meta.tone}
        />
      </div>
      {task.description ? (
        <p className="mt-1 line-clamp-2 text-micro leading-5 text-slate-500 dark:text-stone-400">
          {task.description}
        </p>
      ) : null}
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-micro text-slate-400 dark:text-stone-500">
        {task.owner ? <span>负责人：{task.owner}</span> : <span>未分配</span>}
        {blocked.length > 0 ? <span>等待 {blocked.join("、")}</span> : null}
        <span className="tabular-nums">r{task.revision}</span>
      </div>
    </li>
  );
}

export function TeamPanel({
  state,
  fallbackMembers,
  auto,
  reason,
}: {
  state?: AgentTaskTeamState;
  fallbackMembers?: AgentTaskTeamMember[];
  auto?: boolean;
  reason?: string;
}) {
  const enabled = Boolean(state?.enabled) || Boolean(fallbackMembers?.length);
  if (!enabled) return null;
  const members =
    state?.members && state.members.length > 0 ? state.members : fallbackMembers ?? [];
  const tasks = state?.tasks ?? [];

  return (
    <section className="rounded-2xl border border-brand-100/70 bg-brand-50/20 px-3.5 py-3 dark:border-white/10 dark:bg-white/[0.025]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300">
            <Users className="h-3.5 w-3.5" aria-hidden />
          </span>
          <div>
            <p className="text-caption font-semibold text-slate-700 dark:text-stone-200">
              团队协作
            </p>
            <p className="text-micro text-slate-400 dark:text-stone-500">
              {auto ? "自动组队 · " : ""}
              {members.length} 名成员 · {tasks.length} 个任务
            </p>
            {auto && reason ? (
              <p className="max-w-[420px] truncate text-micro text-slate-400 dark:text-stone-500">
                {reason}
              </p>
            ) : null}
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-micro text-slate-400 dark:text-stone-500">
          <ListTodo className="h-3 w-3" aria-hidden />
          共享任务板
        </span>
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.3fr)]">
        <div>
          <p className="mb-1.5 text-micro font-medium text-slate-400 dark:text-stone-500">
            成员
          </p>
          {members.length > 0 ? (
            <ul className="space-y-1.5">
              <li className="flex items-center gap-2 rounded-xl border border-brand-100/60 bg-brand-50/40 px-3 py-2 dark:border-white/10 dark:bg-brand-500/[0.06]">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-100 text-[10px] font-semibold text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
                  L
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-caption font-medium text-slate-700 dark:text-stone-200">
                    团队负责人
                  </span>
                  <span className="block truncate text-micro text-slate-400 dark:text-stone-500">
                    拆解任务、分配成员、汇总交付
                  </span>
                </span>
                <span className="shrink-0 rounded-full bg-brand-50 px-2 py-0.5 text-micro font-medium text-brand-700 dark:bg-brand-500/10 dark:text-brand-300">
                  Lead
                </span>
              </li>
              {members.map((member, index) => (
                <MemberRow key={`${member.id}-${member.session_id ?? ""}`} member={member} index={index} />
              ))}
            </ul>
          ) : (
            <p className="rounded-xl border border-dashed border-brand-100/70 px-3 py-4 text-center text-micro text-slate-400 dark:border-white/10 dark:text-stone-500">
              等待 Lead 创建成员
            </p>
          )}
        </div>

        <div>
          <p className="mb-1.5 text-micro font-medium text-slate-400 dark:text-stone-500">
            任务板
          </p>
          {tasks.length > 0 ? (
            <ul className="space-y-1.5">
              {tasks.map((task) => (
                <TaskRow key={task.id} task={task} tasks={tasks} />
              ))}
            </ul>
          ) : (
            <div className="rounded-xl border border-dashed border-brand-100/70 px-3 py-4 text-center dark:border-white/10">
              <CircleDashed className="mx-auto h-4 w-4 text-slate-300 dark:text-stone-600" aria-hidden />
              <p className="mt-1 text-micro text-slate-400 dark:text-stone-500">
                等待 Lead 在共享任务板上拆解任务
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
