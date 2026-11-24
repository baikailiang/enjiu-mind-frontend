"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Maximize2, Minus, Plus } from "lucide-react";
import type {
  EdgeData,
  FitViewOptions,
  Graph as G6Graph,
  GraphData,
  IElementDragEvent,
  IElementEvent,
  NodeData,
} from "@antv/g6";
import type {
  GraphView,
  GraphViewEdge,
  GraphViewItem,
} from "@/components/knowledge/graph-layout";
import { cn } from "@/lib/utils";

/**
 * 知识图谱画布：布局坐标仍由 `graph-layout.ts` 计算，这里只负责把它画好。
 *
 * 视觉分工：
 * - 层带 / 列头用低对比虚线底框，先铺底再画点线，读图时先看到「层」再看到「关系」；
 * - 实体按类别着色，圆节点用于「关联」，胶囊用于「分层 / 平铺」，簇用圆 + 数量徽标；
 * - 连线按关系类型取色，虚线区分对标 / 先修，平行关系沿相反方向弯开，避免叠线；
 * - 悬停 / 选中只做明暗与光晕，不改变布局，画面不会跳。
 */

const CATEGORY_TONES: Record<
  string,
  { accent: string; fill: string; fillDark: string; text: string; textDark: string }
> = {
  ProgramMajor: {
    accent: "#1f6fb2",
    fill: "#dbe8f6",
    fillDark: "#1b3348",
    text: "#123c5f",
    textDark: "#d6e7f7",
  },
  CourseInstance: {
    accent: "#0e9488",
    fill: "#d7f2ee",
    fillDark: "#102f2c",
    text: "#0b5f57",
    textDark: "#cfece7",
  },
  KnowledgePoint: {
    accent: "#7c5cd6",
    fill: "#e8e2fb",
    fillDark: "#241f3d",
    text: "#40288f",
    textDark: "#e0d8fb",
  },
  PracticumProject: {
    accent: "#e08a1e",
    fill: "#fdeccd",
    fillDark: "#2e2415",
    text: "#6f4305",
    textDark: "#f6e3c2",
  },
  ToolTechnology: {
    accent: "#d64570",
    fill: "#fbe0e8",
    fillDark: "#2f1820",
    text: "#8a2440",
    textDark: "#f7dbe3",
  },
  IndustrySkillConcept: {
    accent: "#3fa34d",
    fill: "#dcf3e0",
    fillDark: "#132b17",
    text: "#1f5f2a",
    textDark: "#d4f0d9",
  },
  IndustryStandard: {
    accent: "#8d6e63",
    fill: "#efe8e4",
    fillDark: "#2a2320",
    text: "#5a4038",
    textDark: "#e7ddd7",
  },
  RequiredSkill: {
    accent: "#4f46e5",
    fill: "#e4e2fb",
    fillDark: "#1d1b3d",
    text: "#322a9e",
    textDark: "#dcd9fb",
  },
  JobRole: {
    accent: "#0284c7",
    fill: "#dceefb",
    fillDark: "#10283a",
    text: "#0a5680",
    textDark: "#d3e8f7",
  },
  Student: {
    accent: "#65a30d",
    fill: "#ecf7d4",
    fillDark: "#1e2a11",
    text: "#446b08",
    textDark: "#e3f2c9",
  },
  CompetencyBaseline: {
    accent: "#a21caf",
    fill: "#f8e1f7",
    fillDark: "#2c142e",
    text: "#731880",
    textDark: "#f3d9f4",
  },
};

const FALLBACK_TONE = {
  accent: "#64748b",
  fill: "#eef2f7",
  fillDark: "#1f2937",
  text: "#334155",
  textDark: "#e2e8f0",
};

function toneOf(label: string) {
  return CATEGORY_TONES[label] ?? FALLBACK_TONE;
}

