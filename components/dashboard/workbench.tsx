"use client";

/**
 * 工作台（/dashboard）—— Bento 指挥台。
 *
 * 设计取向与站内其它页不同，但共用同一套暖陶土色板：
 *
 * 1. **一条深色主视觉带**压在整屏浅色玻璃之上，形成"抬头"的层次。
 *    其余页面都是白玻璃卡片直接铺在渐变背景上，这里刻意破一下，
 *    让工作台成为入口而不是又一个列表页。
 * 2. **只放别处没有的信息**。工作台的职责是「从哪开始」和「能不能跑」，
 *    不是把各模块的统计再抄一遍：知识库的数量、今日新增、近 14 天趋势、
 *    按更新时间排序的库列表，知识库页顶部与列表已经完整覆盖了，
 *    这里再摆一份只会让人怀疑两边数字是否一致。所以这一页只留三块——
 *    从这里开始（四个动作）、平台就绪（跨模块的配置状态，站内没有第二处）、
 *    最近编辑的工作流（接着上次干）。
 * 3. **仪表化排版**：等宽数字（tabular-nums）对齐，扫读时不跳动。
 * 4. **色相只做点缀**：卡片本体保持中性，颜色只出现在图标块、状态点与
 *    状态提示条上，避免整页变成调色盘。
 *
 * 数据全部来自既有接口（模型 / 技能包 / 工作流 / 当前用户），
 * 任意一块拉取失败只降级那一块，不影响整页。
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Info,
  MessagesSquare,
  Minus,
  Workflow as WorkflowIcon,
  Wrench,
} from "lucide-react";

import { getCurrentUser, listModels, listSkillPacks, listWorkflows } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { AuthUser } from "@/lib/auth";
import type { AiModel } from "@/types/model";
import type { SkillPack } from "@/types/skill-pack";
import type { WorkflowListResponse } from "@/types/workflow";

// ── 小工具 ────────────────────────────────────────────────────────────────────

const WEEKDAYS = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];

function greetingOf(hour: number): string {
  if (hour < 5) return "夜深了";
  if (hour < 11) return "早上好";
  if (hour < 13) return "中午好";
  if (hour < 18) return "下午好";
  return "晚上好";
}

/** 相对时间；超过一周退回具体日期 */
function relative(iso?: string | null): string {
  if (!iso) return "暂无记录";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "暂无记录";
  const minutes = Math.floor((Date.now() - then) / 60000);
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "昨天";
  if (days < 7) return `${days} 天前`;
  const d = new Date(then);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
}

