"use client";

import { ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";

const CODE_CLASS =
  "rounded bg-white px-1 py-0.5 text-[11.5px] text-[#245A42] dark:bg-white/10 dark:text-[#BFD1CA]";
const PRE_CLASS =
  "mt-2 overflow-x-auto rounded-[8px] border border-[#EAEFEC] bg-white/80 p-2.5 text-[11.5px] leading-relaxed text-[#34424A] dark:border-white/10 dark:bg-white/[0.04] dark:text-stone-300";

/** 技能 ZIP 包格式说明：普通技能导入与专家随包技能共用。 */
export function SkillPackageFormatHelp({
  bundled = false,
  className,
}: {
  bundled?: boolean;
  className?: string;
}) {
  const title = bundled ? "随包技能格式要求与示例" : "技能包格式要求与示例";
  const skillExample = bundled
    ? `---
slug: meeting-review-check
name: 部门例会整理核对
version: 1.0.0
description: 输出前核对决定事项与行动项
---
# 部门例会整理核对

整理完会议记录后，逐项自检：
1. 是否分别列出已决定事项和行动项。
2. 行动项是否包含事项、负责人、截止时间。
3. 缺失信息是否标注“待确认”，且没有补造。`
    : `---
name: 例会记录整理
description: 从会议记录提取决定事项和行动项
---
# 例会记录整理

## 使用场景
当用户提供会议记录时，提取决定事项和行动项。

## 工作步骤
1. 列出已决定事项。
2. 逐条列出行动项及负责人、截止时间。
3. 缺失的负责人或截止时间写“待确认”，不得补造。`;

  return (
    <details
      className={cn(
        "group rounded-[10px] border border-[#EAEFEC] bg-[#F8FAF9] dark:border-white/10 dark:bg-white/[0.03]",
        className,
      )}
    >
      <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3.5 py-2.5 text-[12px] font-medium text-[#17654E] marker:hidden dark:text-[#BFD1CA] [&::-webkit-details-marker]:hidden">
        <ChevronDown
          className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-180"
          aria-hidden
        />
        {title}
      </summary>
      <div className="flex flex-col gap-3 border-t border-[#EAEFEC] px-3.5 pb-3.5 pt-3 text-[12px] leading-relaxed text-[#556861] dark:border-white/10 dark:text-stone-300">
        <div>
          <p className="font-medium text-[#172A24] dark:text-stone-100">
            1. ZIP 目录结构
          </p>
          <p className="mt-1">
            ZIP 根目录必须直接包含 <code className={CODE_CLASS}>SKILL.md</code>，可选{" "}
            <code className={CODE_CLASS}>actions.json</code> 和{" "}
            <code className={CODE_CLASS}>resources/</code> 目录，不要在外面再套一层文件夹。
          </p>
          <pre className={PRE_CLASS}>{`skill.zip
├─ SKILL.md
├─ actions.json          （可选，脚本动作）
└─ resources/            （可选，资源文件）
   └─ example.md`}</pre>
        </div>
        <div>
          <p className="font-medium text-[#172A24] dark:text-stone-100">
            2. SKILL.md：技能说明
          </p>
          <pre className={PRE_CLASS}>{skillExample}</pre>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
            <li>
              <code className={CODE_CLASS}>SKILL.md</code> 必须是 UTF-8 文本，不超过 1 MiB。
            </li>
            <li>
              YAML frontmatter 使用 <code className={CODE_CLASS}>---</code> 包裹，
              <code className={CODE_CLASS}>name</code> 为技能展示名称。
            </li>
            {bundled ? (
              <>
                <li>
                  <code className={CODE_CLASS}>slug</code> 必填，只能包含小写字母、数字和连字符，长度 2–48 位。
                </li>
                <li>
                  <code className={CODE_CLASS}>version</code> 可选，默认 1.0.0，填写时需为 <code className={CODE_CLASS}>x.y.z</code> 形式。
                </li>
              </>
            ) : (
              <li>
                技能包可以额外填写 <code className={CODE_CLASS}>description</code> 说明技能用途。
              </li>
            )}
          </ul>
        </div>
        <div>
          <p className="font-medium text-[#172A24] dark:text-stone-100">
            3. actions.json：脚本动作（可选）
          </p>
          <pre className={PRE_CLASS}>{`[
  {
    "id": "score",
    "language": "javascript",
    "description": "计算得分",
    "input": "JSON：{points, lateDays}",
    "output": "JSON：{score}",
    "script": "function run(input) { return { score: Math.max(0, input.points - 3 * input.lateDays) }; }",
    "cases": [
      { "input": { "points": 90, "lateDays": 2 }, "expected": { "score": 84 } }
    ]
  }
]`}</pre>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
            <li>
              JSON 数组，最多 4 个动作；每个动作包含 <code className={CODE_CLASS}>id</code>、
              <code className={CODE_CLASS}>description</code>、<code className={CODE_CLASS}>input</code>、
              <code className={CODE_CLASS}>output</code>、<code className={CODE_CLASS}>script</code> 和 1–3 项
              <code className={CODE_CLASS}>cases</code>。
            </li>
            <li>
              <code className={CODE_CLASS}>language</code> 可选，支持 <code className={CODE_CLASS}>javascript</code> 或 <code className={CODE_CLASS}>powershell</code>，默认 JavaScript。
            </li>
            <li>
              <code className={CODE_CLASS}>id</code> 需以小写字母开头，可包含小写字母、数字、下划线、连字符。
            </li>
          </ul>
        </div>
        <div>
          <p className="font-medium text-[#172A24] dark:text-stone-100">
            4. resources/：资源文件（可选）
          </p>
          <p className="mt-1">
            {bundled
              ? "随包技能只允许放置以 .md、.txt、.docx 结尾的资源文件，不能包含其他文件。"
              : "可放置技能使用到的模板、说明等辅助文件。"}
          </p>
        </div>
      </div>
    </details>
  );
}
