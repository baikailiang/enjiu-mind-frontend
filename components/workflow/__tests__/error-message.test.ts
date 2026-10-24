/**
 * 保存失败提示的文案映射测试。
 *
 * 用户反馈原文：「保存失败 / 图 DSL 校验失败：工作流必须恰好有 1 个开始节点，当前 2 个」
 * —— 内部术语 + 只说哪里错不说怎么改，所以这里把「翻译成人话」的规则钉死。
 */
import { describe, expect, it } from "vitest";

import { describeWorkflowError, errorCodeLabel } from "@/components/workflow/error-message";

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
    expect(r.hint).toContain("单击");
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

  // ---- 网络层：原文最没用、最需要翻译的一类 ----
  // 用户反馈：「只报错 Failed to fetch，这报错内容是什么意思？看见这个也没法知道要怎么调整」
  describe("网络层失败", () => {
    it("裸的 Failed to fetch 也要说清是什么、怎么查", () => {
      const r = describeWorkflowError("Failed to fetch");

      expect(r.title).toBe("没能连上服务器");
      // 必须解释这句话的含义，而不是把英文原样丢回去
      expect(r.detail).toContain("没有拿到任何响应");
      // 兜底那句「按上面的提示调整」在这里毫无意义，不能出现
      expect(r.hint).not.toContain("按上面的提示调整");
      expect(r.hint).toContain("确认后端服务在运行");
      // 要让用户知道这不是自己配置错了
      expect(r.hint).toContain("不是工作流配置的问题");
    });

    it("带地址时把方法、地址和探活地址都点出来", () => {
      const r = describeWorkflowError(
        "网络连接失败：PATCH http://localhost:8000/api/v1/workflows/23 没有拿到任何响应（浏览器原始报错：Failed to fetch）"
      );

      expect(r.detail).toContain("PATCH http://localhost:8000/api/v1/workflows/23");
      expect(r.hint).toContain("http://localhost:8000/docs");
    });

    it("各浏览器/封装层的不同措辞都认得", () => {
      for (const raw of ["NetworkError when attempting to fetch resource.", "Load failed", "fetch failed"]) {
        expect(describeWorkflowError(raw).title).toBe("没能连上服务器");
      }
    });

    it("超时单独一条，和连不上区分开", () => {
      expect(describeWorkflowError("请求超时").title).toBe("请求超时了");
      expect(describeWorkflowError("connect ETIMEDOUT").title).toBe("请求超时了");
    });
  });

  // ---- 响应不是 JSON 时前端只剩状态码，也得翻成人话 ----
  describe("HTTP 状态码", () => {
    it("5xx 明确告诉用户不是自己的配置问题", () => {
      const r = describeWorkflowError("请求失败 (500)");
      expect(r.title).toBe("服务端出错了");
      expect(r.detail).toContain("不是你的配置问题");
    });

    it("403 / 404 / 409 各有可执行的说法", () => {
      expect(describeWorkflowError("请求失败 (403)").title).toContain("没有权限");
      expect(describeWorkflowError("请求失败 (404)").title).toContain("找不到");
      expect(describeWorkflowError("请求失败 (409)").title).toContain("冲突");
    });

    it("节点调外部接口失败时，不能被说成「我们的服务端出错」", () => {
      // 后端 HTTP 节点执行失败的原文，冒号是全角、也没有状态码括号
      const r = describeWorkflowError("HTTP 请求失败：Connection refused");
      expect(r.title).not.toBe("服务端出错了");
    });
  });
});

describe("errorCodeLabel", () => {
  it("能力调用与技能包的新错误码都有人话标题", () => {
    expect(errorCodeLabel("TOOL_RESPONSE_PARSE_ERROR")).toBe("能力返回的内容无法解析");
    expect(errorCodeLabel("TOOL_TIMEOUT_ERROR")).toBe("能力调用超时");
    expect(errorCodeLabel("SKILL_AGENT_MAX_STEPS")).toBe("智能体多轮调用轮次用尽");
    expect(errorCodeLabel("LLM_EMPTY_RESPONSE")).toBe("模型没有返回内容");
    expect(errorCodeLabel("NODE_TIMEOUT")).toBe("节点执行超时");
  });

  it("大小写/空白宽容，未知码返回 null 由界面退回显示原码", () => {
    expect(errorCodeLabel("  tool_auth_failed ")).toBe("能力调用鉴权失败");
    expect(errorCodeLabel("SOMETHING_NEW")).toBeNull();
    expect(errorCodeLabel(null)).toBeNull();
    expect(errorCodeLabel("")).toBeNull();
  });
});
