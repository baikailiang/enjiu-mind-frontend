/**
 * 产物输出的**分流协议**（前后端约定）。
 *
 * 大模型一次只产出一份产物，用不同的包裹方式区分类型，前端据此选渲染器：
 *
 * | 产物 | 包裹方式 | 渲染器 |
 * |---|---|---|
 * | 知识图解 | ```` ```svg … ``` ```` 代码块，块内是原生 SVG | SvgDiagramView（消毒后直渲染） |
 * | 知识图解（历史存量） | ```` ```mermaid … ``` ```` 代码块 | Mermaid（flowchart） |
 * | 思维导图 | `<mindmap> … </mindmap>` 标签，内容是 Markdown 层次大纲 | Markmap |
 * | 知识总结 | 不加包裹，本身就是 Markdown | ReactMarkdown |
 *
 * 下面这些函数是给**流式增量**用的：流到一半时闭合标记必然还没出现，
 * 所以解析必须容忍「有开头、没结尾」。
 *
 * 注意：**生成完成后不要再用这些函数** —— 后端落库前已经清洗过，
 * 存的是纯正文（没有包裹标记），再抽一次会抽出空字符串。
 */

/** 从流式增量里取出 `<mindmap>` 里的 Markdown 大纲；标签还没出现时返回空串 */
export function extractMindmap(stream: string): string {
  const open = stream.indexOf("<mindmap>");
  if (open === -1) return "";
  const body = stream.slice(open + "<mindmap>".length);
  const close = body.indexOf("</mindmap>");
  // Tab 会让 Markdown 列表的层级错乱，统一换成两个空格。
  // 只 trim 整串首尾 —— 行内的缩进是层级，一个都不能动。
  return (close === -1 ? body : body.slice(0, close)).replace(/\t/g, "  ").trim();
}

/** 从流式增量里取出 ```mermaid 块里的源码；围栏还没出现时返回空串 */
export function extractMermaid(stream: string): string {
  const open = stream.indexOf("```mermaid");
  if (open === -1) return "";
  const body = stream.slice(open + "```mermaid".length).replace(/^[ \t]*\r?\n?/, "");
  const close = body.indexOf("```");
  return (close === -1 ? body : body.slice(0, close)).trimEnd();
}

/**
 * 从流式增量里取出 ```svg 块里的源码；围栏还没出现时返回空串。
 *
 * 与 extractMermaid 同一套约定（新的图解协议）。单独再认一层裸 `<svg` 开头：
 * 模型偶尔会忘了围栏直接吐 SVG，宁可多接住一次，也别让用户看到空页签。
 */
export function extractSvg(stream: string): string {
  const open = stream.indexOf("```svg");
  if (open !== -1) {
    const body = stream.slice(open + "```svg".length).replace(/^[ \t]*\r?\n?/, "");
    const close = body.indexOf("```");
    return (close === -1 ? body : body.slice(0, close)).trimEnd();
  }
  const bare = stream.indexOf("<svg");
  if (bare !== -1) {
    const body = stream.slice(bare);
    const close = body.indexOf("</svg>");
    return close === -1 ? body : body.slice(0, close + "</svg>".length);
  }
  return "";
}

/**
 * 一段图解内容（可能是流式增量里的抽取结果，也可能是落库的最终正文）
 * 用的是哪种协议：svg 直渲染，mermaid 走老渲染器。历史存量都是 mermaid。
 */
export function isSvgDiagram(content: string): boolean {
  const head = content.slice(0, 200).trimStart().toLowerCase();
  return head.startsWith("<svg") || head.startsWith("<?xml");
}

/**
 * 流式正文是否已经收完（协议规定的闭合标记出现了）。
 *
 * 为什么需要它：模型经常在闭合标记之后**继续唠叨几句**（「以上是思维导图，
 * 涵盖了……」）—— 那部分被上面两个抽取函数直接忽略，所以**画面早就完整了**，
 * 但流还没结束。如果只看「流有没有结束」来决定收不收加载态，用户就会遇到
 * 「图都画完了还在转圈，等半天才变成最终态，而且最终态和刚才一模一样」。
 *
 * 闭合标记一出现就说明正文完整，可以立刻把加载态收掉 —— 后面那几句本来也不渲染。
 *
 * 知识总结没有闭合标记（它本身就是 Markdown），所以永远返回 false：
 * 它的内容一直在长，没有「提前完整」这回事。
 */
export function isStreamComplete(stream: string, kind: string): boolean {
  if (kind === "mindmap") {
    return stream.includes("</mindmap>");
  }
  if (kind === "diagram") {
    // 新协议（```svg）与历史协议（```mermaid）任一闭合即完整
    if (stream.includes("</svg>")) return true;
    const open = stream.indexOf("```mermaid");
    if (open === -1) return false;
    // 开头围栏之后还有没有另一个 ``` —— 有就说明块已经闭合
    return stream.indexOf("```", open + "```mermaid".length) !== -1;
  }
  return false;
}
