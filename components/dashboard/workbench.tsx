"use client";

/**
 * 工作台（/dashboard）—— Bento 指挥台。
 *
 * 设计取向与站内其它页不同，但共用同一套学院蓝色板：
 *
 * 1. **一条深色主视觉带**压在整屏浅色玻璃之上，形成"抬头"的层次。
 *    其余页面都是白玻璃卡片直接铺在渐变背景上，这里刻意破一下，
 *    让工作台成为入口而不是又一个列表页。
 * 2. **只放别处没有的信息**。工作台的职责是「从哪开始」和「能不能跑」，
 *    不是把各模块的统计再抄一遍：知识库的数量、今日新增、近 14 天趋势、
 *    按更新时间排序的库列表，知识库页顶部与列表已经完整覆盖了，
 *    这里再摆一份只会让人怀疑两边数字是否一致。所以这一页只留主视觉带
 *    与「从这里开始」的快捷动作。
 * 3. **仪表化排版**：等宽数字（tabular-nums）对齐，扫读时不跳动。
 * 4. **色相只做点缀**：卡片本体保持中性，颜色只出现在图标块、状态点与
 *    状态提示条上，避免整页变成调色盘。
 *
 * 数据全部来自既有接口（当前用户）。
 * 任意一块拉取失败只降级那一块，不影响整页。
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, BookOpen, Wrench } from "lucide-react";

import { getCurrentUser } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { AuthUser } from "@/lib/auth";

// ── 小工具 ────────────────────────────────────────────────────────────────────

const WEEKDAYS = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];

function greetingOf(hour: number): string {
  if (hour < 5) return "夜深了";
  if (hour < 11) return "早上好";
  if (hour < 13) return "中午好";
  if (hour < 18) return "下午好";
  return "晚上好";
}

/** ISO 周数：工作台上的「第几周」比「几月几日」更适合作为时间坐标 */
function isoWeek(date: Date): number {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}


/** 四个动作。色相只用在图标块上，卡片本体保持中性 */
const ACTIONS = [
  {
    href: "/knowledge",
    title: "导入资料",
    desc: "上传文档或抓取网页入库",
    icon: BookOpen,
    chip: "bg-violet-100/80 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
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
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    setNow(new Date());
  }, []);

  useEffect(() => {
    let alive = true;
    void getCurrentUser()
      .then((u) => {
        if (alive) setUser(u);
      })
      .catch(() => {
        // 账号只用于 Hero 的称呼，取不到不影响页面
      });
    return () => {
      alive = false;
    };
  }, []);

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


    </div>
  );
}

// ── 主视觉带 ──────────────────────────────────────────────────────────────────

function Hero({ now, user }: { now: Date | null; user: AuthUser | null }) {
  return (
    <section className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-[#15253d] via-[#1c3555] to-[#2b568c] text-white shadow-warm-lg ring-1 ring-inset ring-white/10 dark:from-[#152238] dark:via-[#1d3050] dark:to-[#284a76] dark:ring-white/[0.13]">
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
      {/* 右上冷光晕 */}
      <div
        aria-hidden
        className="pointer-events-none absolute -right-24 -top-32 h-[420px] w-[420px] rounded-full bg-[radial-gradient(circle,rgba(168,206,255,0.32),transparent_62%)] blur-2xl"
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
          stroke="rgba(196,224,255,0.22)"
          strokeWidth="1"
          strokeDasharray="2 7"
        />
        <circle cx="210" cy="210" r="122" fill="none" stroke="rgba(196,224,255,0.16)" strokeWidth="1" />
        <circle cx="210" cy="210" r="76" fill="none" stroke="rgba(196,224,255,0.12)" strokeWidth="1" />
        <path
          d="M210 42 A168 168 0 0 1 378 210"
          fill="none"
          stroke="rgba(176,212,255,0.6)"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <path
          d="M332 210 A122 122 0 0 1 210 332"
          fill="none"
          stroke="rgba(196,224,255,0.34)"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <circle cx="378" cy="210" r="3.5" fill="#cfe4ff" />
        <circle cx="210" cy="332" r="2.5" fill="rgba(207,228,255,0.75)" />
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
            检索知识、使用智能体、管理能力 —— 都从这里开始。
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
