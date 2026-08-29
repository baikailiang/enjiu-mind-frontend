import { Bot, BookOpen, Cpu, Wrench } from "lucide-react";
import Link from "next/link";

const cards = [
  {
    title: "智能体",
    desc: "创建和管理 AI 智能体，配置技能与知识库",
    href: "/agents",
    icon: <Bot className="h-6 w-6 text-blue-600" />,
    bg: "bg-blue-50",
  },
  {
    title: "技能",
    desc: "管理智能体可调用的技能与工具集合",
    href: "/skills",
    icon: <Wrench className="h-6 w-6 text-indigo-600" />,
    bg: "bg-indigo-50",
  },
  {
    title: "知识库",
    desc: "上传文档、构建企业专属知识检索库",
    href: "/knowledge",
    icon: <BookOpen className="h-6 w-6 text-sky-600" />,
    bg: "bg-sky-50",
  },
  {
    title: "模型",
    desc: "接入并管理大语言模型配置与调用参数",
    href: "/models",
    icon: <Cpu className="h-6 w-6 text-violet-600" />,
    bg: "bg-violet-50",
  },
];

export default function DashboardPage() {
  return (
    <div className="mx-auto max-w-4xl">
      {/* 欢迎区 */}
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-slate-800">工作台</h1>
        <p className="mt-1 text-sm text-slate-500">
          欢迎回来，从这里开始管理您的 AI 能力。
        </p>
      </div>

      {/* 快捷入口卡片 */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {cards.map((card) => (
          <Link
            key={card.href}
            href={card.href}
            className="group flex items-start gap-4 rounded-xl border border-slate-100 bg-white p-5 shadow-sm transition-all hover:border-blue-200 hover:shadow-md"
          >
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg ${card.bg}`}
            >
              {card.icon}
            </div>
            <div>
              <p className="font-semibold text-slate-800 group-hover:text-blue-700">
                {card.title}
              </p>
              <p className="mt-0.5 text-sm text-slate-500">{card.desc}</p>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
