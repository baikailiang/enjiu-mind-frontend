/**
 * LLM 节点配置面板的行为测试。
 *
 * 锁的是「面板上能看见的东西」—— 这四条需求都是**纯展示/交互**改动，没有测试兜着，
 * 一旦文件被别的进程用旧副本覆盖（本项目真发生过：提交在工作区却被回退成旧版），
 * 界面上会静默退回旧样式而没人发现。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NODE_TYPE_MAP } from "@/components/workflow/constants";
import { LlmPanel } from "@/components/workflow/panels";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    listModels: vi.fn(async () => ({
      items: [
        {
          id: 11,
          name: "Qwen Plus",
          model_type: "llm",
          deploy_type: "cloud",
          vendor: "qwen",
          model_name: "qwen-plus",
          api_base: "",
          api_key_masked: "",
          has_api_key: true,
          dimension: null,
          enabled: true,
          is_default: true,
        },
        {
          id: 12,
          name: "GLM-4V",
          model_type: "vlm",
          deploy_type: "cloud",
          vendor: "zhipu",
          model_name: "glm-4v",
          api_base: "",
          api_key_masked: "",
          has_api_key: true,
          dimension: null,
          enabled: true,
          is_default: false,
        },
      ],
      total: 2,
    })),
    getModelCatalog: vi.fn(async () => ({
      model_types: [
        { value: "llm", label: "深度思考", vendors: [{ value: "qwen", label: "通义千问" }] },
        { value: "vlm", label: "视觉理解", vendors: [{ value: "zhipu", label: "智谱" }] },
      ],
    })),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

/**
 * 渲染面板并把 onChange 的补丁收集起来。
 *
 * 模型选择器是 `import("@/lib/api")` **动态导入** + Promise.all 之后才渲染的，
 * 要放过几轮宏任务/微任务才能等到它落地（只 await 一次 act 会停在「正在加载…」）。
 */
const renderPanel = async (data: Record<string, unknown> = {}) => {
  const patches: Record<string, unknown>[] = [];
  await act(async () => {
    root.render(
      <LlmPanel data={data} onChange={(patch) => patches.push(patch)} sources={[]} />
    );
  });
  await waitForModels();
  return patches;
};

