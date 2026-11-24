"use client";

import { useEffect, useState } from "react";

import { KnowledgeWorkspace } from "@/components/knowledge/knowledge-workspace";
import type {
  ImportTask,
  ImportTaskResultDetail,
} from "@/types/knowledge";

const TEXT_SOURCE = `课程大纲（原文档）

第一章 课程概述
本课程面向智能制造相关专业，介绍产线调试与运维的基本流程。

第二章 实训要求
1. 熟悉设备安全规范
2. 完成一次完整调试
`;

const TASK: ImportTask = {
  id: 1,
  task_id: "task-demo",
  batch_id: "batch-demo",
  kb_id: 1,
  filename: "课程大纲.txt",
  file_size: 2048,
  status: "success",
  current_stage: "success",
  progress: 100,
  stage_message: null,
  error_message: null,
  attempt_count: 1,
  markdown_path: null,
  image_paths: [],
  url_source_id: null,
  task_type: "document",
  source_url: null,
  result: {
    chunk_count: 42,
    vector_count: 45,
    indexed: true,
    warning: null,
    kg: {
      status: "built",
      node_count: 18,
      edge_count: 26,
      model: "qwen-plus",
    },
  },
  summary: null,
  started_at: "2026-11-03T02:00:00Z",
  finished_at: "2026-11-03T02:01:10Z",
  created_at: "2026-11-03T02:00:00Z",
  updated_at: "2026-11-03T02:01:10Z",
};

const DETAIL: ImportTaskResultDetail = {
  task_id: "task-demo",
  task_type: "document",
  chunk_count: 42,
  vector_count: 45,
  models: [],
  images: [],
  has_markdown: true,
  has_source: true,
  is_transcript: false,
  ocr_items: [],
  warning: null,
  map_status: "ready",
  suggested_questions: [
    "《示例文档》主要讲了什么？",
    "「一、专业定位」主要讲了什么？",
    "「课程矩阵」这张表主要记录了什么？",
  ],
  summary:
    "本课程围绕智能制造产线的调试与运维展开，覆盖安全规范、设备操作与完整调试流程。",
  key_points_structured: [
    {
      topic: "产线调试",
      core_concept: "掌握从安全检查到完整调试的标准流程。",
      details: ["熟悉设备安全规范", "按步骤完成一次完整调试"],
    },
    {
      topic: "运维要点",
      core_concept: "日常点检与异常处理是保证产线稳定的关键。",
      details: ["记录点检结果", "异常按流程上报"],
    },
  ],
  summary_status: "built",
  summary_error: null,
  chunk_quality: null,
  artifacts: {
    summary: {
      status: "built",
      content:
        "## 课程总结\n\n本课程强调**安全规范**与**完整调试流程**，并要求学员能独立完成一次产线调试。",
      model: "qwen-plus",
      generated_at: "2026-11-03T02:02:00Z",
      error: null,
    },
    mindmap: {
      status: "built",
      content: "# 课程大纲\n## 第一章 课程概述\n## 第二章 实训要求\n### 安全规范\n### 完整调试",
      model: "qwen-plus",
      generated_at: "2026-11-03T02:02:00Z",
      error: null,
    },
    diagram: {
      status: "built",
      content: "graph TD; A[课程概述]-->B[实训要求]; B-->C[安全规范]; B-->D[完整调试]",
      model: "qwen-plus",
      generated_at: "2026-11-03T02:02:00Z",
      error: null,
    },
  },
};

const MARKDOWN = `# 课程大纲

## 第一章 课程概述

本课程面向智能制造相关专业，介绍产线调试与运维的基本流程。

## 第二章 实训要求

1. 熟悉设备安全规范
2. 完成一次完整调试
`;

function installStub() {
  window.fetch = async (input) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const path = url.split("?")[0];
    const json = (data: unknown) =>
      new Response(JSON.stringify(data), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });

    if (path.endsWith("/result/markdown")) {
      return new Response(MARKDOWN, {
        status: 200,
        headers: { "Content-Type": "text/markdown" },
      });
    }
    if (path.endsWith("/result/source")) {
      return new Response(TEXT_SOURCE, {
        status: 200,
        headers: { "Content-Type": "text/plain" },
      });
    }
    if (path.endsWith("/result")) return json(DETAIL);
    if (path.endsWith("/knowledge/1/folders")) return json([]);
    if (path.endsWith("/knowledge/1/import-tasks")) {
      return json({ items: [TASK], total: 1, page: 1, page_size: 100 });
    }
    if (path.endsWith("/models")) return json({ items: [] });
    return new Response("Not Found", { status: 404 });
  };
}

export default function PreviewKbWorkspacePage() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    installStub();
    setReady(true);
  }, []);

  if (!ready) return null;
  return (
    <main className="h-screen w-full p-3">
      <KnowledgeWorkspace
        kbId={1}
        canWrite
        refreshKey={0}
        onImport={() => undefined}
      />
    </main>
  );
}