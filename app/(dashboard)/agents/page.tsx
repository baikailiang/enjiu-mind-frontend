"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  Bot,
  Brain,
  Briefcase,
  Building2,
  CheckCircle2,
  ChevronRight,
  Circle,
  Clock3,
  Compass,
  Database,
  FileText,
  GraduationCap,
  Handshake,
  Layers,
  Loader2,
  Lock,
  Megaphone,
  Play,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Users,
  Wrench,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import {
  createAgentDefinition,
  disableAgentDefinition,
  listAgentDefinitions,
  publishAgentDefinition,
  updateAgentDefinition,
  type AgentDefinitionInput,
  type AgentDefinitionRecord,
} from "@/lib/api";
import { loadOrgContext } from "@/lib/org-context";

type AgentStatus = "published" | "review" | "draft";
type AgentCategory = "student" | "career" | "academic" | "industry";

type AgentRun = {
  id: string;
  title: string;
  status: "completed" | "failed";
  duration: string;
  at: string;
  score: number;
};

type AgentEval = {
  name: string;
  score: number;
  note: string;
};

type Agent = {
  id: string;
  name: string;
  role: string;
  category: AgentCategory;
  status: AgentStatus;
  score: number;
  model: string;
  description: string;
  tags: string[];
  tools: string[];
  knowledge: string[];
  memory: string;
  responsibilities: string[];
  scenes: string[];
  capabilities: { title: string; desc: string }[];
  prompt: string;
  guardrails: string[];
  permissions: {
    scope: string;
    approvals: string[];
    boundaries: string[];
  };
  runs: AgentRun[];
  evals: AgentEval[];
  icon: React.ReactNode;
  accent: string;
  executable?: boolean;
};

const CATEGORY_META: Record<
  AgentCategory,
  { label: string; chip: string; accent: string }
> = {
  student: {
    label: "学生服务",
    chip: "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300",
    accent: "from-blue-500 to-indigo-600",
  },
  career: {
    label: "就业招聘",
    chip: "bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300",
    accent: "from-violet-500 to-purple-600",
  },
  academic: {
    label: "专业建设",
    chip: "bg-teal-50 text-teal-700 dark:bg-teal-500/10 dark:text-teal-300",
    accent: "from-teal-500 to-emerald-600",
  },
  industry: {
    label: "产业研究",
    chip: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300",
    accent: "from-amber-500 to-orange-600",
  },
};

const STATUS_META: Record<
  AgentStatus,
  { label: string; className: string; dot: string }
> = {
  published: {
    label: "已发布",
    className:
      "border-emerald-200/70 bg-emerald-50/80 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  review: {
    label: "审核中",
    className:
      "border-amber-200/70 bg-amber-50/80 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  draft: {
    label: "草稿",
    className:
      "border-slate-200/80 bg-slate-50/80 text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-stone-400",
    dot: "bg-slate-400",
  },
};

