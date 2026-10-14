"use client";

/**
 * 代码节点的代码编辑器（CodeMirror 6）。
 *
 * 为什么不用 Monaco：Monaco 默认从 CDN 拉资源，内网 / 离线环境会直接白屏，
 * 体积也大一个量级。CodeMirror 全部走 npm 打包，跟着应用一起构建。
 *
 * 能力：按 `language` 切换高亮（Python / JavaScript）、行号、括号匹配、
 * 自动缩进、当前行高亮 —— 观感接近 VSCode，读长代码不再是一坨纯文本。
 */
import CodeMirror, { EditorView } from "@uiw/react-codemirror";
import { python } from "@codemirror/lang-python";
import { javascript } from "@codemirror/lang-javascript";
import { oneDark } from "@codemirror/theme-one-dark";

/**
 * 编辑器**固定用深色底**，不跟随站点主题。
 *
 * 代码用深色底 + 高对比高亮最好读，也是 VSCode / 各家在线 IDE 的默认选择；
 * 站点切到浅色时这块保持深色反而更醒目，不会和周围的米色面板糊在一起。
 * 底色用 `#1e1e1e`（VSCode 默认深色），比 oneDark 自带的 `#282c34` 更接近「黑」。
 */
const darkChrome = EditorView.theme(
  {
    "&": { fontSize: "14px", backgroundColor: "#1e1e1e" },
    "&.cm-focused": { outline: "none" },
    ".cm-content": {
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
      padding: "12px 0",
    },
    ".cm-gutters": { backgroundColor: "#1e1e1e", border: "none", color: "#6b7280" },
    ".cm-activeLine": { backgroundColor: "rgba(255, 255, 255, 0.06)" },
    ".cm-activeLineGutter": { backgroundColor: "rgba(255, 255, 255, 0.06)" },
    ".cm-scroller": { lineHeight: "1.7" },
  },
  { dark: true },
);

export default function CodeEditor({
  value,
  onChange,
  language,
  minHeight = "160px",
  maxHeight = "420px",
}: {
  value: string;
  onChange: (v: string) => void;
  language: "python3" | "javascript";
  minHeight?: string;
  maxHeight?: string;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-700 bg-[#1e1e1e] transition focus-within:border-brand-400 focus-within:ring-2 focus-within:ring-brand-400/30">
      <CodeMirror
        value={value}
        onChange={onChange}
        minHeight={minHeight}
        maxHeight={maxHeight}
        theme={oneDark}
        extensions={[
          language === "javascript" ? javascript() : python(),
          EditorView.lineWrapping,
          darkChrome,
        ]}
        basicSetup={{
          lineNumbers: true,
          foldGutter: false,
          highlightActiveLine: true,
          highlightActiveLineGutter: true,
          bracketMatching: true,
          closeBrackets: true,
          indentOnInput: true,
          // 关掉内置补全：面板里已有「变量选择器」，两套弹层同时冒出来会互相打架
          autocompletion: false,
          tabSize: 4,
        }}
        placeholder={
          language === "javascript"
            ? "function main(variables) {\n  return { result: 1 };\n}"
            : 'def main(variables):\n    return {"result": 1}'
        }
      />
    </div>
  );
}