/** G6 的文本不截断，先在 JS 里量个大概宽度折行，避免文字跑出节点 */
const CJK = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/;
function glyphWidth(ch: string, fontSize: number): number {
  if (CJK.test(ch)) return fontSize;
  if (ch === " ") return fontSize * 0.32;
  return fontSize * 0.58;
}
function textWidth(text: string, fontSize: number): number {
  let width = 0;
  for (const ch of text) width += glyphWidth(ch, fontSize);
  return width;
}
function wrapLabel(
  text: string,
  maxWidth: number,
  fontSize: number,
  maxLines: number
): string {
  const value = text || "";
  if (!value) return "";
  if (textWidth(value, fontSize) <= maxWidth) return value;
  const lines: string[] = [];
  let line = "";
  let width = 0;
  for (const ch of value) {
    const w = glyphWidth(ch, fontSize);
    if (width + w <= maxWidth || !line) {
      line += ch;
      width += w;
      continue;
    }
    if (lines.length === maxLines - 1) {
      let last = line;
      while (last && textWidth(`${last}…`, fontSize) > maxWidth) {
        last = last.slice(0, -1);
      }
      lines.push(`${last}…`);
      return lines.join("\n");
    }
    lines.push(line);
    line = ch;
    width = w;
  }
  if (line) lines.push(line);
  return lines.join("\n");
}

interface TipInfo {
  name: string;
  meta: string;
  accent: string;
}

interface BuildDataParams {
  view: GraphView;
  isDark: boolean;
  showEdgeLabels: boolean;
  categoryLabel: (label: string) => string;
  relationLabel: (type: string) => string;
  relationColor: (type: string) => string;
  relationDash: (type: string) => string | undefined;
}

