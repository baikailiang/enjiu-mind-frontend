/**
 * 保存失败提示的文案映射测试。
 *
 * 用户反馈原文：「保存失败 / 图 DSL 校验失败：工作流必须恰好有 1 个开始节点，当前 2 个」
 * —— 内部术语 + 只说哪里错不说怎么改，所以这里把「翻译成人话」的规则钉死。
 */
import { describe, expect, it } from "vitest";

import { describeWorkflowError } from "@/components/workflow/error-message";

describe("describeWorkflowError", () => {
  it("把用户实际遇到的那条翻译成人话", () => {
    const r = describeWorkflowError("图 DSL 校验失败：工作流必须恰好有 1 个开始节点，当前 2 个");

    expect(r.title).toBe("开始节点有 2 个，只能保留 1 个");
    expect(r.detail).toBe("画布上有 2 个开始节点");
    expect(r.hint).toContain("多余的请删掉");
    // 不能把内部术语再漏给用户
    expect(JSON.stringify(r)).not.toContain("DSL");
  });

  it("一个开始节点都没有时，说法不同", () => {
    const r = describeWorkflowError("图 DSL 校验失败：工作流必须恰好有 1 个开始节点，当前 0 个");

    expect(r.title).toBe("缺少开始节点");
    expect(r.hint).toContain("拖一个");
  });

  it("节点配置类错误能带出节点 ID，供界面做「定位」", () => {
    const r = describeWorkflowError("图 DSL 校验失败：LLM 节点 llm_1 未配置模型");

    expect(r.title).toBe("LLM 节点还没选模型");
    expect(r.nodeId).toBe("llm_1");
    expect(r.hint).toContain("双击");
  });

  it("HTTP / 知识库 / 模板 / 迭代 等节点配置错误都有对应文案", () => {
    expect(describeWorkflowError("HTTP 节点 http_1 未配置 URL").nodeId).toBe("http_1");
    expect(describeWorkflowError("知识库检索节点 kb_1 未选择知识库").title).toContain("知识库");
    expect(describeWorkflowError("模板转换节点 tpl_1 缺少 template 配置").title).toContain("模板");
    expect(describeWorkflowError("迭代节点 iter_1 缺少 items 输入配置").title).toContain("迭代");
  });

  it("结构类错误：重复 ID / 循环依赖 / 悬空连线", () => {
    expect(describeWorkflowError("图 DSL 校验失败：节点 ID 重复：llm_1").detail).toBe("重复的 ID：llm_1");
    expect(describeWorkflowError("图 DSL 校验失败：图中存在循环依赖：a -> b -> a").title).toBe("连线形成了环");
    expect(describeWorkflowError("边 e1 引用了不存在的节点：a -> b").detail).toBe("a → b");
  });

  it("开始/结束节点的连线方向限制有专门文案", () => {
    expect(describeWorkflowError("开始节点 start_1 不能作为连线的目标").nodeId).toBe("start_1");
    expect(describeWorkflowError("结束节点 end_1 不能作为连线的源").title).toContain("结束节点");
  });

  it("认不出来的错误走兜底：剥掉前缀、原文照实展示、不编造解释", () => {
    const r = describeWorkflowError("图 DSL 校验失败：某个我们没见过的校验问题");

    expect(r.title).toBe("保存失败");
    expect(r.detail).toBe("某个我们没见过的校验问题");
    expect(r.nodeId).toBeUndefined();
  });

  it("兜底标题跟随上下文（发布失败不该写成保存失败）", () => {
    const r = describeWorkflowError("图 DSL 校验失败：某个没见过的校验问题", "发布失败");

    expect(r.title).toBe("发布失败");
    expect(r.detail).toBe("某个没见过的校验问题");
  });

  it("空消息不炸", () => {
    expect(describeWorkflowError("").title).toBe("保存失败");
    expect(describeWorkflowError(undefined as unknown as string).title).toBe("保存失败");
  });

  it("前端校验的措辞也能识别", () => {
    expect(describeWorkflowError("开始节点最多只能有一个").title).toContain("只能保留 1 个");
    expect(describeWorkflowError("画布为空，请先添加节点").title).toContain("空");
    expect(describeWorkflowError("存在循环依赖，请检查连线").title).toBe("连线形成了环");
  });
});
