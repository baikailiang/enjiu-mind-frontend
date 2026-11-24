/**
 * 音视频任务的 Markdown 里混着章节标题、时间轴表格等解析产物；
 * 阅读页只展示「转写正文」与「画面描述」两段，其余保留在原始 Markdown 里。
 */

export function extractTranscriptBody(markdown: string): string {
  const heading = markdown.match(/^##\s*(?:转写正文|语音转写)\s*$/m);
  let body = "";
  if (heading && heading.index !== undefined) {
    const rest = markdown.slice(heading.index + heading[0].length);
    const nextHeading = rest.search(/^##\s+/m);
    body = nextHeading >= 0 ? rest.slice(0, nextHeading) : rest;
  } else {
    const lines = markdown.split("\n");
    const start = lines.findIndex((line) => /^\[[0-9:.]+\]/.test(line));
    const slice = start >= 0 ? lines.slice(start) : lines;
    const next = slice.findIndex(
      (line, index) => index > 0 && line.startsWith("## "),
    );
    body = (next >= 0 ? slice.slice(0, next) : slice).join("\n");
  }
  return body.trim();
}

export function extractVisualDescriptions(markdown: string): string {
  const heading = markdown.match(/^##\s*画面描述\s*$/m);
  if (!heading || heading.index === undefined) return "";
  const rest = markdown.slice(heading.index + heading[0].length);
  const nextHeading = rest.search(/^##\s+/m);
  const section = nextHeading >= 0 ? rest.slice(0, nextHeading) : rest;
  const lines: string[] = [];
  for (const raw of section.split("\n")) {
    const line = raw.trim();
    if (!line.startsWith("|") || !line.endsWith("|")) continue;
    const cells = line.slice(1, -1).split("|").map((cell) => cell.trim());
    if (cells.length < 2) continue;
    const time = cells[0];
    if (time === "时间点" || /^:?-{2,}:?$/.test(time)) continue;
    const text = cells.slice(1).join("|").trim();
    if (text) lines.push(`[${time}] 画面：${text}`);
  }
  return lines.join("\n");
}

export function extractVideoBody(markdown: string): string {
  return [extractTranscriptBody(markdown), extractVisualDescriptions(markdown)]
    .filter(Boolean)
    .join("\n\n");
}