/** 等到「正在从模型中心加载…」消失（有界轮询，别赌固定次数 —— 动态 import 的落地时机不稳） */
const waitForModels = async () => {
  for (let i = 0; i < 30; i++) {
    if (!(container.textContent ?? "").includes("正在从模型中心加载")) return;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

/** 模型下拉框是自绘的 combobox（原生 <select> 的箭头不可定制，已换掉） */
const comboboxes = () => [...container.querySelectorAll<HTMLButtonElement>('[role="combobox"]')];

/** 点开第 n 个下拉框。弹出层走 Portal 渲染到 document.body，查询范围是 document。 */
const openList = async (n = 0) => {
  await act(async () => {
    comboboxes()[n].dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
};

const listOptions = () => [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')];

const optionByText = (text: string) => {
  const opt = listOptions().find((o) => (o.textContent ?? "").includes(text));
  expect(opt, `下拉列表里没找到「${text}」`).not.toBeUndefined();
  return opt!;
};

const clickEl = async (el: Element) => {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
};

describe("LLM 面板：模型选择", () => {
  it("没选中模型时给出引导文案（新建节点 / 残留配置对不上都是这一行）", async () => {
    await renderPanel({ provider: "", model: "" });
    expect(container.textContent).toContain("请在下面的下拉框中选择模型");

    // 残留了模型中心里没有的配置：不再单独弹警告框，同样只给这一行引导
    const patches = await renderPanel({ provider: "qwen", model: "qwen-plus-old", model_type: "llm" });
    expect(patches).toEqual([]);
    expect(container.textContent).toContain("请在下面的下拉框中选择模型");
    expect(container.textContent).not.toContain("不在模型中心");
  });

  it("深度思考 / 视觉理解各是一张卡片，用自绘下拉（不再有原生 select）", async () => {
    await renderPanel({ provider: "", model: "" });

    expect(container.querySelectorAll("select")).toHaveLength(0);
    expect(comboboxes().length).toBeGreaterThanOrEqual(2);
    expect(container.textContent).toContain("深度思考");
    expect(container.textContent).toContain("视觉理解");

    await openList(0);
    const texts = listOptions().map((o) => o.textContent ?? "");
    expect(texts.some((t) => t.includes("Qwen Plus"))).toBe(true);
    // 次行给出等宽的模型名，方便区分同名不同规格的模型
    expect(texts.some((t) => t.includes("qwen-plus"))).toBe(true);
  });

  it("下拉列表能关掉（Esc），默认模型带「默认」徽标", async () => {
    await renderPanel({ provider: "", model: "" });

    await openList(0);
    expect(listOptions().length).toBeGreaterThan(0);
    expect(document.body.textContent).toContain("默认");

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(listOptions()).toHaveLength(0);
  });

  it("已选模型显示「模型名 · 厂商」补充信息；是模型中心的默认模型时额外给「默认」徽标", async () => {
    await renderPanel({ provider: "qwen", model: "qwen-plus", model_type: "llm" });

    expect(container.textContent).toContain("qwen-plus · 通义千问");
    expect(container.textContent).toContain("默认");
    // 没选的那一组不显示补充信息（未展开时下拉列表也不在 DOM 里）
    expect(container.textContent).not.toContain("glm-4v ·");
    expect(listOptions()).toHaveLength(0);
  });

  it("选中一个模型：写入厂商/模型名/类型，并清掉节点上残留的密钥与地址", async () => {
    const patches = await renderPanel({ provider: "", model: "" });

    await openList(0);
    await clickEl(optionByText("Qwen Plus"));

    expect(patches).toContainEqual({
      provider: "qwen",
      model: "qwen-plus",
      model_type: "llm",
      api_key: "",
      api_base: "",
    });
    // 选完自动收起
    expect(listOptions()).toHaveLength(0);
  });
});

describe("LLM 面板：图片输入", () => {
  it("默认没有图片行，点「添加图片」追加一个空地址", async () => {
    const patches = await renderPanel({ provider: "qwen", model: "qwen-plus", model_type: "llm" });

    expect(container.textContent).toContain("图片输入");
    expect(container.textContent).toContain("添加图片");

    const add = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => (b.textContent ?? "").includes("添加图片")
    );
    expect(add).not.toBeUndefined();
    await clickEl(add!);
    expect(patches).toContainEqual({ images: [""] });
  });

  it("已有的图片地址逐行展示，可删除；地址原样保存（变量引用不被解析）", async () => {
    const patches = await renderPanel({
      provider: "qwen",
      model: "qwen-plus",
      model_type: "vlm",
      images: ["{{#start.photo#}}", "https://cdn.example.com/a.png"],
    });

    expect(container.textContent).not.toContain("支持图片");
    // 两个地址各一行：单行输入框（图片行不占多行 textarea）
    expect(container.querySelectorAll("textarea")).toHaveLength(2);

    const del = [...container.querySelectorAll<HTMLButtonElement>("button")].filter(
      (b) => b.title === "删除这张图"
    );
    expect(del).toHaveLength(2);
    await clickEl(del[0]);
    expect(patches).toContainEqual({ images: ["https://cdn.example.com/a.png"] });
  });

  it("最多 4 张：到上限后不再显示「添加图片」", async () => {
    await renderPanel({
      provider: "qwen",
      model: "qwen-plus",
      model_type: "vlm",
      images: ["a", "b", "c", "d"],
    });
    expect(container.textContent).not.toContain("添加图片");
    // 「可选，最多 4 张」已收进标题后的问号提示，不再平铺在分组标题旁
    expect(container.querySelector('[aria-label="图片输入说明"]')).not.toBeNull();
  });

  it("有图且选的是深度思考模型时给软提示（不硬拦，仍可保存）", async () => {
    await renderPanel({ provider: "qwen", model: "qwen-plus", model_type: "llm", images: ["a"] });
    expect(container.textContent).toContain("若它不支持图片");

    // 选的是视觉模型就不提示
    await renderPanel({ provider: "zhipu", model: "glm-4v", model_type: "vlm", images: ["a"] });
    expect(container.textContent).not.toContain("若它不支持图片");
  });

  it("有图时出现「图片细节」，可选 low/high 并写回 image_detail", async () => {
    const patches = await renderPanel({
      provider: "qwen",
      model: "qwen-plus",
      model_type: "vlm",
      images: ["a"],
    });
    expect(container.textContent).toContain("图片细节");
    expect(container.textContent).toContain("自动（默认）");

    const select = container.querySelector<HTMLSelectElement>("select");
    expect(select).not.toBeNull();
    await act(async () => {
      if (select) {
        select.value = "high";
        select.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
    expect(patches).toContainEqual({ image_detail: "high" });
  });
});

describe("LLM 面板：提示词与生成参数", () => {
  it("System / User Prompt 的输入框放大到 6 / 8 行", async () => {
    await renderPanel({});

    const areas = [...container.querySelectorAll<HTMLTextAreaElement>("textarea")];
    expect(areas.map((a) => a.rows)).toEqual([6, 8]);
  });

  it("温度用独立卡片：当前值以徽标实时跟随，并给出精确/平衡/发散刻度", async () => {
    await renderPanel({ temperature: 1.2 });

    expect(container.textContent).toContain("1.2");
    expect(container.textContent).toContain("精确");
    expect(container.textContent).toContain("平衡");
    expect(container.textContent).toContain("发散");
  });

  it("Max Tokens 与超时并排；流式输出开关独立成行", async () => {
    await renderPanel({});

    expect(container.textContent).toContain("Max Tokens");
    expect(container.textContent).toContain("超时(秒)");
    expect(container.textContent).toContain("流式输出");
    // 这两句说明已按需求去掉
    expect(container.textContent).not.toContain("留空使用默认值");
    expect(container.textContent).not.toContain("调试时逐字显示");
  });

  it("「输出给最终用户」：新建节点默认打开，可手动关掉", async () => {
    // 新建 LLM 节点带的 data 就是 defaultData()（reply_to_user: true）——面板默认应为「开」
    const patches = await renderPanel({ reply_to_user: true });

    /** 开关是带 aria-pressed 的 button，按钮文字就是它的 label */
    const switchOf = (text: string) => {
      const btn = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
        (b) => (b.textContent ?? "").trim() === text
      );
      expect(btn, `没找到开关「${text}」`).not.toBeUndefined();
      return btn!;
    };

    expect(switchOf("流式输出").getAttribute("aria-pressed")).toBe("true");
    expect(switchOf("输出给最终用户").getAttribute("aria-pressed")).toBe("true");

    await clickEl(switchOf("输出给最终用户"));
    expect(patches).toContainEqual({ reply_to_user: false });
  });

  it("新建 LLM 节点的 defaultData 里 reply_to_user 是 true（默认打开的真正来源）", () => {
    const data = NODE_TYPE_MAP["llm"].defaultData() as { reply_to_user?: boolean };
    expect(data.reply_to_user).toBe(true);
  });

  it("历史节点没有该字段或显式为 false 时，开关是关的（不擅自替用户打开）", async () => {
    await renderPanel({});
    const btn = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => (b.textContent ?? "").trim() === "输出给最终用户"
    );
    expect(btn?.getAttribute("aria-pressed")).toBe("false");

    await renderPanel({ reply_to_user: false });
    const btn2 = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => (b.textContent ?? "").trim() === "输出给最终用户"
    );
    expect(btn2?.getAttribute("aria-pressed")).toBe("false");
  });
});

/**
 * 提示信息的呈现方式：说明收进标题后的问号，标题行只留文字 + 图标。
 *
 * 与本项目「知识库检索 → 检索语句 / 查询变量」同一套（`TipLabel`）。锁这条是因为
 * 行内小字最容易被后来者顺手加回来 —— 一加回来，长说明就把标签撑成窄条、
 * 同排输入框高低不齐，而这些都只是「看着别扭」，没有任何功能测试会失败。
 */
describe("LLM 面板：提示收进问号", () => {
  /** 展开第 n 个问号（TipLabel 触发器是带 cursor-help 的 span，聚焦即展开） */
  const openTipAt = async (n: number) => {
    const triggers = [...container.querySelectorAll<HTMLElement>("span.cursor-help")];
    const trigger = triggers[n];
    expect(trigger, `第 ${n} 个问号触发器不存在`).toBeDefined();
    await act(async () => {
      trigger.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
  };

  /** 展开纯图标问号（`TipIcon`）：触发器是 button[aria-label="xx说明"] */
  const openIconTip = async (label: string) => {
    const trigger = container.querySelector<HTMLElement>(`[aria-label="${label}"]`);
    expect(trigger, `没找到问号「${label}」`).not.toBeNull();
    await act(async () => {
      trigger!.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    // 同上：固定等待在并行跑时偶发不够，轮询到气泡挂上为止
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 100));
      });
      if (document.querySelector('[role="tooltip"]')) return;
    }
  };

  it("System Prompt / User Prompt / 温度 都是「标题 + 问号」，行内不再挂说明", async () => {
    await renderPanel({ provider: "qwen", model: "qwen-plus", temperature: 0.7 });
    const labels = [...container.querySelectorAll("span.cursor-help")].map((t) => (t.textContent ?? "").trim());
    expect(labels).toEqual(expect.arrayContaining(["System Prompt", "User Prompt", "温度"]));

    // 旧写法是 <Label hint="…">，说明直接铺在标题后面
    expect(container.textContent).not.toContain("设定模型的角色与行为约束");
    expect(container.textContent).not.toContain("越低越精确稳定");
    expect(container.textContent).not.toContain("点 {} 插入上游变量");
  });

  it("问号里保留原来的说明文案", async () => {
    await renderPanel({ provider: "qwen", model: "qwen-plus", temperature: 0.7 });
    const labels = [...container.querySelectorAll("span.cursor-help")].map((t) => (t.textContent ?? "").trim());
    const idx = labels.indexOf("温度");
    expect(idx).toBeGreaterThanOrEqual(0);
    await openTipAt(idx);
    expect(document.body.textContent).toContain("越低越精确稳定，越高越发散有创造性");
  });

  it("图片输入的「可选，最多 4 张」在分组标题的问号里，不在标题旁", async () => {
    await renderPanel({ provider: "qwen", model: "qwen-plus", images: ["a"] });
    // Section 的 tip 是纯图标按钮，与字段标题的 TipLabel 区分开
    expect(container.querySelector('[aria-label="图片输入说明"]')).not.toBeNull();
    expect(container.textContent).not.toContain("可选，最多 4 张");
  });

  it("图片地址说明不再提 base64 内联与 token 估算", async () => {
    await renderPanel({ provider: "qwen", model: "qwen-plus", images: ["a"] });
    expect(container.textContent).toContain("单张 ≤10MB");
    expect(container.textContent).not.toContain("base64 内联发送");
    expect(container.textContent).not.toContain("1~2k prompt tokens");
  });

  it("图片地址说明与「图片细节」之间有分隔线，两段文案不会挤成一句", async () => {
    await renderPanel({ provider: "qwen", model: "qwen-plus", images: ["a"] });
    const label = Array.from(container.querySelectorAll("span")).find(
      (el) => el.textContent === "图片细节",
    );
    expect(label).toBeTruthy();
    const block = label!.parentElement!;
    expect(block.className).toContain("border-t");
    expect(block.className).toContain("pt-3");
  });

  it("流式输出 / 输出给最终用户 的说明都收进标签后的问号，不再平铺在开关下面", async () => {
    await renderPanel({ provider: "qwen", model: "qwen-plus" });
    // SwitchRow 的 tip 是纯图标按钮（TipIcon），与字段标题的 TipLabel 分开
    expect(container.querySelector('[aria-label="流式输出说明"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="输出给最终用户说明"]')).not.toBeNull();

    // 旧写法是 <SwitchRow hint="…">，说明平铺在开关下面
    expect(container.textContent).not.toContain("与此开关无关");
    expect(container.textContent).not.toContain("否则一次性推送整段");
    expect(container.textContent).not.toContain("这个开关不起作用");
    expect(container.textContent).not.toContain("后端要一次性拿完整结果");
  });

  it("两个开关的说明文案原样保留在问号气泡里", async () => {
    await renderPanel({ provider: "qwen", model: "qwen-plus" });

    await openIconTip("流式输出说明");
    expect(document.body.textContent).toContain(
      "边生成边逐字返回。关闭后一次性返回完整文本；API 阻塞运行始终一次性返回，与此开关无关。"
    );

    await openIconTip("输出给最终用户说明");
    expect(document.body.textContent).toContain(
      "把生成内容实时推给最终用户。与「流式输出」同时开启才逐字，否则一次性推送整段。"
    );
  });
});
