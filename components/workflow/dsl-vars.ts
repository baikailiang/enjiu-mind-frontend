/**
 * 节点输出变量 schema（前端镜像后端 dsl.py 的 node_output_schema）。
 * 变量选择器据此展示每个上游节点可引用的输出。
 */
import type { WorkflowNodeType } from "@/types/workflow";

export function nodeOutputVariables(type: WorkflowNodeType, data: Record<string, unknown>): { name: string; type: string; description?: string }[] {
  switch (type) {
    case "start": {
      const vars = (data.variables as { name: string; type?: string; description?: string }[]) || [];
      return vars.filter((v) => v.name).map((v) => ({ name: v.name, type: v.type || "string", description: v.description }));
    }
    case "llm":
      return [
        { name: "text", type: "string", description: "模型输出文本" },
        { name: "model", type: "string", description: "实际使用的模型" },
        { name: "finish_reason", type: "string", description: "结束原因" },
        { name: "usage", type: "object", description: "Token 用量" },
      ];
    case "code": {
      const outs = (data.outputs as { name: string; type?: string; description?: string }[]) || [];
      return outs.filter((o) => o.name).map((o) => ({ name: o.name, type: o.type || "string", description: o.description }));
    }
    case "http_request":
      return [
        { name: "status_code", type: "number", description: "HTTP 状态码" },
        { name: "body", type: "string", description: "响应体原文" },
        { name: "json", type: "object", description: "响应 JSON（可解析时）" },
        { name: "headers", type: "object", description: "响应头" },
      ];
    case "variable_aggregator":
      return [{ name: "output", type: "any", description: "聚合命中的变量值" }];
    case "knowledge_retrieval":
      return [
        { name: "results", type: "object", description: "命中列表 [{text, score, filename, ...}]" },
        { name: "count", type: "number", description: "命中条数" },
        { name: "context", type: "string", description: "拼接后的引用上下文" },
      ];
    case "iteration":
      return [
        { name: "results", type: "object", description: "每项子图输出组成的数组" },
        { name: "count", type: "number", description: "迭代项数" },
        { name: "error_count", type: "number", description: "失败项数（skip 策略）" },
      ];
    case "question_classifier":
      return [
        { name: "category", type: "string", description: "命中的分类名称" },
        { name: "category_id", type: "string", description: "命中的分类 ID" },
      ];
    case "parameter_extractor": {
      // 按 fields 平铺(与执行器实际写进黑板的输出键一致)。旧版返回字面量 "*",
      // 选择器插出的 {{#node.*#}} 运行时必然 VARIABLE_NOT_FOUND
      const fields = (data.fields as { name: string; type?: string; description?: string }[]) || [];
      return fields.filter((f) => f.name).map((f) => ({ name: f.name, type: f.type || "string", description: f.description }));
    }
    case "variable_assigner":
      return [{ name: "value", type: "any", description: "赋值后的最新值" }];
    case "document_extractor":
      return [
        { name: "text", type: "string", description: "提取的纯文本" },
        { name: "char_count", type: "number", description: "文本长度" },
        { name: "file_type", type: "string", description: "文件扩展名" },
      ];
    case "list_operator":
      return [
        { name: "items", type: "object", description: "处理后的列表" },
        { name: "count", type: "number", description: "条数" },
      ];
    case "tool_call": {
      const source = String(data.source || "");
      if (source === "mcp" || source === "skill") {
        return [
          { name: "text", type: "string", description: "调用结果文本" },
          { name: "structured", type: "object", description: "结构化结果（MCP；技能为空）" },
          { name: "raw", type: "object", description: "原始返回" },
          { name: "source", type: "string", description: "来源：mcp / skill" },
          { name: "name", type: "string", description: "工具名或技能名" },
        ];
      }
      return [
        { name: "status_code", type: "number", description: "HTTP 状态码" },
        { name: "data", type: "any", description: "按 response_key 提取的数据" },
        { name: "body", type: "string", description: "响应体原文" },
        { name: "headers", type: "object", description: "响应头" },
      ];
    }
    case "answer":
      return [{ name: "answer", type: "string", description: "回复文本" }];
    case "template":
      return [{ name: "output", type: "string", description: "模板渲染结果" }];
    default:
      return [];
  }
}