/** ISO 周数：工作台上的「第几周」比「几月几日」更适合作为时间坐标 */
function isoWeek(date: Date): number {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

/** 卡片底：比站内 .glass-panel 更薄一层，圆角更大，靠留白而不是阴影拉开层次 */
const CARD =
  "relative overflow-hidden rounded-[22px] border border-white/70 bg-white/70 shadow-warm backdrop-blur-xl dark:border-white/10 dark:bg-white/[0.045] dark:shadow-none";

/** 四个动作。色相只用在图标块上，卡片本体保持中性 */
const ACTIONS = [
  {
    href: "/rag-chat",
    title: "智能问答",
    desc: "检索知识库，答案带原文溯源",
    icon: MessagesSquare,
    chip: "bg-brand-100/90 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300",
  },
  {
    href: "/knowledge",
    title: "导入资料",
    desc: "上传文档或抓取网页入库",
    icon: BookOpen,
    chip: "bg-violet-100/80 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
  },
  {
    href: "/workflows",
    title: "搭建工作流",
    desc: "把多步流程编排成自动化",
    icon: WorkflowIcon,
    chip: "bg-teal-100/80 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300",
  },
  {
    href: "/skills",
    title: "技能与工具",
    desc: "管理技能包与外部工具",
    icon: Wrench,
    chip: "bg-sky-100/80 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
  },
];

// ── 主组件 ────────────────────────────────────────────────────────────────────

export function Workbench() {
  const [user, setUser] = useState<AuthUser | null>(null);
  /** null = 拉取失败（多为无 model.read 权限），不是「零个」 */
  const [models, setModels] = useState<AiModel[] | null>(null);
  const [packs, setPacks] = useState<SkillPack[] | null>(null);
  const [workflows, setWorkflows] = useState<WorkflowListResponse | null>(null);
  /** 列表接口失败 ≠ 列表为空。两者都渲染成「还没有…」会把人引向错误结论 */
  const [wfFailed, setWfFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    setNow(new Date());
  }, []);

  useEffect(() => {
    let alive = true;
    // allSettled：四块数据互不依赖，任何一块失败都不该拖垮整页。
    // 401 时 request() 会跳登录并挂起 Promise，页面本来就要离开，不必特殊处理。
    void Promise.allSettled([
      getCurrentUser(),
      listModels(),
      listSkillPacks(),
      listWorkflows({ page: 1, page_size: 4 }),
    ]).then(([u, m, p, w]) => {
      if (!alive) return;
      setUser(u.status === "fulfilled" ? u.value : null);
      setModels(m.status === "fulfilled" ? m.value.items : null);
      setPacks(p.status === "fulfilled" ? p.value.items : null);
      setWorkflows(w.status === "fulfilled" ? w.value : null);
      setWfFailed(w.status === "rejected");
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const enabled = (type: string) =>
    models?.filter((m) => m.model_type === type && m.enabled).length ?? 0;
  const llmCount = enabled("llm");
  const embCount = enabled("embedding");
  const vlmCount = enabled("vlm");
  const enabledPacks = packs ? packs.filter((p) => p.status === "enabled").length : null;

  /** 问答依赖对话模型，知识检索依赖向量模型；两者缺一都算「没跑通」 */
  const blocking = (llmCount > 0 ? 0 : 1) + (embCount > 0 ? 0 : 1);

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-4 sm:gap-5">
      <Hero now={now} user={user} />

      {/* 从这里开始：四个动作。入口只放这一处 —— hero 里再放一遍按钮，
          同一页就会出现两套指向同一批页面的入口 */}
      <section className="animate-fade-in">
        <h2 className="mb-2.5 px-1 text-[11px] tracking-[0.2em] text-slate-400 dark:text-stone-500">
          从这里开始
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {ACTIONS.map((action) => {
            const Icon = action.icon;
            return (
              <Link
                key={action.href}
                href={action.href}
                className="group relative flex items-start gap-3 overflow-hidden rounded-2xl border border-white/70 bg-white/70 p-4 shadow-warm backdrop-blur-xl transition-all duration-200 hover:-translate-y-0.5 hover:border-brand-200 hover:bg-white/90 hover:shadow-warm-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 dark:border-white/10 dark:bg-white/[0.045] dark:shadow-none dark:hover:border-brand-500/30 dark:hover:bg-white/[0.075]"
              >
                <span
                  className={cn(
                    "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-transform duration-200 group-hover:scale-105",
                    action.chip,
                  )}
                >
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1 text-[13.5px] font-medium text-slate-700 transition-colors group-hover:text-brand-700 dark:text-stone-200 dark:group-hover:text-brand-300">
                    {action.title}
                    <ArrowUpRight className="h-3 w-3 -translate-x-1 text-brand-500 opacity-0 transition-all duration-200 group-hover:translate-x-0 group-hover:opacity-100" />
                  </span>
                  <span className="mt-1 block text-[11.5px] leading-relaxed text-slate-400 dark:text-stone-500">
                    {action.desc}
                  </span>
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* 平台就绪：跨模块的配置状态，站内别处看不到 */}
        <section className={cn(CARD, "animate-fade-in p-5 lg:col-span-7 lg:p-6")}>
          <header>
            <h2 className="text-[15px] font-semibold tracking-tight text-slate-800 dark:text-stone-100">
              平台就绪
            </h2>
            <p className="mt-1 text-[11.5px] text-slate-400 dark:text-stone-500">
              问答、知识检索与工具调用各自依赖的配置项
            </p>
          </header>

          <div
            className={cn(
              "mt-4 flex items-start gap-2 rounded-xl border px-3 py-2.5 text-[12px] leading-relaxed",
              models === null
                ? "border-slate-200/80 bg-white/50 text-slate-500 dark:border-white/10 dark:bg-white/[0.03] dark:text-stone-400"
                : blocking === 0
                  ? "border-emerald-200/70 bg-emerald-50/60 text-emerald-800 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-200"
                  : "border-amber-300/70 bg-amber-50/60 text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-200",
            )}
          >
            {models === null ? (
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            ) : blocking === 0 ? (
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            ) : (
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            )}
            <span>
              {!loaded
                ? "正在读取平台配置…"
                : models === null
                  ? "模型与技能由组织管理员维护，当前账号没有模型中心的查看权限。"
                  : blocking === 0
                    ? "平台已就绪，智能问答与知识检索都可以正常使用。"
                    : `还差 ${blocking} 项配置，智能问答或知识检索可能不可用。`}
            </span>
          </div>

          <div className="mt-3 -mx-1">
            <ReadyRow
              href="/models?type=llm"
              label="深度思考"
              desc="智能问答与工作流的语言能力来源"
              ready={models !== null && llmCount > 0}
              unknown={models === null}
              countText={!loaded ? "—" : models === null ? "无权限" : `${llmCount} 个`}
              loading={!loaded}
            />
            <ReadyRow
              href="/models?type=embedding"
              label="向量模型"
              desc="文档向量化与知识检索依赖它"
              ready={models !== null && embCount > 0}
              unknown={models === null}
              countText={!loaded ? "—" : models === null ? "无权限" : `${embCount} 个`}
              loading={!loaded}
            />
            <ReadyRow
              href="/models?type=vlm"
              label="视觉理解"
              desc="图片与视频内容理解，未启用时不影响文字问答"
              ready={models !== null && vlmCount > 0}
              unknown={models === null}
              countText={!loaded ? "—" : models === null ? "无权限" : `${vlmCount} 个`}
              loading={!loaded}
              optional
            />
            <ReadyRow
              href="/skills"
              label="技能包"
              desc="智能体与工作流可调用的工具集合"
              ready={(enabledPacks ?? 0) > 0}
              unknown={packs === null}
              countText={!loaded ? "—" : packs === null ? "未知" : `${enabledPacks} 个`}
              loading={!loaded}
              optional
            />
          </div>
        </section>

        {/* 最近编辑：接着上次的活儿干，不是工作流列表的翻版 */}
        <section className={cn(CARD, "animate-fade-in p-5 lg:col-span-5 lg:p-6")}>
          <header className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold tracking-tight text-slate-800 dark:text-stone-100">
                最近编辑的工作流
              </h2>
              <p className="mt-1 text-[11.5px] text-slate-400 dark:text-stone-500">
                按修改时间排序，接着上次的进度
              </p>
            </div>
            <Link
              href="/workflows"
              className="group flex shrink-0 items-center gap-1 rounded-full border border-brand-200/70 bg-white/60 px-3 py-1 text-[11px] text-slate-500 transition-colors hover:border-brand-300 hover:text-brand-700 dark:border-white/10 dark:bg-white/5 dark:text-stone-400 dark:hover:border-brand-500/40 dark:hover:text-brand-300"
            >
              全部
              <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
            </Link>
          </header>

          {!loaded ? (
            <ListSkeleton rows={4} />
          ) : !workflows || workflows.items.length === 0 ? (
            <EmptyRow
              text={
                wfFailed
                  ? "工作流列表暂时不可用，请稍后刷新。"
                  : "还没有工作流，把多步流程串起来。"
              }
              actionLabel={wfFailed ? "重新进入" : "新建工作流"}
              href="/workflows"
            />
          ) : (
            <ul className="mt-3 divide-y divide-brand-100/70 dark:divide-white/[0.07]">
              {workflows.items.slice(0, 4).map((wf) => (
                <li key={wf.id}>
                  <Link
                    href={`/workflows/${wf.id}`}
                    className="group flex items-center gap-3 py-3 first:pt-0"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/80 text-base ring-1 ring-inset ring-brand-100 dark:bg-white/[0.06] dark:ring-white/10">
                      {wf.icon || "🧩"}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-[13.5px] font-medium text-slate-700 transition-colors group-hover:text-brand-700 dark:text-stone-200 dark:group-hover:text-brand-300">
                          {wf.name}
                        </span>
                        {wf.is_published && (
                          <span className="shrink-0 rounded-full bg-emerald-50 px-1.5 py-px text-[9px] font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                            已发布
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 block truncate text-[11px] text-slate-400 dark:text-stone-500">
                        {wf.description || `第 ${wf.version} 版 · 草稿`}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] tabular-nums text-slate-400 dark:text-stone-500">
                      {relative(wf.updated_at)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

// ── 主视觉带 ──────────────────────────────────────────────────────────────────

function Hero({ now, user }: { now: Date | null; user: AuthUser | null }) {
  return (
    <section className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-[#3b2418] via-[#4d2d1e] to-[#7c4526] text-white shadow-warm-lg ring-1 ring-inset ring-white/10 dark:from-[#342219] dark:via-[#472c1e] dark:to-[#5d3723] dark:ring-white/[0.13]">
      {/* 网格纹理：用两组 1px 线性渐变拼出来，比贴图轻，且随容器自适应。
          radial mask 让纹理从左上向右下淡出，避免整块死板 */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.55] dark:opacity-40"
        style={{
          backgroundImage:
            "linear-gradient(to right, rgba(255,255,255,0.055) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.055) 1px, transparent 1px)",
          backgroundSize: "46px 46px",
          WebkitMaskImage:
            "radial-gradient(ellipse at 18% 10%, rgba(0,0,0,0.95), transparent 72%)",
          maskImage:
            "radial-gradient(ellipse at 18% 10%, rgba(0,0,0,0.95), transparent 72%)",
        }}
      />
      {/* 右上暖光晕 */}
      <div
        aria-hidden
        className="pointer-events-none absolute -right-24 -top-32 h-[420px] w-[420px] rounded-full bg-[radial-gradient(circle,rgba(255,190,150,0.35),transparent_62%)] blur-2xl"
      />
      {/* 同心弧线：借「图谱」的意象，纯装饰，不承载信息 */}
      <svg
        aria-hidden
        viewBox="0 0 420 420"
        className="pointer-events-none absolute -right-16 -top-24 hidden h-[460px] w-[460px] opacity-70 sm:block lg:-right-10"
      >
        <circle
          cx="210"
          cy="210"
          r="168"
          fill="none"
          stroke="rgba(255,214,190,0.22)"
          strokeWidth="1"
          strokeDasharray="2 7"
        />
        <circle cx="210" cy="210" r="122" fill="none" stroke="rgba(255,214,190,0.16)" strokeWidth="1" />
        <circle cx="210" cy="210" r="76" fill="none" stroke="rgba(255,214,190,0.12)" strokeWidth="1" />
        <path
          d="M210 42 A168 168 0 0 1 378 210"
          fill="none"
          stroke="rgba(255,196,158,0.6)"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <path
          d="M332 210 A122 122 0 0 1 210 332"
          fill="none"
          stroke="rgba(255,214,190,0.34)"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <circle cx="378" cy="210" r="3.5" fill="#ffd2b8" />
        <circle cx="210" cy="332" r="2.5" fill="rgba(255,210,184,0.75)" />
      </svg>

      <div className="relative z-10 flex flex-col gap-8 p-6 sm:p-8 lg:flex-row lg:items-center lg:justify-between lg:p-9">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand-200 opacity-70" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-brand-200" />
            </span>
            <span className="text-[11px] tracking-[0.34em] text-white/50">工作台</span>
          </div>

          <h1 className="mt-4 text-[26px] font-semibold leading-[1.15] tracking-tight sm:text-[34px]">
            {user ? `${greetingOf(now?.getHours() ?? 9)}，${user.username}` : "欢迎回来"}
          </h1>
          <p className="mt-2.5 max-w-xl text-[13px] leading-relaxed text-white/60 sm:text-sm">
            检索知识、编排流程、管理能力 —— 都从这里开始。
          </p>
        </div>

        {/* 日期：数字为主、文字为辅，与左侧标题形成"标题 / 日期"的对位 */}
        <div className="shrink-0 self-start border-white/15 text-right lg:self-auto lg:border-l lg:pl-8">
          <p className="font-mono text-[52px] font-semibold leading-none tracking-tighter tabular-nums sm:text-[64px]">
            {now ? String(now.getDate()).padStart(2, "0") : "--"}
          </p>
          <p className="mt-2.5 font-mono text-[10px] tracking-[0.26em] text-white/40">
            {now ? `${now.getFullYear()} / ${String(now.getMonth() + 1).padStart(2, "0")}` : "---- / --"}
          </p>
          <p className="mt-1.5 text-[11px] text-white/55">
            {now ? `${WEEKDAYS[now.getDay()]} · 第 ${isoWeek(now)} 周` : "—"}
          </p>
        </div>
      </div>
    </section>
  );
}

// ── 就绪项 ────────────────────────────────────────────────────────────────────

function ReadyRow({
  href,
  label,
  desc,
  ready,
  unknown,
  countText,
  loading,
  optional = false,
}: {
  href: string;
  label: string;
  desc: string;
  ready: boolean;
  unknown: boolean;
  countText: string;
  loading: boolean;
  /** 可选能力：未配置只提示，不计入「还差几项」 */
  optional?: boolean;
}) {
  const tone = loading
    ? "bg-slate-100 text-slate-400 dark:bg-white/[0.06] dark:text-stone-500"
    : unknown
      ? "bg-slate-100 text-slate-500 dark:bg-white/[0.06] dark:text-stone-400"
      : ready
        ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400"
        : optional
          ? "bg-slate-100 text-slate-500 dark:bg-white/[0.06] dark:text-stone-400"
          : "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400";

  return (
    <Link
      href={href}
      className="group flex items-center gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-white/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 dark:hover:bg-white/[0.05]"
    >
      <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full", tone)}>
        {/* 读取中不表态：这时既不能说「就绪」也不能说「缺配置」 */}
        {loading ? (
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" aria-hidden />
        ) : unknown ? (
          <Info className="h-4 w-4" aria-hidden />
        ) : ready ? (
          <CheckCircle2 className="h-4 w-4" aria-hidden />
        ) : optional ? (
          /* 可选能力没配：一个减号比感叹号诚实 —— 它不是待修的问题 */
          <Minus className="h-4 w-4" aria-hidden />
        ) : (
          <AlertTriangle className="h-4 w-4" aria-hidden />
        )}
      </span>

      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="text-[13px] font-medium text-slate-700 dark:text-stone-200">{label}</span>
          {optional && (
            <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-px text-[9px] text-slate-500 dark:bg-white/[0.07] dark:text-stone-400">
              可选
            </span>
          )}
        </span>
        <span className="mt-0.5 block truncate text-[11px] text-slate-400 dark:text-stone-500">
          {desc}
        </span>
      </span>

      <span
        className={cn(
          "shrink-0 font-mono text-[12px] tabular-nums",
          loading
            ? "animate-pulse text-slate-300 dark:text-stone-600"
            : "text-slate-500 dark:text-stone-400",
        )}
      >
        {countText}
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-slate-300 transition-all group-hover:translate-x-0.5 group-hover:text-brand-500 dark:text-stone-600" />
    </Link>
  );
}

// ── 空态 / 骨架 ───────────────────────────────────────────────────────────────

function EmptyRow({
  text,
  actionLabel,
  href,
}: {
  text: string;
  actionLabel: string;
  href: string;
}) {
  return (
    <div className="mt-5 flex flex-col items-start gap-3 rounded-xl border border-dashed border-brand-200/70 bg-white/40 px-4 py-6 dark:border-brand-500/25 dark:bg-white/[0.03]">
      <p className="text-[12px] text-slate-500 dark:text-stone-400">{text}</p>
      <Link
        href={href}
        className="inline-flex items-center gap-1 text-[12px] font-medium text-brand-700 transition-colors hover:text-brand-800 dark:text-brand-300 dark:hover:text-brand-200"
      >
        {actionLabel}
        <ArrowRight className="h-3 w-3" />
      </Link>
    </div>
  );
}

function ListSkeleton({ rows }: { rows: number }) {
  return (
    <div className="mt-4 space-y-3" aria-hidden>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3">
          <div className="h-9 w-9 shrink-0 animate-pulse rounded-xl bg-brand-100/70 dark:bg-white/[0.07]" />
          <div className="flex-1 space-y-1.5">
            <div className="h-2.5 w-2/5 animate-pulse rounded-full bg-brand-100/70 dark:bg-white/[0.07]" />
            <div className="h-2 w-3/5 animate-pulse rounded-full bg-brand-100/50 dark:bg-white/[0.05]" />
          </div>
        </div>
      ))}
    </div>
  );
}
