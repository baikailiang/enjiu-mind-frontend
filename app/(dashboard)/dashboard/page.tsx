import { Bot, BookOpen, Cpu, Wrench } from "lucide-react";
import Link from "next/link";

const cards = [
  {
    title: "智能体",
    desc: "创建和管理 AI 智能体，配置技能与知识库",
    href: "/agents",
    icon: <Bot className="h-6 w-6 text-brand-600 dark:text-brand-300" />,
    bg: "bg-brand-100/80 dark:bg-brand-500/15",
  },
  {
    title: "技能",
    desc: "管理智能体可调用的技能与工具集合",
    href: "/skills",
    icon: <Wrench className="h-6 w-6 text-amber-600 dark:text-amber-300" />,
    bg: "bg-amber-50 dark:bg-amber-500/15",
  },
  {
    title: "知识库",
    desc: "上传文档、构建企业专属知识检索库",
    href: "/knowledge",
    icon: <BookOpen className="h-6 w-6 text-rose-500 dark:text-rose-400" />,
    bg: "bg-rose-50 dark:bg-rose-500/15",
  },
  {
    title: "模型中心",
    // 三类模型（向量 / 深度思考 / 视觉理解）都在这里接入，不是只有深度思考那一类
    desc: "接入向量、深度思考与视觉理解模型，供平台各处调用",
    href: "/models",
    icon: <Cpu className="h-6 w-6 text-violet-500 dark:text-violet-400" />,
    bg: "bg-violet-50 dark:bg-violet-500/15",
  },
];

export default function DashboardPage() {
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      {/* 欢迎区。壳和其它页面的页头一致，整站的第一屏不该是唯一一个裸标题 */}
      <div className="glass-panel p-4 sm:p-5">
        <h1 className="text-2xl font-bold tracking-tight text-brand-800 dark:text-brand-200">工作台</h1>
        <p className="mt-1.5 text-sm text-slate-500 dark:text-stone-400">
          欢迎回来，从这里开始管理您的 AI 能力。
        </p>
      </div>

      {/* 快捷入口卡片 */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {cards.map((card) => (
          <Link
            key={card.href}
            href={card.href}
            className="glass-panel glass-panel-hover group flex items-start gap-4 p-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
          >
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${card.bg}`}
            >
              {card.icon}
            </div>
            <div>
              <p className="font-semibold text-slate-800 transition-colors group-hover:text-brand-700 dark:text-stone-200 dark:group-hover:text-brand-300">
                {card.title}
              </p>
              <p className="mt-0.5 text-sm text-slate-500 dark:text-stone-400">{card.desc}</p>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