const AGENTS: Agent[] = [
  {
    id: "student-growth",
    name: "学生成长 Agent",
    role: "学业与成长陪伴",
    category: "student",
    status: "published",
    score: 92,
    model: "DeepSeek · deepseek-flash",
    description:
      "结合学业成绩、课程表现和成长记录，为学生生成阶段性的学习建议与成长路径。",
    tags: ["学业分析", "成长建议", "风险预警"],
    tools: ["学生档案查询", "成绩分析", "知识库检索", "成长报告生成"],
    knowledge: ["学生手册", "培养方案", "优秀学生案例"],
    memory: "学生长期画像 + 最近 30 天成长记录",
    responsibilities: [
      "识别学生当前阶段的主要问题",
      "结合培养方案给出可执行的学习建议",
      "对学业风险做温和、可解释的提示",
      "生成阶段成长报告并标注依据",
    ],
    scenes: [
      "辅导员日常谈心前快速了解学生情况",
      "期末阶段生成个性化复习建议",
      "为学生解释课程选择与能力成长的关系",
    ],
    capabilities: [
      { title: "学业诊断", desc: "从成绩、课程和出勤中找薄弱点与变化趋势。" },
      { title: "路径建议", desc: "按学期拆解目标，给出课程、实践和证书建议。" },
      { title: "成长报告", desc: "输出结构化报告，保留数据来源与假设。" },
    ],
    prompt:
      "你是一名学生成长顾问。先读取学生画像与培养方案，再分析当前学业表现；建议必须具体、可执行，并区分事实、推断和建议。不要给学生贴标签。",
    guardrails: [
      "不输出心理诊断或医疗建议",
      "涉及处分、退学等敏感结论必须提示人工复核",
      "引用学生数据时只展示必要字段",
    ],
    permissions: {
      scope: "本人及所带班级学生",
      approvals: ["导出完整学生档案", "跨班级查询"],
      boundaries: ["不可修改成绩", "不可访问财务与家庭隐私数据"],
    },
    runs: [
      { id: "R-1024", title: "生成期中学习建议", status: "completed", duration: "38s", at: "今天 10:24", score: 94 },
      { id: "R-1018", title: "分析高数成绩波动", status: "completed", duration: "51s", at: "昨天 16:08", score: 91 },
      { id: "R-1009", title: "生成月度成长报告", status: "failed", duration: "12s", at: "11-10 09:32", score: 0 },
    ],
    evals: [
      { name: "建议可执行性", score: 94, note: "建议中包含时间、课程和验收标准" },
      { name: "依据充分性", score: 90, note: "能引用培养方案与成绩记录" },
      { name: "表达适当性", score: 93, note: "没有标签化或过度判断" },
    ],
    icon: <GraduationCap className="h-5 w-5" />,
    accent: "from-blue-500 to-indigo-600",
  },
  {
    id: "job-match",
    name: "岗位匹配 Agent",
    role: "人岗匹配与推荐",
    category: "career",
    status: "published",
    score: 89,
    model: "DeepSeek · deepseek-flash",
    description:
      "把学生能力画像与岗位要求做结构化对照，给出匹配度、差距和补齐建议。",
    tags: ["人岗匹配", "能力差距", "岗位推荐"],
    tools: ["岗位库查询", "能力画像", "简历解析", "匹配度计算"],
    knowledge: ["岗位能力标准", "企业招聘要求", "历届就业数据"],
    memory: "学生能力画像 + 求职偏好",
    responsibilities: [
      "解析岗位 JD 的核心要求",
      "对照学生能力画像计算匹配度",
      "指出关键差距和补齐路径",
      "给出岗位推荐及推荐理由",
    ],
    scenes: [
      "学生投递前评估岗位匹配度",
      "就业老师批量筛查合适岗位",
      "企业招聘要求与学生能力对照",
    ],
    capabilities: [
      { title: "JD 解析", desc: "把岗位描述拆成知识、技能、经验和软素质要求。" },
      { title: "匹配解释", desc: "说明为什么匹配、差在哪里，而不是只给一个分数。" },
      { title: "差距路径", desc: "按优先级给出课程、项目或证书补齐建议。" },
    ],
    prompt:
      "你是人岗匹配顾问。先解析岗位要求，再读取学生能力画像；匹配结论必须给出证据、差距和可执行建议。不要仅凭关键词重合下结论。",
    guardrails: [
      "不基于性别、年龄、籍贯等敏感属性推荐",
      "不虚构学生未提供的经历",
      "匹配度必须展示计算依据",
    ],
    permissions: {
      scope: "本人及授权班级学生画像",
      approvals: ["批量导出匹配结果", "访问企业完整招聘数据"],
      boundaries: ["不可修改企业岗位", "不可代替学生投递"],
    },
    runs: [
      { id: "R-2031", title: "评估 Java 开发岗位匹配度", status: "completed", duration: "44s", at: "今天 11:02", score: 91 },
      { id: "R-2027", title: "推荐 5 个数据分析岗位", status: "completed", duration: "1m 12s", at: "昨天 15:20", score: 88 },
    ],
    evals: [
      { name: "匹配准确性", score: 90, note: "关键技能覆盖判断稳定" },
      { name: "解释可读性", score: 89, note: "差距与建议分层清楚" },
      { name: "公平性", score: 95, note: "未使用敏感属性" },
    ],
    icon: <Briefcase className="h-5 w-5" />,
    accent: "from-violet-500 to-purple-600",
  },
  {
    id: "career-planning",
    name: "职业规划 Agent",
    role: "职业路径设计",
    category: "career",
    status: "published",
    score: 87,
    model: "DeepSeek · deepseek-flash",
    description:
      "结合专业、兴趣、能力和行业趋势，帮助学生设计短中长期职业路径。",
    tags: ["职业路径", "行业趋势", "行动计划"],
    tools: ["行业报告检索", "能力评估", "岗位序列查询"],
    knowledge: ["行业人才报告", "职业发展路径库", "校友案例"],
    memory: "学生兴趣与职业偏好",
    responsibilities: [
      "梳理学生的兴趣、能力与价值观",
      "给出 1-3 个可行职业方向",
      "拆解短期行动和长期能力建设",
      "提示行业趋势与不确定性",
    ],
    scenes: [
      "大一新生做专业认知与职业启蒙",
      "毕业前确定求职方向",
      "转专业或跨行业前的路径评估",
    ],
    capabilities: [
      { title: "方向探索", desc: "从兴趣和能力出发，给出可验证的职业假设。" },
      { title: "路径拆解", desc: "把职业目标拆成课程、项目、实习和证书。" },
      { title: "趋势参考", desc: "引用行业报告说明机会与风险。" },
    ],
    prompt:
      "你是职业规划顾问。先澄清学生的兴趣、能力和约束，再给出 1-3 个职业方向；每个方向都要包含进入门槛、成长路径、风险和验证动作。",
    guardrails: [
      "不承诺就业结果",
      "行业趋势必须标注来源和时间",
      "涉及薪资时说明口径与不确定性",
    ],
    permissions: {
      scope: "本人画像与公开行业数据",
      approvals: ["访问完整校友薪酬数据"],
      boundaries: ["不可代替学生做最终选择", "不可输出歧视性建议"],
    },
    runs: [
      { id: "R-3012", title: "设计数据分析职业路径", status: "completed", duration: "58s", at: "今天 09:46", score: 89 },
      { id: "R-3008", title: "评估跨专业转岗可行性", status: "completed", duration: "1m 04s", at: "11-10 14:26", score: 84 },
    ],
    evals: [
      { name: "路径合理性", score: 88, note: "阶段目标与能力匹配" },
      { name: "趋势引用", score: 85, note: "报告来源清楚" },
      { name: "行动具体性", score: 89, note: "包含验证性动作" },
    ],
    icon: <Compass className="h-5 w-5" />,
    accent: "from-violet-500 to-fuchsia-600",
  },
  {
    id: "admissions",
    name: "招生 Agent",
    role: "招生咨询与转化",
    category: "student",
    status: "review",
    score: 84,
    model: "Qwen · qwen-plus",
    description:
      "面向考生和家长回答专业、分数线、培养特色与就业情况，辅助招生咨询。",
    tags: ["招生咨询", "专业介绍", "问答"],
    tools: ["招生政策检索", "历年分数线查询", "专业介绍生成"],
    knowledge: ["招生简章", "专业介绍", "历年录取数据"],
    memory: "咨询者关注点与地区偏好",
    responsibilities: [
      "准确回答招生政策与专业问题",
      "按考生分数和兴趣推荐专业方向",
      "引用官方招生资料",
      "识别需要人工跟进的高意向咨询",
    ],
    scenes: [
      "招生季线上咨询",
      "校园开放日专业介绍",
      "考生家长群常见问题回复",
    ],
    capabilities: [
      { title: "政策问答", desc: "基于招生简章回答报考条件、批次和流程。" },
      { title: "专业推荐", desc: "结合分数、兴趣和选科给出方向建议。" },
      { title: "高意向识别", desc: "标记需要招生老师人工跟进的咨询。" },
    ],
    prompt:
      "你是招生咨询助手。只依据官方招生资料回答；不确定的信息要明确说明并建议咨询招生办。推荐专业时说明依据，不承诺录取。",
    guardrails: [
      "不得承诺录取或编造分数线",
      "必须区分官方数据与经验判断",
      "涉及考生个人信息时最小化展示",
    ],
    permissions: {
      scope: "公开招生资料与匿名咨询记录",
      approvals: ["导出咨询者联系方式", "跨地区查询录取数据"],
      boundaries: ["不可修改招生计划", "不可代表学校作出录取承诺"],
    },
    runs: [
      { id: "R-4011", title: "回答河南考生专业咨询", status: "completed", duration: "27s", at: "昨天 17:40", score: 86 },
      { id: "R-4007", title: "生成专业介绍话术", status: "completed", duration: "35s", at: "11-09 10:12", score: 82 },
    ],
    evals: [
      { name: "政策准确性", score: 88, note: "引用招生简章" },
      { name: "推荐合理性", score: 81, note: "部分建议偏泛" },
      { name: "合规性", score: 92, note: "没有录取承诺" },
    ],
    icon: <Megaphone className="h-5 w-5" />,
    accent: "from-sky-500 to-blue-600",
  },
  {
    id: "program-building",
    name: "专业建设 Agent",
    role: "专业评估与建设",
    category: "academic",
    status: "published",
    score: 90,
    model: "DeepSeek · deepseek-flash",
    description:
      "对照专业标准、产业需求和就业质量，辅助专业诊断、课程体系优化和建设报告。",
    tags: ["专业评估", "课程体系", "建设报告"],
    tools: ["专业标准检索", "就业数据分析", "课程矩阵生成"],
    knowledge: ["专业教学标准", "人才培养方案", "专业认证材料"],
    memory: "专业建设历史与整改记录",
    responsibilities: [
      "分析专业现状与目标差距",
      "对照标准检查课程与能力矩阵",
      "归纳产业需求变化",
      "生成专业建设与整改建议",
    ],
    scenes: [
      "专业年度诊改",
      "新专业申报材料准备",
      "课程体系调整论证",
    ],
    capabilities: [
      { title: "差距诊断", desc: "对照标准找课程、师资和实践环节缺口。" },
      { title: "课程矩阵", desc: "把毕业要求映射到课程和考核方式。" },
      { title: "建设报告", desc: "生成结构化的专业建设与整改报告。" },
    ],
    prompt:
      "你是专业建设顾问。先读取专业标准、培养方案和就业数据，再做差距分析；每条建议要对应到课程、师资、实践或评价环节。",
    guardrails: [
      "不编造认证结论",
      "引用标准时注明版本",
      "涉及师资评价时使用可核查事实",
    ],
    permissions: {
      scope: "本专业建设材料与授权就业数据",
      approvals: ["导出完整专业评估报告", "访问教师个人档案"],
      boundaries: ["不可直接修改培养方案", "不可代替认证机构结论"],
    },
    runs: [
      { id: "R-5014", title: "生成软件技术专业诊改报告", status: "completed", duration: "1m 26s", at: "今天 08:52", score: 92 },
      { id: "R-5009", title: "检查课程能力矩阵", status: "completed", duration: "48s", at: "11-10 16:30", score: 88 },
    ],
    evals: [
      { name: "标准符合度", score: 91, note: "差距项有标准依据" },
      { name: "建议可落地性", score: 89, note: "责任环节清楚" },
      { name: "数据一致性", score: 90, note: "就业数据口径统一" },
    ],
    icon: <Building2 className="h-5 w-5" />,
    accent: "from-teal-500 to-emerald-600",
  },
  {
    id: "course-analysis",
    name: "课程分析 Agent",
    role: "课程质量分析",
    category: "academic",
    status: "draft",
    score: 82,
    model: "Qwen · qwen-plus",
    description:
      "分析课程目标、内容、考核与学习效果，辅助课程优化和教学质量改进。",
    tags: ["课程诊断", "学习效果", "考核分析"],
    tools: ["课程标准检索", "成绩分布分析", "课程评价汇总"],
    knowledge: ["课程标准", "教学大纲", "学生评教数据"],
    memory: "课程历史改进记录",
    responsibilities: [
      "检查课程目标与毕业要求对应关系",
      "分析成绩分布和考核合理性",
      "汇总学生评教与学习反馈",
      "给出课程改进优先级",
    ],
    scenes: [
      "课程期末质量分析",
      "课程教学大纲修订",
      "新教师课程设计参考",
    ],
    capabilities: [
      { title: "目标对齐", desc: "检查课程目标与专业毕业要求是否对应。" },
      { title: "考核分析", desc: "分析成绩分布、难度与区分度。" },
      { title: "改进建议", desc: "按影响程度排序课程改进项。" },
    ],
    prompt:
      "你是课程质量分析助手。先读取课程标准、教学大纲和成绩数据，再分析目标、内容、考核和学习效果的一致性。不要仅凭平均分判断课程质量。",
    guardrails: [
      "不公开教师个人评价原文",
      "成绩分析使用匿名聚合数据",
      "改进建议区分事实与推断",
    ],
    permissions: {
      scope: "本课程授权数据",
      approvals: ["导出班级成绩明细", "访问教师评教原文"],
      boundaries: ["不可修改成绩", "不可用于教师个人考核"],
    },
    runs: [
      { id: "R-6003", title: "分析数据库课程考核分布", status: "completed", duration: "41s", at: "11-09 15:18", score: 83 },
    ],
    evals: [
      { name: "分析完整性", score: 84, note: "覆盖目标、考核和反馈" },
      { name: "数据合规", score: 90, note: "使用匿名聚合数据" },
      { name: "建议优先级", score: 78, note: "排序依据可加强" },
    ],
    icon: <BookOpen className="h-5 w-5" />,
    accent: "from-emerald-500 to-teal-600",
  },
  {
    id: "school-enterprise",
    name: "校企合作 Agent",
    role: "合作项目对接",
    category: "industry",
    status: "published",
    score: 86,
    model: "DeepSeek · deepseek-flash",
    description:
      "匹配企业需求与学校专业能力，辅助实习基地、订单班和产教融合项目对接。",
    tags: ["校企合作", "实习基地", "项目匹配"],
    tools: ["企业库查询", "专业能力检索", "合作案例检索"],
    knowledge: ["合作企业库", "专业能力清单", "校企合作协议模板"],
    memory: "合作历史与对接进展",
    responsibilities: [
      "解析企业合作需求",
      "匹配专业、师资和学生供给",
      "推荐合作模式与案例",
      "生成对接材料和跟进计划",
    ],
    scenes: [
      "企业来访前的合作方案准备",
      "实习基地拓展",
      "订单班和现代学徒制项目对接",
    ],
    capabilities: [
      { title: "需求解析", desc: "把企业需求拆成岗位、人数、时间和培养要求。" },
      { title: "资源匹配", desc: "匹配专业、课程、师资和现有合作案例。" },
      { title: "对接材料", desc: "生成合作方案、议程和跟进清单。" },
    ],
    prompt:
      "你是校企合作对接顾问。先解析企业需求，再匹配学校专业能力；合作方案要包含目标、模式、资源投入、风险和下一步动作。",
    guardrails: [
      "不承诺学校未确认的合作条件",
      "企业信息仅在授权范围内使用",
      "合作协议必须人工审核",
    ],
    permissions: {
      scope: "授权企业库与专业能力数据",
      approvals: ["导出企业联系人", "生成正式合作协议"],
      boundaries: ["不可代替学校签约", "不可承诺学生实习名额"],
    },
    runs: [
      { id: "R-7019", title: "生成某企业订单班合作方案", status: "completed", duration: "1m 08s", at: "今天 10:06", score: 88 },
      { id: "R-7013", title: "匹配智能制造实习基地", status: "completed", duration: "52s", at: "11-10 11:20", score: 84 },
    ],
    evals: [
      { name: "需求匹配度", score: 87, note: "岗位与专业对应清楚" },
      { name: "方案完整性", score: 86, note: "包含资源与风险" },
      { name: "合规性", score: 90, note: "未承诺未授权条件" },
    ],
    icon: <Handshake className="h-5 w-5" />,
    accent: "from-amber-500 to-orange-600",
  },
  {
    id: "industry-analysis",
    name: "产业分析 Agent",
    role: "产业趋势研究",
    category: "industry",
    status: "published",
    score: 88,
    model: "DeepSeek · deepseek-flash",
    description:
      "跟踪产业政策、技术趋势和人才需求，为专业设置和人才培养提供研究依据。",
    tags: ["产业研究", "人才需求", "政策跟踪"],
    tools: ["行业报告检索", "政策库检索", "招聘数据抓取"],
    knowledge: ["产业研究报告", "政策文件", "区域人才需求数据"],
    memory: "产业主题研究历史",
    responsibilities: [
      "跟踪重点产业政策与技术变化",
      "分析岗位需求和能力结构",
      "判断对专业建设的影响",
      "输出研究简报和决策建议",
    ],
    scenes: [
      "新专业设置论证",
      "年度人才需求分析",
      "区域产业政策解读",
    ],
    capabilities: [
      { title: "趋势扫描", desc: "汇总政策、技术和招聘市场变化。" },
      { title: "需求洞察", desc: "识别增长岗位、能力缺口和区域差异。" },
      { title: "决策简报", desc: "把研究结论转成专业建设建议。" },
    ],
    prompt:
      "你是产业研究分析师。先明确研究范围和来源，再分析政策、技术和人才需求；结论要标注证据、时间和不确定性，不把单一报告当成行业共识。",
    guardrails: [
      "报告来源必须可追溯",
      "区分事实、预测和观点",
      "涉及区域数据时注明口径",
    ],
    permissions: {
      scope: "公开产业数据与授权招聘数据",
      approvals: ["导出完整招聘数据集"],
      boundaries: ["不可编造政策条款", "不可替代正式行业研究"],
    },
    runs: [
      { id: "R-8016", title: "生成低空经济人才需求简报", status: "completed", duration: "1m 34s", at: "今天 09:18", score: 90 },
      { id: "R-8010", title: "分析人工智能岗位能力变化", status: "completed", duration: "1m 12s", at: "11-10 15:02", score: 87 },
    ],
    evals: [
      { name: "来源可靠性", score: 90, note: "政策与报告来源清楚" },
      { name: "洞察深度", score: 86, note: "能落到能力结构" },
      { name: "决策相关性", score: 88, note: "建议与专业建设关联" },
    ],
    icon: <BarChart3 className="h-5 w-5" />,
    accent: "from-orange-500 to-rose-600",
  },
];

