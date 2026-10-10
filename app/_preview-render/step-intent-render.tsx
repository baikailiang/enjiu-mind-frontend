/**
 * 「导入意图」步骤预览入口：验收知识图谱 / 知识概览两张能力卡的可见性。
 *
 * 验收目标：**纯链接批次不出现这两张卡**。后端 URL 配置链路不认
 * enable_kg / enable_overview（不在 URL 白名单里，带了会被 400 拒掉），
 * 所以开关留在界面上等于骗用户。判定口径与提交侧 utils.ts 的 hasFiles 一致。
 *
 * 左栏 = 纯链接（应看不到两张卡）；右栏 = 带一个音频文件（应看得到）。
 * 组件挂载时会真打接口 → 桩掉 window.fetch 返回空模型列表即可。
 */
import { useForm } from "react-hook-form";
import { createRoot } from "react-dom/client";

import { CapabilitiesProvider, type CapabilityMap } from "@/components/knowledge/add-data-wizard/capabilities";
import { defaultValues } from "@/components/knowledge/add-data-wizard/schema";
import { StepIntent } from "@/components/knowledge/add-data-wizard/step-intent";
import type { WizardFile, WizardFormData } from "@/components/knowledge/add-data-wizard/types";

/** 与后端 app/services/import_capabilities.py 的声明一致（图谱相关子集） */
function cap(key: string, appliesTo: string[]) {
  return {
    key,
    status: "implemented" as const,
    value_type: "boolean",
    default: false,
    applies_to: appliesTo,
    description: "",
  };
}

const CAPABILITIES: CapabilityMap = new Map(
  [
    cap("chunkStrategy", ["document", "image"]),
    cap("enable_kg", ["document", "image", "audio", "video"]),
    cap("kg_model_id", ["document", "image", "audio", "video"]),
    cap("enable_overview", ["document", "image", "audio", "video"]),
    cap("overview_model_id", ["document", "image", "audio", "video"]),
    cap("timeInterval", ["audio", "video"]),
    cap("overlapTime", ["audio", "video"]),
    cap("advanced.asrModel", ["audio", "video"]),
    cap("advanced.speakerId", ["audio", "video"]),
    cap("advanced.videoMode", ["video"]),
    cap("advanced.videoSampleRate", ["video"]),
    cap("advanced.imageParse", ["document", "image"]),
    cap("advanced.vlmVendor", ["document", "image", "video"]),
    cap("advanced.vlmModel", ["document", "image", "video"]),
    cap("maxPages", ["url"]),
    cap("crawlDepth", ["url"]),
  ].map((item) => [item.key, item]),
);

function jsonResponse(data: unknown): Promise<Response> {
  return Promise.resolve(
    new Response(JSON.stringify(data), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }),
  );
}

const realFetch = window.fetch.bind(window);
window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url =
    typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  // 顺序有意义：/models/vendors 要先匹配，否则被 /models 吃掉
  if (url.includes("/models/vendors")) return jsonResponse({ model_types: [] });
  if (url.includes("/models")) return jsonResponse({ items: [] });
  return realFetch(input, init);
}) as typeof window.fetch;

function audio(name: string): WizardFile {
  return { id: `audio-${name}`, name, size: 3_200_000, type: "audio" };
}

/** 每栏都要有独立的表单上下文：两个 StepIntent 不能共用一份 control */
function Panel({
  title,
  hint,
  files,
  url,
  panelId,
}: {
  title: string;
  hint: string;
  files: WizardFile[];
  url: string;
  panelId: string;
}) {
  const { control, setValue } = useForm<WizardFormData>({
    defaultValues: { ...defaultValues, files, url },
  });
  return (
    <div className="min-w-0 flex-1">
      <div className="mb-3 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white dark:bg-stone-800">
        {title}
        <span className="ml-2 font-normal text-white/70">{hint}</span>
      </div>
      {/* data-panel 只圈住 StepIntent 本身：上面的标题/提示文案里也有
          「知识图谱」这几个字，圈进去会让探针永远判「有」 */}
      <div data-panel={panelId}>
        <StepIntent control={control} setValue={setValue} />
      </div>
    </div>
  );
}

const host = document.getElementById("root");
if (!host) throw new Error("缺少 #root 挂载点");

createRoot(host).render(
  <CapabilitiesProvider capabilities={CAPABILITIES}>
    <div className="flex gap-6 bg-[#f7f3ef] p-6 text-slate-800 dark:bg-[#16110e] dark:text-stone-200">
      <Panel
        panelId="url-only"
        title="左：纯链接导入"
        hint="files 为空 → 不应出现「知识图谱 / 知识概览」"
        files={[]}
        url="https://example.com/feed"
      />
      <Panel
        panelId="with-audio"
        title="右：带一个音频文件"
        hint="files 非空 → 应出现「知识图谱 / 知识概览」"
        files={[audio("课堂录音.mp3")]}
        url=""
      />
    </div>
  </CapabilitiesProvider>,
);

// 结论写进 DOM，便于用 --dump-dom 直接读回来
setTimeout(() => {
  const panels: [string, string][] = [
    ["url-only", "纯链接"],
    ["with-audio", "带音频"],
  ];
  const verdict = panels
    .map(([id, tag]) => {
      const el = document.querySelector<HTMLElement>(`[data-panel="${id}"]`);
      const t = el?.textContent ?? "";
      return `${tag}: 知识图谱=${t.includes("知识图谱") ? "有" : "无"} 知识概览=${
        t.includes("知识概览") ? "有" : "无"
      }`;
    })
    .join(" | ");
  const node = document.createElement("div");
  node.id = "verdict";
  node.style.cssText = "position:fixed;left:8px;bottom:8px;z-index:99;background:#111;color:#fff;padding:6px 10px;font:12px/1.4 monospace";
  node.textContent = verdict;
  document.body.appendChild(node);
}, 1200);
