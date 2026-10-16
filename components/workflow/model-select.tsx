"use client";

/**
 * 模型选择用的自绘下拉框。
 *
 * 为什么不用原生 `<select>`：
 * - 箭头是操作系统画的，深色模式下是深色箭头压在深色底上，跟周围控件不是一套；
 * - 弹出层完全不可定制 —— 列表里塞不下「模型名 + 默认徽标」这些信息，
 *   而模型列表恰恰需要它们来区分「Qwen Plus（qwen-plus）」和「Qwen Plus（qwen-max）」；
 * - 展开后跟旁边的普通输入框长得一模一样，看不出这是个可选列表。
 *
 * 定位用 `createPortal` + `position: fixed`：配置抽屉主体是 `overflow-y-auto`，
 * 弹出层挂在它里面会被裁掉（顶栏 DSL 菜单踩过同一个坑：CSS 会把另一轴的 visible
 * 强制算成 auto）。渲染到 body 上就绕开了，靠近视口底部时还会向上弹。
 *
 * 交互参考同项目已有的 `components/settings/section-ui.tsx` 的 `RowMenu`：
 * 点外部 / Esc / 滚动 / 改窗口大小都关掉。键盘支持 ↑ ↓ Enter Esc。
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";

export interface ModelSelectOption {
  value: string;
  /** 主行：模型显示名 */
  label: string;
  /** 次行：等宽的模型名，如 qwen-plus */
  meta?: string;
  /** 右侧徽标，如「默认」 */
  badge?: string;
}

/** 单条选项的估算高度（两行文字 + 内边距），只用来判断向上弹还是向下弹 */
const ROW_HEIGHT = 54;
const LIST_MAX_ROWS = 5;

export function ModelSelect({
  value,
  options,
  placeholder,
  onChange,
}: {
  value: string;
  options: ModelSelectOption[];
  placeholder: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const [highlight, setHighlight] = useState(0);
  const btnRef = useRef<HTMLButtonElement>(null);

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : null;

  useEffect(() => {
    if (!open) return;

    const place = () => {
      const rect = btnRef.current?.getBoundingClientRect();
      if (!rect) return;
      const estimated = Math.min(options.length, LIST_MAX_ROWS) * ROW_HEIGHT + 8;
      // 下面放不下、上面放得下 → 向上弹，避免被屏幕底部截断
      const openUp = rect.bottom + estimated > window.innerHeight && rect.top > estimated;
      setPos({
        top: openUp ? rect.top - estimated - 6 : rect.bottom + 6,
        left: rect.left,
        width: rect.width,
      });
    };
    place();

    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (btnRef.current?.contains(target)) return;
      if ((target as HTMLElement).closest?.("[data-model-select]")) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    // 滚动/改尺寸后 fixed 坐标就失效了，直接关掉最省心（比跟着滚更可预期）
    const onViewportChange = () => setOpen(false);

    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onViewportChange, true);
    window.addEventListener("resize", onViewportChange);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onViewportChange, true);
      window.removeEventListener("resize", onViewportChange);
    };
  }, [open, options.length]);

  const openList = () => {
    setHighlight(selectedIndex >= 0 ? selectedIndex : 0);
    setOpen(true);
  };

  const commit = (next: string) => {
    onChange(next);
    setOpen(false);
  };

  const onTriggerKeyDown = (event: React.KeyboardEvent) => {
    if (!open) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openList();
      }
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlight((i) => Math.min(options.length - 1, i + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlight((i) => Math.max(0, i - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const picked = options[highlight];
      if (picked) commit(picked.value);
    }
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onTriggerKeyDown}
        className="flex w-full items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left outline-none transition hover:border-slate-300 focus:border-brand-400 focus:ring-2 focus:ring-brand-100 dark:border-white/10 dark:bg-white/10 dark:hover:border-white/20 dark:focus:border-brand-400 dark:focus:ring-brand-400/40"
      >
        <span
          className={`min-w-0 flex-1 truncate text-sm ${
            selected
              ? "font-medium text-slate-800 dark:text-stone-200"
              : "text-slate-400 dark:text-stone-500"
          }`}
        >
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-slate-400 transition-transform dark:text-stone-500 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && pos
        ? createPortal(
            <div
              data-model-select
              role="listbox"
              style={{ position: "fixed", top: pos.top, left: pos.left, width: pos.width }}
              className="z-[60] max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-warm-lg dark:border-white/10 dark:bg-stone-800"
            >
              {options.map((option, i) => {
                const isSelected = option.value === value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setHighlight(i)}
                    onClick={() => commit(option.value)}
                    className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition ${
                      i === highlight ? "bg-brand-50 dark:bg-brand-500/15" : ""
                    }`}
                  >
                    <Check
                      className={`h-4 w-4 shrink-0 ${
                        isSelected ? "text-brand-600 dark:text-brand-400" : "text-transparent"
                      }`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-slate-700 dark:text-stone-200">
                        {option.label}
                      </span>
                      {option.meta && (
                        <span className="block truncate font-mono text-[12px] text-slate-400 dark:text-stone-500">
                          {option.meta}
                        </span>
                      )}
                    </span>
                    {option.badge && (
                      <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200/80 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/25">
                        {option.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