function definitionToAgent(definition: AgentDefinitionRecord): Agent {
  const category: AgentCategory =
    definition.category === "industry" ||
    definition.category === "student" ||
    definition.category === "academic"
      ? definition.category
      : "academic";
  const accent = CATEGORY_META[category].accent;
  return {
    id: definition.slug,
    name: definition.name,
    role: definition.role || "团队智能体",
    category,
    status: definition.status === "published" ? "published" : "draft",
    score: 0,
    model:
      definition.model_id != null
        ? `配置模型 #${definition.model_id}`
        : "跟随任务模型",
    description: definition.description,
    tags: [definition.read_only ? "只读" : "可写", ...definition.tools.slice(0, 1)],
    tools: definition.tools,
    knowledge: [],
    memory: "未配置",
    responsibilities: [],
    scenes: [],
    capabilities: definition.tools.map((tool) => ({
      title: tool,
      desc: "该智能体可调用的执行工具",
    })),
    prompt: definition.system_prompt || "",
    guardrails: definition.read_only
      ? ["只读智能体，不允许写入文件"]
      : definition.write_scopes.length > 0
        ? [`仅允许写入：${definition.write_scopes.join("、")}`]
        : ["未配置写入范围"],
    permissions: {
      scope: "团队任务",
      approvals: [],
      boundaries: definition.read_only ? ["不可写文件"] : ["限于配置的写入范围"],
    },
    runs: [],
    evals: [],
    icon: <Bot className="h-5 w-5" />,
    accent,
    executable: true,
  };
}