function buildGraphData({
  view,
  isDark,
  showEdgeLabels,
  categoryLabel,
  relationLabel,
  relationColor,
  relationDash,
}: BuildDataParams): { data: GraphData; tips: Map<string, TipInfo> } {
  const nodes: NodeData[] = [];
  const tips = new Map<string, TipInfo>();

  view.bands.forEach((band) => {
    nodes.push({
      id: band.id,
      type: "rect",
      style: {
        x: band.x,
        y: band.y,
        size: [band.width, band.height],
        radius: 18,
        fill: isDark ? "rgba(255,255,255,0.024)" : "rgba(248,250,252,0.66)",
        stroke: isDark ? "rgba(148,163,184,0.14)" : "rgba(148,163,184,0.3)",
        lineWidth: 1,
        lineDash: [6, 6],
        zIndex: 0,
        pointerEvents: "none",
        cursor: "default",
        label: true,
        labelText: band.text,
        // center + 显式 textAlign/Baseline：把标题压在框内左上角
        labelPlacement: "center",
        labelOffsetX: -band.width / 2 + 14,
        labelOffsetY: -band.height / 2 + 8,
        labelTextAlign: "left",
        labelTextBaseline: "top",
        labelFontSize: 11,
        labelFontWeight: 600,
        labelFill: isDark ? "#a8a29e" : "#64748b",
        // 给标题垫一层底色：层带里挤满节点时，标题仍然读得清
        labelBackground: true,
        labelBackgroundFill: isDark ? "#1c1917" : "#ffffff",
        labelBackgroundOpacity: 0.82,
        labelBackgroundRadius: 6,
        labelBackgroundLineWidth: 0,
        labelPadding: [2, 7],
      },
    });
  });

  view.items.forEach((item: GraphViewItem) => {
    const tone = toneOf(item.label);
    const isCircle = item.kind === "cluster" || view.mode === "focus";
    const isFocused = item.kind === "entity" && Boolean(item.focused);
    const fontSize = isCircle ? (item.width >= 58 ? 11 : 10) : 11;
    // 关联视图的圆直径随连边数变化：稍大的圆给三行，长实体名不至于被截断
    const maxLines = isCircle
      ? item.kind === "cluster"
        ? 2
        : item.width >= 50
          ? 3
          : 2
      : 1;
    const labelText =
      item.kind === "cluster"
        ? wrapLabel(categoryLabel(item.label), item.width - 10, 11, 1)
        : wrapLabel(
            item.name,
            isCircle ? item.width - 12 : item.width - 20,
            fontSize,
            maxLines
          );

    const style: NonNullable<NodeData["style"]> = {
      x: item.x,
      y: item.y,
      size: isCircle ? item.width : [item.width, item.height],
      fill: isDark ? tone.fillDark : tone.fill,
      stroke: tone.accent,
      lineWidth: isFocused ? 2.4 : item.kind === "cluster" ? 2 : 1.6,
      zIndex: 2,
      cursor: "pointer",
      shadowColor: isDark ? undefined : "rgba(15,23,42,0.16)",
      shadowBlur: isDark ? 0 : isFocused ? 14 : 8,
      shadowOffsetY: isDark ? 0 : 2,
      label: true,
      labelText,
      labelPlacement: "center",
      labelTextAlign: "center",
      labelTextBaseline: "middle",
      labelFontSize: fontSize,
      labelFontWeight: item.kind === "cluster" ? 600 : 500,
      labelLineHeight: fontSize + 3,
      labelWordWrap: false,
      labelPadding: 0,
      labelBackground: false,
      labelFill: isDark ? tone.textDark : tone.text,
      halo: isFocused,
      haloStroke: tone.accent,
      haloLineWidth: isFocused ? 7 : 0,
      haloStrokeOpacity: isFocused ? 0.34 : 0,
      haloLineDash: isFocused ? [6, 5] : undefined,
    };

    if (!isCircle) {
      style.radius = 10;
    }

    if (item.kind === "cluster") {
      style.badges = [
        {
          text: String(item.count),
          placement: "right-top",
          offsetX: 4,
          offsetY: -2,
          fill: "#ffffff",
          fontSize: 10,
          fontWeight: 600,
          padding: [2, 5],
          backgroundFill: tone.accent,
          backgroundOpacity: 1,
          backgroundRadius: 9,
          backgroundLineWidth: 0,
        },
      ];
      nodes.push({ id: item.id, type: "circle", style });
      tips.set(item.id, {
        name: `${categoryLabel(item.label)} · ${item.count} 个实体`,
        meta: "点击展开该类实体",
        accent: tone.accent,
      });
      return;
    }

    tips.set(item.id, {
      name: item.name,
      meta: `${categoryLabel(item.label)} · ${item.degree} 条关联`,
      accent: tone.accent,
    });
    nodes.push({ id: item.id, type: isCircle ? "circle" : "rect", style });
  });

  // 同一对节点之间的多条关系：按「相对最小编号节点的方向」分配正负车道，
  // 让每条线各走一边，而不是全部叠成一条。
  const pairGroups = new Map<string, GraphViewEdge[]>();
  view.edges.forEach((edge) => {
    const key = [edge.source, edge.target].sort().join("\u0000");
    const group = pairGroups.get(key);
    if (group) group.push(edge);
    else pairGroups.set(key, [edge]);
  });
  const curveOffsets = new Map<string, number>();
  pairGroups.forEach((group) => {
    if (group.length === 1) {
      curveOffsets.set(group[0].id, 0);
      return;
    }
    group.forEach((edge, index) => {
      const [min] = [edge.source, edge.target].sort();
      const orientation = edge.source === min ? 1 : -1;
      const lane = index % 2 === 0 ? index / 2 + 1 : -(index + 1) / 2;
      curveOffsets.set(edge.id, Math.max(-4, Math.min(4, lane)) * 20 * orientation);
    });
  });

  const edges: EdgeData[] = view.edges.map((edge) => {
    const stroke = relationColor(edge.type);
    const dash = relationDash(edge.type);
    const text = [
      relationLabel(edge.type),
      edge.count > 1 ? `×${edge.count}` : "",
      edge.similarity != null ? String(edge.similarity) : "",
    ]
      .filter(Boolean)
      .join(" ");

    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      type: "quadratic",
      states: showEdgeLabels ? [] : ["labels-off"],
      style: {
        curveOffset: curveOffsets.get(edge.id) ?? 0,
        stroke,
        lineWidth:
          edge.count > 1 ? Math.min(6.5, 1.6 + Math.sqrt(edge.count) * 1.3) : 1.4,
        lineDash: dash ? dash.split(/\s+/).map(Number) : undefined,
        opacity: 0.88,
        zIndex: 1,
        pointerEvents: "none",
        endArrow: true,
        endArrowType: "triangle",
        endArrowSize: 7,
        endArrowFill: stroke,
        endArrowStroke: stroke,
        endArrowLineWidth: 0,
        endArrowOpacity: 1,
        label: true,
        labelText: text,
        labelPlacement: "center",
        labelOffsetY: -1,
        labelTextAlign: "center",
        labelTextBaseline: "middle",
        labelFontSize: 9.5,
        labelFontWeight: 500,
        labelFill: isDark ? "#d6d3d1" : "#475569",
        labelBackground: true,
        labelBackgroundFill: isDark ? "#1c1917" : "#ffffff",
        labelBackgroundOpacity: 0.92,
        labelBackgroundRadius: 5,
        labelBackgroundLineWidth: 0,
        labelPadding: [2, 5],
        labelAutoRotate: false,
      },
    };
  });

  return { data: { nodes, edges }, tips };
}

/** 某个元素集合下的状态表：明暗 / 光晕 / 关系标签开关都在这里决定 */
interface StateInput {
  view: GraphView;
  hovered: string | null;
  selected: string | null;
  dimFocusId: string | null;
  adjacency: ReadonlyMap<string, { refs: Set<string>; edges: Set<string> }>;
  showEdgeLabels: boolean;
}

function applyStates(graph: G6Graph, input: StateInput) {
  const near = input.dimFocusId ? input.adjacency.get(input.dimFocusId) : undefined;
  const states: Record<string, string[]> = {};

  input.view.items.forEach((item) => {
    const list: string[] = [];
    if (near) {
      if (near.refs.has(item.id)) list.push("active");
      else list.push("dim");
    }
    if (input.view.mode !== "focus" && input.selected === item.id) {
      list.push("selected");
    }
    if (input.hovered === item.id) list.push("hover");
    states[item.id] = list;
  });

  input.view.edges.forEach((edge) => {
    const list: string[] = [];
    if (!input.showEdgeLabels) list.push("labels-off");
    if (near) {
      if (near.edges.has(edge.id)) list.push("active");
      else list.push("dim");
    }
    states[edge.id] = list;
  });

  try {
    graph.setElementState(states, false).catch(() => {
      // 数据切换途中元素可能已被移除，状态更新失败可以忽略
    });
  } catch {
    // 首帧元素尚未建立时同样忽略
  }
}

function isBandId(id: string | undefined | null): boolean {
  return Boolean(id && id.startsWith("band-"));
}

export interface KgG6CanvasProps {
  view: GraphView;
  fitKey: string;
  zoom: number;
  showEdgeLabels: boolean;
  hovered: string | null;
  selected: string | null;
  dimFocusId: string | null;
  adjacency: ReadonlyMap<string, { refs: Set<string>; edges: Set<string> }>;
  categoryLabel: (label: string) => string;
  relationLabel: (type: string) => string;
  relationColor: (type: string) => string;
  relationDash: (type: string) => string | undefined;
  onHoverChange: (id: string | null) => void;
  onNodeClick: (id: string) => void;
  onCanvasClick: () => void;
  onZoomChange: (zoom: number) => void;
  className?: string;
}