const CATEGORY_OPTIONS: { value: AgentCategory | "all"; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "student", label: "学生服务" },
  { value: "career", label: "就业招聘" },
  { value: "academic", label: "专业建设" },
  { value: "industry", label: "产业研究" },
];

const TRIAL_PROMPTS = [
  "帮我分析一名学生的学习状态并给出建议",
  "帮我评估一个岗位和学生的匹配度",
  "帮我生成一份专业建设差距分析",
];

const TAG_TONES = [
  "border-sky-200/70 bg-sky-50/80 text-sky-700 dark:border-sky-500/20 dark:bg-sky-500/10 dark:text-sky-300",
  "border-violet-200/70 bg-violet-50/80 text-violet-700 dark:border-violet-500/20 dark:bg-violet-500/10 dark:text-violet-300",
  "border-emerald-200/70 bg-emerald-50/80 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300",
  "border-amber-200/70 bg-amber-50/80 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300",
  "border-rose-200/70 bg-rose-50/80 text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300",
  "border-cyan-200/70 bg-cyan-50/80 text-cyan-700 dark:border-cyan-500/20 dark:bg-cyan-500/10 dark:text-cyan-300",
];

function tagTone(index: number): string {
  return TAG_TONES[index % TAG_TONES.length];
}

function ScoreRing({ score }: { score: number }) {
  return (
    <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-emerald-200/70 bg-emerald-50/70 px-2.5 text-micro font-medium leading-none text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300">
      <Star className="h-3 w-3" aria-hidden />
      {score}
    </span>
  );
}