export function KgG6Canvas(props: KgG6CanvasProps) {
  const {
    view,
    fitKey,
    showEdgeLabels,
    hovered,
    selected,
    dimFocusId,
    adjacency,
    className,
  } = props;
  const containerRef = useRef<HTMLDivElement>(null);
  const graphRef = useRef<G6Graph | null>(null);
  const propsRef = useRef(props);
  const tipsRef = useRef<Map<string, TipInfo>>(new Map());
  const lastFitKeyRef = useRef<string | null>(null);
  const lastZoomRef = useRef(1);
  const [graphVersion, setGraphVersion] = useState(0);
  const [initError, setInitError] = useState(false);
  const [isDark, setIsDark] = useState(
    () =>
      typeof document !== "undefined" &&
      document.documentElement.classList.contains("dark")
  );

  propsRef.current = props;

  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setIsDark(root.classList.contains("dark"));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    let graph: G6Graph | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let raf = 0;
    const container = containerRef.current;
    if (!container) return;

    (async () => {
      try {
        const { Graph } = await import("@antv/g6");
        if (cancelled) return;

        const width = Math.max(1, container.clientWidth);
        const height = Math.max(1, container.clientHeight);

        graph = new Graph({
          container,
          width,
          height,
          padding: 56,
          theme: isDark ? "dark" : "light",
          zoomRange: [0.05, 2.5],
          animation: false,
          node: {
            state: {
              dim: {
                opacity: 0.16,
                labelOpacity: 0.16,
                badgeOpacity: 0.18,
                halo: false,
              },
              active: {
                opacity: 1,
                labelOpacity: 1,
                badgeOpacity: 1,
              },
              hover: {
                opacity: 1,
                labelOpacity: 1,
                halo: true,
                haloLineWidth: 10,
                haloStrokeOpacity: 0.24,
              },
              selected: {
                opacity: 1,
                labelOpacity: 1,
                halo: true,
                haloLineWidth: 9,
                haloStrokeOpacity: 0.52,
                haloLineDash: [4, 4],
              },
            },
          },
          edge: {
            type: "quadratic",
            state: {
              "labels-off": { label: false },
              active: {
                opacity: 1,
                label: true,
                labelOpacity: 1,
                endArrowOpacity: 1,
              },
              dim: {
                opacity: 0.07,
                label: false,
                endArrowOpacity: 0.1,
              },
            },
          },
          behaviors: [
            "drag-canvas",
            { type: "zoom-canvas", key: "zoom-canvas", sensitivity: 0.85 },
            {
              type: "drag-element",
              key: "drag-element",
              hideEdge: "none",
              enable: (event: IElementDragEvent) =>
                !isBandId(String(event.target.id ?? "")),
            },
          ],
          plugins: [
            {
              type: "grid-line",
              key: "grid-line",
              size: 24,
              stroke: isDark ? "rgba(255,255,255,0.045)" : "rgba(15,23,42,0.05)",
              border: false,
              follow: true,
            },
            {
              type: "minimap",
              key: "minimap",
              size: [168, 112],
              position: "right-bottom",
              padding: 10,
              delay: 80,
              filter: (id: string) => !isBandId(id),
              containerStyle: {
                borderRadius: "10px",
                border: `1px solid ${
                  isDark ? "rgba(255,255,255,0.12)" : "rgba(148,163,184,0.3)"
                }`,
                background: isDark
                  ? "rgba(28,25,23,0.88)"
                  : "rgba(255,255,255,0.92)",
                boxShadow: isDark
                  ? "0 10px 26px rgba(0,0,0,0.35)"
                  : "0 10px 26px rgba(15,23,42,0.1)",
                overflow: "hidden",
              },
              maskStyle: {
                border: `1px solid ${
                  isDark ? "rgba(148,163,184,0.6)" : "rgba(100,116,139,0.55)"
                }`,
                background: isDark
                  ? "rgba(148,163,184,0.12)"
                  : "rgba(100,116,139,0.1)",
                borderRadius: "4px",
              },
            },
            {
              type: "tooltip",
              key: "tooltip",
              trigger: "hover",
              enable: (event: IElementEvent) =>
                event.targetType === "node" &&
                !isBandId(String(event.target.id ?? "")),
              getContent: (event: IElementEvent) => {
                const id = String(event.target.id ?? "");
                const tip = tipsRef.current.get(id);
                if (!tip) return "";
                const wrap = document.createElement("div");
                wrap.style.padding = "8px 10px";
                const head = document.createElement("div");
                head.style.display = "flex";
                head.style.alignItems = "center";
                head.style.gap = "6px";
                const dot = document.createElement("span");
                dot.style.cssText = `width:7px;height:7px;border-radius:9999px;background:${tip.accent};flex:none;`;
                const name = document.createElement("span");
                name.textContent = tip.name;
                name.style.fontWeight = "600";
                head.append(dot, name);
                const meta = document.createElement("div");
                meta.textContent = tip.meta;
                meta.style.marginTop = "3px";
                meta.style.fontSize = "11px";
                meta.style.opacity = "0.66";
                wrap.append(head, meta);
                return wrap;
              },
              style: {
                ".tooltip": {
                  background: isDark
                    ? "rgba(28,25,23,0.95)"
                    : "rgba(255,255,255,0.97)",
                  color: isDark ? "#e7e5e4" : "#334155",
                  border: `1px solid ${
                    isDark ? "rgba(255,255,255,0.12)" : "rgba(148,163,184,0.35)"
                  }`,
                  borderRadius: "10px",
                  padding: "0",
                  boxShadow: isDark
                    ? "0 18px 40px rgba(0,0,0,0.5)"
                    : "0 18px 40px rgba(15,23,42,0.14)",
                  fontSize: "12px",
                  lineHeight: "1.45",
                  maxWidth: "280px",
                },
              },
            },
          ],
        });

        graphRef.current = graph;
        lastFitKeyRef.current = null;
        lastZoomRef.current = 1;

        const reportZoom = () => {
          const g = graphRef.current;
          if (!g) return;
          const next = g.getZoom();
          if (Math.abs(next - lastZoomRef.current) < 0.005) return;
          lastZoomRef.current = next;
          propsRef.current.onZoomChange(next);
        };
        const onTransform = () => {
          if (raf) return;
          raf = requestAnimationFrame(() => {
            raf = 0;
            reportZoom();
          });
        };
        graph.on("aftertransform", onTransform);

        graph.on("node:pointerenter", (event) => {
          const id = String((event as IElementEvent).target?.id ?? "");
          if (!id || isBandId(id)) return;
          propsRef.current.onHoverChange(id);
        });
        graph.on("node:pointerleave", () => propsRef.current.onHoverChange(null));
        graph.on("node:click", (event) => {
          const id = String((event as IElementEvent).target?.id ?? "");
          if (!id || isBandId(id)) return;
          propsRef.current.onNodeClick(id);
        });
        graph.on("canvas:click", () => propsRef.current.onCanvasClick());

        resizeObserver = new ResizeObserver(() => {
          const g = graphRef.current;
          if (!g) return;
          const w = container.clientWidth;
          const h = container.clientHeight;
          if (w > 0 && h > 0) g.resize(w, h);
        });
        resizeObserver.observe(container);

        await graph.render();
        if (cancelled) {
          graph.destroy();
          return;
        }
        lastZoomRef.current = graph.getZoom();
        setInitError(false);
        setGraphVersion((value) => value + 1);
      } catch (error) {
        if (!cancelled) {
          console.error("知识图谱画布初始化失败", error);
          setInitError(true);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (raf) cancelAnimationFrame(raf);
      resizeObserver?.disconnect();
      const current = graphRef.current;
      graphRef.current = null;
      lastFitKeyRef.current = null;
      try {
        current?.destroy();
      } catch {
        // 画布已在销毁流程中，忽略
      }
      container.replaceChildren();
    };
  }, [isDark]);

  useEffect(() => {
    const graph = graphRef.current;
    if (!graph) return;
    let cancelled = false;
    const current = propsRef.current;
    const { data, tips } = buildGraphData({
      view: current.view,
      isDark,
      showEdgeLabels: current.showEdgeLabels,
      categoryLabel: current.categoryLabel,
      relationLabel: current.relationLabel,
      relationColor: current.relationColor,
      relationDash: current.relationDash,
    });
    tipsRef.current = tips;
    graph.setData(data);

    const fit = async () => {
      const g = graphRef.current;
      const element = containerRef.current;
      if (!g || !element) return false;
      if (element.clientWidth < 24 || element.clientHeight < 24) return false;
      const fitOptions: FitViewOptions = { when: "always", direction: "both" };
      await g.fitView(fitOptions, lastFitKeyRef.current !== null);
      if (g.getZoom() > 1.5) {
        await g.zoomTo(1.5, true);
      }
      lastZoomRef.current = g.getZoom();
      propsRef.current.onZoomChange(lastZoomRef.current);
      return true;
    };

    (async () => {
      try {
        await graph.render();
        if (cancelled) return;
        applyStates(graph, propsRef.current);
        if (lastFitKeyRef.current !== current.fitKey) {
          const ok = await fit();
          if (!cancelled && ok) lastFitKeyRef.current = current.fitKey;
        }
      } catch (error) {
        console.error("知识图谱画布渲染失败", error);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [view, graphVersion, fitKey, isDark]);

  useEffect(() => {
    const graph = graphRef.current;
    if (!graph) return;
    applyStates(graph, {
      view,
      hovered,
      selected,
      dimFocusId,
      adjacency,
      showEdgeLabels,
    });
  }, [view, graphVersion, hovered, selected, dimFocusId, adjacency, showEdgeLabels]);

  const zoomAt = async (ratio: number) => {
    const graph = graphRef.current;
    const element = containerRef.current;
    if (!graph || !element) return;
    await graph.zoomBy(ratio, { duration: 160 }, [
      element.clientWidth / 2,
      element.clientHeight / 2,
    ]);
  };

  const resetZoom = async () => {
    const graph = graphRef.current;
    const element = containerRef.current;
    if (!graph || !element) return;
    await graph.zoomTo(1, { duration: 180 }, [
      element.clientWidth / 2,
      element.clientHeight / 2,
    ]);
  };

  const fitAll = async () => {
    const graph = graphRef.current;
    const element = containerRef.current;
    if (!graph || !element) return;
    if (element.clientWidth < 24 || element.clientHeight < 24) return;
    await graph.fitView(
      { when: "always", direction: "both" },
      { duration: 260 }
    );
    if (graph.getZoom() > 1.5) {
      await graph.zoomTo(1.5, { duration: 160 });
    }
  };

  return (
    <div className={cn("absolute inset-0 overflow-hidden", className)}>
      <div ref={containerRef} className="h-full w-full" />

      {!initError && graphVersion === 0 && (
        <span className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center text-xs text-slate-400 dark:text-stone-500">
          正在初始化画布…
        </span>
      )}

      {initError && (
        <span className="absolute inset-0 z-10 flex items-center justify-center text-xs text-rose-500">
          画布初始化失败，请刷新后重试
        </span>
      )}

      {graphVersion > 0 && (
        <div className="absolute bottom-3 left-3 z-10 flex items-center gap-1 rounded-lg border border-brand-100/80 bg-white/85 p-1 backdrop-blur dark:border-white/10 dark:bg-stone-900/80">
          <CanvasButton label="缩小" onClick={() => void zoomAt(1 / 1.2)}>
            <Minus className="h-3.5 w-3.5" aria-hidden />
          </CanvasButton>
          <button
            type="button"
            onClick={() => void resetZoom()}
            aria-label="重置缩放"
            className="min-w-[42px] rounded-md px-1.5 py-1 text-[11px] tabular-nums text-slate-500 transition-colors hover:bg-brand-50 dark:text-stone-400 dark:hover:bg-white/10"
          >
            {Math.round(props.zoom * 100)}%
          </button>
          <CanvasButton label="放大" onClick={() => void zoomAt(1.2)}>
            <Plus className="h-3.5 w-3.5" aria-hidden />
          </CanvasButton>
          <span className="mx-0.5 h-4 w-px bg-slate-200 dark:bg-white/10" aria-hidden />
          <CanvasButton label="适应画布" onClick={() => void fitAll()}>
            <Maximize2 className="h-3.5 w-3.5" aria-hidden />
          </CanvasButton>
        </div>
      )}
    </div>
  );
}

function CanvasButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-brand-50 hover:text-brand-600 dark:text-stone-400 dark:hover:bg-white/10 dark:hover:text-brand-300"
    >
      {children}
    </button>
  );
}