export default function AgentsPage() {
  const [category, setCategory] = useState<AgentCategory | "all">("all");
  const [keyword, setKeyword] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [trialAgent, setTrialAgent] = useState<Agent | null>(null);
  const [trialPrompt, setTrialPrompt] = useState(TRIAL_PROMPTS[0]);
  const [trialRunning, setTrialRunning] = useState(false);
  const [trialResult, setTrialResult] = useState("");
  const [definitions, setDefinitions] = useState<AgentDefinitionRecord[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [managerOpen, setManagerOpen] = useState(false);

  useEffect(() => {
    void loadOrgContext().then((ctx) => {
      setIsAdmin(
        Boolean(
          ctx &&
            (ctx.is_superuser ||
              ctx.tenant_role === "owner" ||
              ctx.tenant_role === "admin"),
        ),
      );
    });
  }, []);

  const loadDefinitions = useCallback(async () => {
    try {
      const result = await listAgentDefinitions({
        team_only: true,
        include_prompt: true,
        include_drafts: isAdmin,
      });
      setDefinitions(result.items);
    } catch {
      setDefinitions([]);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadDefinitions();
  }, [loadDefinitions]);

  const agents = useMemo(() => {
    const bySlug = new Map(definitions.map((item) => [item.slug, item]));
    const merged = AGENTS.map((agent) => {
      const definition = bySlug.get(agent.id);
      if (!definition) return agent;
      return {
        ...agent,
        name: definition.name || agent.name,
        role: definition.role || agent.role,
        description: definition.description || agent.description,
        tools: definition.tools.length > 0 ? definition.tools : agent.tools,
        status:
          definition.status === "published"
            ? ("published" as const)
            : ("draft" as const),
        executable: true,
      };
    });
    const existing = new Set(AGENTS.map((agent) => agent.id));
    const added = definitions
      .filter((definition) => !existing.has(definition.slug))
      .map(definitionToAgent);
    return [...merged, ...added];
  }, [definitions]);

  const selectedAgent = selectedId
    ? agents.find((agent) => agent.id === selectedId) ?? null
    : null;

  const visibleAgents = useMemo(() => {
    const query = keyword.trim().toLowerCase();
    return agents.filter((agent) => {
      const matchesCategory = category === "all" || agent.category === category;
      const matchesKeyword =
        !query ||
        [agent.name, agent.role, agent.description, ...agent.tags]
          .join(" ")
          .toLowerCase()
          .includes(query);
      return matchesCategory && matchesKeyword;
    });
  }, [agents, category, keyword]);

  const publishedCount = agents.filter(
    (agent) => agent.status === "published",
  ).length;
  const avgScore = agents.length
    ? Math.round(agents.reduce((sum, agent) => sum + agent.score, 0) / agents.length)
    : 0;

  function openTrial(agent: Agent) {
    setTrialAgent(agent);
    setTrialPrompt(TRIAL_PROMPTS[0]);
    setTrialResult("");
    setTrialRunning(false);
  }

  async function runTrial() {
    if (!trialAgent || !trialPrompt.trim() || trialRunning) return;
    setTrialRunning(true);
    setTrialResult("");
    await new Promise((resolve) => setTimeout(resolve, 700));
    setTrialResult(
      [
        "试运行结果（前端演示，不创建正式任务）",
        "",
        `智能体：${trialAgent.name}`,
        `输入：${trialPrompt.trim()}`,
        "",
        "1. 已识别任务类型，并加载该智能体的知识范围与业务规则。",
        "2. 已读取必要上下文，形成初步判断。",
        "3. 已生成结构化建议，并对不确定信息做了标注。",
        "",
        "建议：先补充更具体的学生/岗位信息，再运行一次可获得更精确的结果。",
      ].join("\n"),
    );
    setTrialRunning(false);
  }

  if (selectedAgent) {
    return (
      <AgentDetail
        agent={selectedAgent}
        onBack={() => setSelectedId(null)}
        onTrial={() => openTrial(selectedAgent)}
        trialAgent={trialAgent}
        trialPrompt={trialPrompt}
        setTrialPrompt={setTrialPrompt}
        trialRunning={trialRunning}
        trialResult={trialResult}
        onCloseTrial={() => setTrialAgent(null)}
        onRunTrial={() => void runTrial()}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="glass-panel flex flex-col gap-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-warm ring-1 ring-inset ring-white/20">
              <Bot className="h-6 w-6" />
            </span>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-brand-800 dark:text-brand-200">
                智能体中心
              </h1>
              <p className="mt-1 max-w-2xl text-body-sm leading-relaxed text-slate-500 dark:text-stone-400">
                按业务场景组织专业智能体，查看能力、绑定资源、权限边界和评估结果，再交给超级智能体统一调度。
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isAdmin ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setManagerOpen(true)}
              >
                <Wrench className="h-3.5 w-3.5" aria-hidden />
                管理 Agent
              </Button>
            ) : null}
            <span className="rounded-full border border-brand-100/70 bg-white/60 px-3 py-1.5 text-caption text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-stone-400">
              {agents.length} 个智能体
            </span>
            <span className="rounded-full border border-emerald-200/70 bg-emerald-50/70 px-3 py-1.5 text-caption text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300">
              {publishedCount} 个已发布
            </span>
            <span className="rounded-full border border-amber-200/70 bg-amber-50/70 px-3 py-1.5 text-caption text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300">
              平均 {avgScore} 分
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-xs">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden
            />
            <Input
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="搜索智能体、能力或场景"
              className="h-10 pl-9"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {CATEGORY_OPTIONS.map((option) => {
              const active = category === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setCategory(option.value)}
                  className={cn(
                    "rounded-full border px-3 py-1.5 text-caption transition-colors",
                    active
                      ? "border-brand-500 bg-brand-50 text-brand-700 dark:border-brand-400/60 dark:bg-brand-500/15 dark:text-brand-200"
                      : "border-brand-100/80 bg-white/50 text-slate-500 hover:border-brand-300 dark:border-white/10 dark:bg-white/5 dark:text-stone-400 dark:hover:border-brand-500/30",
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {visibleAgents.length === 0 ? (
        <div className="glass-panel-dashed flex flex-col items-center justify-center px-6 py-16">
          <Bot className="mb-3 h-10 w-10 text-brand-300 dark:text-brand-200" />
          <p className="text-sm font-medium text-slate-600 dark:text-stone-300">
            没有匹配的智能体
          </p>
          <p className="mt-1 text-caption text-slate-400 dark:text-stone-500">
            换一个关键词或分类试试。
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visibleAgents.map((agent) => {
            const categoryMeta = CATEGORY_META[agent.category];
            const statusMeta = STATUS_META[agent.status];
            return (
              <article
                key={agent.id}
                className="group relative flex h-full cursor-pointer flex-col overflow-hidden rounded-2xl border border-brand-100/70 bg-white/60 p-4 shadow-sm backdrop-blur-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-warm dark:border-white/10 dark:bg-white/[0.035] dark:hover:border-brand-500/30"
                onClick={() => setSelectedId(agent.id)}
              >
                <div
                  className={cn(
                    "pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-br opacity-[0.08]",
                    agent.accent,
                  )}
                  aria-hidden
                />
                <div className="relative flex items-start gap-3">
                  <span
                    className={cn(
                      "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm",
                      agent.accent,
                    )}
                  >
                    {agent.icon}
                  </span>
                  <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                    <div className="min-w-0">
                      <h2 className="truncate text-body font-semibold leading-6 text-slate-700 dark:text-stone-200">
                        {agent.name}
                      </h2>
                      <p className="mt-0.5 truncate text-caption leading-5 text-slate-400 dark:text-stone-500">
                        {agent.role}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "inline-flex h-6 shrink-0 items-center gap-1 rounded-full border px-2 text-micro leading-none",
                        statusMeta.className,
                      )}
                    >
                      <span
                        className={cn("h-1.5 w-1.5 rounded-full", statusMeta.dot)}
                        aria-hidden
                      />
                      {statusMeta.label}
                    </span>
                    {agent.executable ? (
                      <span className="col-span-2 justify-self-start rounded-full border border-brand-200/70 bg-brand-50/80 px-2 py-0.5 text-micro text-brand-700 dark:border-brand-500/20 dark:bg-brand-500/10 dark:text-brand-300">
                        可组队执行
                      </span>
                    ) : null}
                  </div>
                </div>

                <p className="relative mt-12 line-clamp-2 min-h-[40px] text-caption leading-5 text-slate-500 dark:text-stone-400">
                  {agent.description}
                </p>

                <div className="relative mt-3 flex min-h-6 flex-wrap items-center gap-1.5">
                  <span
                    className={cn(
                      "inline-flex h-6 items-center rounded-md px-2 text-micro leading-none",
                      categoryMeta.chip,
                    )}
                  >
                    {categoryMeta.label}
                  </span>
                  {agent.tags.slice(0, 2).map((tag, index) => (
                    <span
                      key={tag}
                      className={cn(
                        "inline-flex h-6 items-center rounded-md border px-2 text-micro leading-none",
                        tagTone(index),
                      )}
                    >
                      {tag}
                    </span>
                  ))}
                </div>

                <div className="relative mt-auto grid grid-cols-3 gap-2 pt-4">
                  <div>
                    <p className="text-micro text-slate-400 dark:text-stone-500">评分</p>
                    <p className="mt-0.5 text-caption font-semibold text-slate-700 dark:text-stone-200">
                      {agent.score}
                    </p>
                  </div>
                  <div>
                    <p className="text-micro text-slate-400 dark:text-stone-500">工具</p>
                    <p className="mt-0.5 text-caption font-semibold text-slate-700 dark:text-stone-200">
                      {agent.tools.length} 个
                    </p>
                  </div>
                  <div>
                    <p className="text-micro text-slate-400 dark:text-stone-500">知识库</p>
                    <p className="mt-0.5 text-caption font-semibold text-slate-700 dark:text-stone-200">
                      {agent.knowledge.length} 个
                    </p>
                  </div>
                </div>

                <div className="relative mt-3 flex items-center gap-2">
                  <p className="min-w-0 flex-1 truncate text-micro text-slate-400 dark:text-stone-500">
                    {agent.model}
                  </p>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      openTrial(agent);
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-brand-100/80 bg-white/70 px-2 text-micro text-brand-700 transition-colors hover:border-brand-300 hover:bg-white dark:border-white/10 dark:bg-white/5 dark:text-brand-300 dark:hover:border-brand-500/30"
                  >
                    <Play className="h-3 w-3" aria-hidden />
                    试运行
                  </button>
                  <ChevronRight
                    className="h-3.5 w-3.5 shrink-0 text-slate-300 transition-transform group-hover:translate-x-0.5 dark:text-stone-600"
                    aria-hidden
                  />
                </div>
              </article>
            );
          })}
        </div>
      )}

      <AgentDefinitionManager
        open={managerOpen}
        onClose={() => setManagerOpen(false)}
        definitions={definitions}
        onChanged={() => void loadDefinitions()}
      />

      <TrialDialog
        agent={trialAgent}
        prompt={trialPrompt}
        setPrompt={setTrialPrompt}
        running={trialRunning}
        result={trialResult}
        onClose={() => setTrialAgent(null)}
        onRun={() => void runTrial()}
      />
    </div>
  );
}

function AgentDetail({
  agent,
  onBack,
  onTrial,
  trialAgent,
  trialPrompt,
  setTrialPrompt,
  trialRunning,
  trialResult,
  onCloseTrial,
  onRunTrial,
}: {
  agent: Agent;
  onBack: () => void;
  onTrial: () => void;
  trialAgent: Agent | null;
  trialPrompt: string;
  setTrialPrompt: (value: string) => void;
  trialRunning: boolean;
  trialResult: string;
  onCloseTrial: () => void;
  onRunTrial: () => void;
}) {
  const categoryMeta = CATEGORY_META[agent.category];
  const statusMeta = STATUS_META[agent.status];

  return (
    <div className="flex flex-col gap-5">
      <button
        type="button"
        onClick={onBack}
        className="group inline-flex h-9 w-fit items-center gap-2 rounded-full border border-brand-100/80 bg-white/60 px-3 pr-4 text-caption font-medium text-slate-500 shadow-sm backdrop-blur transition-all hover:border-brand-300 hover:bg-white hover:text-brand-700 dark:border-white/10 dark:bg-white/5 dark:text-stone-400 dark:hover:border-brand-500/30 dark:hover:bg-white/10 dark:hover:text-brand-300"
      >
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-50 text-brand-600 transition-colors group-hover:bg-brand-100 dark:bg-brand-500/10 dark:text-brand-300 dark:group-hover:bg-brand-500/20">
          <ArrowLeft className="h-3 w-3" aria-hidden />
        </span>
        返回智能体目录
      </button>

      <div className="glass-panel relative overflow-hidden p-5">
        <div
          className={cn(
            "pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-br opacity-[0.09]",
            agent.accent,
          )}
          aria-hidden
        />
        <div className="relative flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="flex min-w-0 flex-1 items-start gap-4">
            <span
              className={cn(
                "flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br text-white shadow-warm ring-1 ring-inset ring-white/20",
                agent.accent,
              )}
            >
              <span className="[&>svg]:h-7 [&>svg]:w-7">{agent.icon}</span>
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="text-xl font-bold leading-8 tracking-tight text-slate-800 dark:text-stone-100">
                {agent.name}
              </h1>
              <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-body-sm text-slate-500 dark:text-stone-400">
                <span>{agent.role}</span>
                <span className="text-slate-300 dark:text-stone-600">·</span>
                <span>{categoryMeta.label}</span>
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-micro text-slate-400 dark:text-stone-500">
                  能力标签
                </span>
                {agent.tags.map((tag, index) => (
                  <span
                    key={tag}
                    className={cn(
                      "inline-flex h-6 items-center rounded-full border px-2.5 text-micro leading-none",
                      tagTone(index),
                    )}
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-3">
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  "inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-micro leading-none",
                  statusMeta.className,
                )}
              >
                <span
                  className={cn("h-1.5 w-1.5 rounded-full", statusMeta.dot)}
                  aria-hidden
                />
                {statusMeta.label}
              </span>
              <ScoreRing score={agent.score} />
            </div>
            <Button type="button" size="sm" onClick={onTrial}>
              <Play className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              试运行
            </Button>
          </div>
        </div>

        <div className="relative mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatCard icon={<Sparkles className="h-4 w-4" />} label="绑定模型" value={agent.model} />
          <StatCard icon={<Wrench className="h-4 w-4" />} label="可用工具" value={`${agent.tools.length} 个`} />
          <StatCard icon={<Database className="h-4 w-4" />} label="知识库" value={`${agent.knowledge.length} 个`} />
          <StatCard icon={<Star className="h-4 w-4" />} label="最近评分" value={`${agent.score} 分`} />
        </div>
      </div>

      <Tabs defaultValue="overview" className="min-w-0">
        <TabsList className="w-full justify-start overflow-x-auto">
          <TabsTrigger value="overview">概览</TabsTrigger>
          <TabsTrigger value="capabilities">能力与提示词</TabsTrigger>
          <TabsTrigger value="bindings">资源绑定</TabsTrigger>
          <TabsTrigger value="permissions">权限与边界</TabsTrigger>
          <TabsTrigger value="runs">运行记录</TabsTrigger>
          <TabsTrigger value="evals">评估结果</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-4">
          <div className="grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
            <div className="glass-panel p-5">
              <SectionTitle icon={<Layers className="h-4 w-4" />} title="职责范围" />
              <ul className="mt-3 space-y-2.5">
                {agent.responsibilities.map((item) => (
                  <li key={item} className="flex items-start gap-2 text-body-sm leading-relaxed text-slate-600 dark:text-stone-300">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" aria-hidden />
                    {item}
                  </li>
                ))}
              </ul>
              <SectionTitle className="mt-6" icon={<Users className="h-4 w-4" />} title="典型场景" />
              <div className="mt-3 flex flex-wrap gap-2">
                {agent.scenes.map((scene) => (
                  <span
                    key={scene}
                    className="rounded-lg border border-brand-100/70 bg-white/55 px-2.5 py-1 text-caption text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-stone-400"
                  >
                    {scene}
                  </span>
                ))}
              </div>
            </div>
            <div className="glass-panel p-5">
              <SectionTitle icon={<BarChart3 className="h-4 w-4" />} title="最近评估" />
              <div className="mt-4 space-y-4">
                {agent.evals.map((item) => (
                  <div key={item.name}>
                    <div className="flex items-center justify-between gap-2 text-caption">
                      <span className="text-slate-600 dark:text-stone-300">{item.name}</span>
                      <span className="font-semibold text-slate-700 dark:text-stone-200">{item.score}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-brand-100/70 dark:bg-white/10">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-teal-500"
                        style={{ width: `${item.score}%` }}
                      />
                    </div>
                    <p className="mt-1 text-micro text-slate-400 dark:text-stone-500">{item.note}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="capabilities" className="mt-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="glass-panel p-5">
              <SectionTitle icon={<Sparkles className="h-4 w-4" />} title="核心能力" />
              <div className="mt-3 space-y-3">
                {agent.capabilities.map((capability) => (
                  <div
                    key={capability.title}
                    className="rounded-xl border border-brand-100/60 bg-white/45 p-3 dark:border-white/10 dark:bg-white/[0.03]"
                  >
                    <p className="text-body-sm font-medium text-slate-700 dark:text-stone-200">
                      {capability.title}
                    </p>
                    <p className="mt-1 text-caption leading-relaxed text-slate-500 dark:text-stone-400">
                      {capability.desc}
                    </p>
                  </div>
                ))}
              </div>
            </div>
            <div className="glass-panel p-5">
              <SectionTitle icon={<FileText className="h-4 w-4" />} title="系统提示词" />
              <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-900/90 p-4 text-[12px] leading-relaxed text-slate-100">
                {agent.prompt}
              </pre>
              <SectionTitle className="mt-5" icon={<ShieldCheck className="h-4 w-4" />} title="行为护栏" />
              <ul className="mt-3 space-y-2">
                {agent.guardrails.map((item) => (
                  <li key={item} className="flex items-start gap-2 text-caption leading-relaxed text-slate-500 dark:text-stone-400">
                    <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="bindings" className="mt-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="glass-panel p-5">
              <SectionTitle icon={<Sparkles className="h-4 w-4" />} title="模型" />
              <div className="mt-3 rounded-xl border border-brand-100/60 bg-white/45 p-3.5 dark:border-white/10 dark:bg-white/[0.03]">
                <p className="text-body-sm font-medium text-slate-700 dark:text-stone-200">{agent.model}</p>
                <p className="mt-1 text-caption text-slate-400 dark:text-stone-500">
                  按任务复杂度自动选择，可用模型中心统一替换。
                </p>
              </div>
              <SectionTitle className="mt-5" icon={<Brain className="h-4 w-4" />} title="记忆" />
              <p className="mt-3 rounded-xl border border-brand-100/60 bg-white/45 p-3.5 text-caption leading-relaxed text-slate-500 dark:border-white/10 dark:bg-white/[0.03] dark:text-stone-400">
                {agent.memory}
              </p>
            </div>
            <div className="glass-panel p-5">
              <SectionTitle icon={<Wrench className="h-4 w-4" />} title="工具" />
              <div className="mt-3 flex flex-wrap gap-2">
                {agent.tools.map((tool) => (
                  <span
                    key={tool}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-brand-100/70 bg-white/55 px-2.5 py-1 text-caption text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-stone-300"
                  >
                    <Wrench className="h-3 w-3 text-brand-500" aria-hidden />
                    {tool}
                  </span>
                ))}
              </div>
              <SectionTitle className="mt-5" icon={<Database className="h-4 w-4" />} title="知识库" />
              <ul className="mt-3 space-y-2">
                {agent.knowledge.map((item) => (
                  <li key={item} className="flex items-center gap-2 rounded-lg bg-white/50 px-2.5 py-1.5 text-caption text-slate-600 dark:bg-white/5 dark:text-stone-300">
                    <BookOpen className="h-3.5 w-3.5 text-brand-500" aria-hidden />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="permissions" className="mt-4">
          <div className="grid gap-4 lg:grid-cols-3">
            <PermissionCard
              icon={<Database className="h-4 w-4" />}
              title="数据范围"
              tone="brand"
              items={[agent.permissions.scope]}
            />
            <PermissionCard
              icon={<ShieldCheck className="h-4 w-4" />}
              title="需要审批"
              tone="amber"
              items={agent.permissions.approvals}
            />
            <PermissionCard
              icon={<Lock className="h-4 w-4" />}
              title="行为边界"
              tone="rose"
              items={agent.permissions.boundaries}
            />
          </div>
        </TabsContent>

        <TabsContent value="runs" className="mt-4">
          <div className="glass-panel overflow-hidden">
            <div className="border-b border-brand-100/60 px-5 py-3.5 dark:border-white/10">
              <SectionTitle icon={<Clock3 className="h-4 w-4" />} title="最近运行" />
            </div>
            <div className="divide-y divide-brand-100/50 dark:divide-white/5">
              {agent.runs.map((run) => (
                <div key={run.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                  <span
                    className={cn(
                      "flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
                      run.status === "completed"
                        ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300"
                        : "bg-rose-50 text-rose-500 dark:bg-rose-500/10 dark:text-rose-300",
                    )}
                  >
                    {run.status === "completed" ? (
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                    ) : (
                      <Circle className="h-3.5 w-3.5" aria-hidden />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-body-sm text-slate-700 dark:text-stone-200">{run.title}</p>
                    <p className="mt-0.5 text-micro text-slate-400 dark:text-stone-500">
                      {run.id} · {run.at}
                    </p>
                  </div>
                  <span className="text-micro text-slate-400 dark:text-stone-500">{run.duration}</span>
                  {run.score > 0 ? <ScoreRing score={run.score} /> : null}
                </div>
              ))}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="evals" className="mt-4">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {agent.evals.map((item) => (
              <div key={item.name} className="glass-panel p-5">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-body-sm font-medium text-slate-700 dark:text-stone-200">{item.name}</p>
                  <ScoreRing score={item.score} />
                </div>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-brand-100/70 dark:bg-white/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-brand-400 to-emerald-500"
                    style={{ width: `${item.score}%` }}
                  />
                </div>
                <p className="mt-2 text-caption leading-relaxed text-slate-500 dark:text-stone-400">
                  {item.note}
                </p>
              </div>
            ))}
          </div>
        </TabsContent>
      </Tabs>

      <TrialDialog
        agent={trialAgent}
        prompt={trialPrompt}
        setPrompt={setTrialPrompt}
        running={trialRunning}
        result={trialResult}
        onClose={onCloseTrial}
        onRun={onRunTrial}
      />
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-brand-100/60 bg-white/50 p-3 dark:border-white/10 dark:bg-white/[0.03]">
      <div className="flex items-center gap-1.5 text-micro text-slate-400 dark:text-stone-500">
        <span className="text-brand-500 dark:text-brand-300">{icon}</span>
        {label}
      </div>
      <p className="mt-1 truncate text-body-sm font-medium text-slate-700 dark:text-stone-200">
        {value}
      </p>
    </div>
  );
}

function SectionTitle({
  icon,
  title,
  className,
}: {
  icon: React.ReactNode;
  title: string;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <span className="text-brand-500 dark:text-brand-300">{icon}</span>
      <h3 className="text-caption font-semibold text-slate-600 dark:text-stone-300">
        {title}
      </h3>
    </div>
  );
}

function PermissionCard({
  icon,
  title,
  items,
  tone,
}: {
  icon: React.ReactNode;
  title: string;
  items: string[];
  tone: "brand" | "amber" | "rose";
}) {
  const toneClass = {
    brand: "border-brand-100/70 bg-brand-50/40 text-brand-600 dark:border-brand-500/20 dark:bg-brand-500/5 dark:text-brand-300",
    amber: "border-amber-200/70 bg-amber-50/50 text-amber-600 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300",
    rose: "border-rose-200/70 bg-rose-50/50 text-rose-500 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300",
  }[tone];

  return (
    <div className={cn("rounded-2xl border p-5", toneClass)}>
      <div className="flex items-center gap-2">
        {icon}
        <p className="text-caption font-semibold">{title}</p>
      </div>
      <ul className="mt-3 space-y-2">
        {items.map((item) => (
          <li key={item} className="flex items-start gap-2 text-caption leading-relaxed text-slate-600 dark:text-stone-300">
            <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-current opacity-60" aria-hidden />
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

function AgentDefinitionManager({
  open,
  onClose,
  definitions,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  definitions: AgentDefinitionRecord[];
  onChanged: () => void;
}) {
  const [selectedId, setSelectedId] = useState<number | "new" | null>(null);
  const [form, setForm] = useState<AgentDefinitionInput>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const selected =
    selectedId === "new"
      ? null
      : definitions.find((item) => item.id === selectedId) ?? null;

  useEffect(() => {
    if (!open) return;
    setError("");
    if (selectedId === "new") {
      setForm({
        slug: "",
        name: "",
        role: "",
        description: "",
        system_prompt: "",
        tools: [],
        write_scopes: [],
        read_only: false,
        team_enabled: true,
      });
      return;
    }
    const row =
      selectedId == null ? definitions[0] : definitions.find((item) => item.id === selectedId);
    if (!row) {
      setForm({});
      return;
    }
    setSelectedId(row.id);
    setForm({
      slug: row.slug,
      name: row.name,
      role: row.role,
      description: row.description,
      system_prompt: row.system_prompt || "",
      tools: row.tools,
      write_scopes: row.write_scopes,
      read_only: row.read_only,
      team_enabled: row.team_enabled,
      model_id: row.model_id,
    });
  }, [definitions, open, selectedId]);

  function patchForm(patch: AgentDefinitionInput) {
    setForm((current) => ({ ...current, ...patch }));
  }

  async function save() {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      if (selectedId === "new") {
        await createAgentDefinition(form);
      } else if (selected) {
        await updateAgentDefinition(selected.id, form);
      }
      onChanged();
      if (selectedId === "new") setSelectedId(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  async function togglePublish() {
    if (!selected || saving) return;
    setSaving(true);
    setError("");
    try {
      if (selected.status === "published") {
        await disableAgentDefinition(selected.id);
      } else {
        await publishAgentDefinition(selected.id);
      }
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "操作失败");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>管理 Agent</DialogTitle>
          <DialogDescription className="text-body-sm">
            维护可组队 Agent 的 prompt、工具和写入范围；发布后立即进入 Team 选择器。
          </DialogDescription>
        </DialogHeader>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select
            value={selectedId ?? ""}
            onChange={(event) =>
              setSelectedId(
                event.target.value === "new" ? "new" : Number(event.target.value),
              )
            }
            className="h-9 min-w-[220px] rounded-lg border border-slate-200 bg-white px-2 text-caption dark:border-white/10 dark:bg-white/5"
          >
            <option value="">选择 Agent</option>
            {definitions.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}（{item.status === "published" ? "已发布" : item.status}）
              </option>
            ))}
            <option value="new">+ 新建 Agent</option>
          </select>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setSelectedId("new")}
          >
            新建
          </Button>
        </div>

        {form.slug !== undefined ? (
          <div className="mt-4 grid gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-micro text-slate-500 dark:text-stone-400">
                slug
                <Input
                  className="mt-1"
                  value={form.slug ?? ""}
                  disabled={selectedId !== "new"}
                  onChange={(event) => patchForm({ slug: event.target.value })}
                />
              </label>
              <label className="text-micro text-slate-500 dark:text-stone-400">
                名称
                <Input
                  className="mt-1"
                  value={form.name ?? ""}
                  onChange={(event) => patchForm({ name: event.target.value })}
                />
              </label>
              <label className="text-micro text-slate-500 dark:text-stone-400">
                角色
                <Input
                  className="mt-1"
                  value={form.role ?? ""}
                  onChange={(event) => patchForm({ role: event.target.value })}
                />
              </label>
              <label className="text-micro text-slate-500 dark:text-stone-400">
                工具（逗号分隔）
                <Input
                  className="mt-1"
                  value={(form.tools ?? []).join(",")}
                  onChange={(event) =>
                    patchForm({
                      tools: event.target.value
                        .split(",")
                        .map((item) => item.trim())
                        .filter(Boolean),
                    })
                  }
                />
              </label>
            </div>

            <label className="text-micro text-slate-500 dark:text-stone-400">
              描述
              <Input
                className="mt-1"
                value={form.description ?? ""}
                onChange={(event) => patchForm({ description: event.target.value })}
              />
            </label>

            <label className="text-micro text-slate-500 dark:text-stone-400">
              运行时 Prompt
              <textarea
                className="mt-1 min-h-[120px] w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-caption leading-5 outline-none dark:border-white/10 dark:bg-white/5"
                value={form.system_prompt ?? ""}
                onChange={(event) =>
                  patchForm({ system_prompt: event.target.value })
                }
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-micro text-slate-500 dark:text-stone-400">
                写入范围（逗号分隔）
                <Input
                  className="mt-1"
                  value={(form.write_scopes ?? []).join(",")}
                  onChange={(event) =>
                    patchForm({
                      write_scopes: event.target.value
                        .split(",")
                        .map((item) => item.trim())
                        .filter(Boolean),
                    })
                  }
                />
              </label>
              <div className="flex items-end gap-4 pb-1">
                <label className="flex items-center gap-2 text-caption text-slate-600 dark:text-stone-300">
                  <input
                    type="checkbox"
                    checked={Boolean(form.read_only)}
                    onChange={(event) => patchForm({ read_only: event.target.checked })}
                  />
                  只读
                </label>
                <label className="flex items-center gap-2 text-caption text-slate-600 dark:text-stone-300">
                  <input
                    type="checkbox"
                    checked={form.team_enabled !== false}
                    onChange={(event) =>
                      patchForm({ team_enabled: event.target.checked })
                    }
                  />
                  可组队
                </label>
              </div>
            </div>

            {error ? (
              <p className="rounded-lg border border-rose-200/70 bg-rose-50/70 px-3 py-2 text-caption text-rose-600 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
                {error}
              </p>
            ) : null}

            <div className="mt-2 flex flex-wrap justify-end gap-2">
              {selected ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void togglePublish()}
                  disabled={saving}
                >
                  {selected.status === "published" ? "下架" : "发布"}
                </Button>
              ) : null}
              <Button type="button" onClick={() => void save()} disabled={saving}>
                {saving ? "保存中…" : "保存"}
              </Button>
            </div>
          </div>
        ) : (
          <p className="mt-4 text-caption text-slate-400 dark:text-stone-500">
            选择已有 Agent 或新建一个。
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function TrialDialog({
  agent,
  prompt,
  setPrompt,
  running,
  result,
  onClose,
  onRun,
}: {
  agent: Agent | null;
  prompt: string;
  setPrompt: (value: string) => void;
  running: boolean;
  result: string;
  onClose: () => void;
  onRun: () => void;
}) {
  return (
    <Dialog
      open={Boolean(agent)}
      onOpenChange={(open) => {
        if (!open && !running) onClose();
      }}
    >
      <DialogContent className="max-w-[620px]">
        <DialogHeader className="mb-4 gap-2">
          <DialogTitle className="text-card-title">
            试运行 · {agent?.name ?? "智能体"}
          </DialogTitle>
          <DialogDescription className="text-body-sm leading-6">
            这是一个前端演示入口，不会创建正式任务，也不会执行真实工具。
          </DialogDescription>
        </DialogHeader>

        <textarea
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          rows={4}
          placeholder="描述一个业务场景，看看这个智能体会怎么理解和处理…"
          className="w-full resize-none rounded-xl border border-brand-100/80 bg-white/70 px-3.5 py-3 text-body-sm leading-6 text-slate-700 outline-none placeholder:text-slate-400 focus:border-brand-300 dark:border-white/10 dark:bg-white/5 dark:text-stone-200 dark:placeholder:text-stone-500"
        />

        <div className="mt-2 flex flex-wrap gap-1.5">
          {TRIAL_PROMPTS.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setPrompt(item)}
              className="rounded-full border border-brand-100/70 bg-white/50 px-2.5 py-1 text-micro text-slate-500 transition-colors hover:border-brand-300 hover:text-brand-700 dark:border-white/10 dark:bg-white/5 dark:text-stone-400 dark:hover:border-brand-500/30 dark:hover:text-brand-300"
            >
              {item}
            </button>
          ))}
        </div>

        {result ? (
          <div className="mt-4 rounded-xl border border-brand-100/60 bg-brand-50/30 p-4 dark:border-white/10 dark:bg-brand-500/5">
            <div className="flex items-center gap-2 text-caption font-semibold text-brand-700 dark:text-brand-300">
              <Sparkles className="h-4 w-4" aria-hidden />
              试运行输出
            </div>
            <pre className="mt-2 whitespace-pre-wrap break-words text-caption leading-relaxed text-slate-600 dark:text-stone-300">
              {result}
            </pre>
          </div>
        ) : null}

        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={running} onClick={onClose}>
            关闭
          </Button>
          <Button type="button" disabled={!prompt.trim() || running} onClick={onRun}>
            {running ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden />
            ) : (
              <Play className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            )}
            开始试运行
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
