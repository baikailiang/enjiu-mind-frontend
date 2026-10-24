/**
 * 卡片门面的图标磁贴（应用卡片 / 工作流卡片共用）。
 *
 * 两种形态：
 * - 传了自定义 emoji：中性磨砂底 + 细描边 + 极轻投影。旧样式是「品牌浅渐变 + 内高光 +
 *   内描边 + 落影」四层叠加，emoji 自带颜色再叠一层品牌蓝，看起来发灰、发脏；
 * - 没设置过图标（后端默认 🧩）但有名字：改用「名称首字」的品牌色字母块 ——
 *   所有应用都挂同一个拼图 emoji 太像占位符，字母块更像一个正经产品。
 *
 * 图标是装饰性的（名字就在旁边），所以 `aria-hidden`，不参与读屏。
 */
export function IconTile({
  icon,
  name,
  className = "",
}: {
  icon?: string | null;
  /** 名称：没设置过图标时用首字做字母块（比所有应用都挂同一个 🧩 更像产品） */
  name?: string;
  className?: string;
}) {
  const initial = (name ?? "").trim().slice(0, 1);
  if ((!icon || icon === "🧩") && initial) {
    return (
      <span
        aria-hidden
        className={`flex h-[52px] w-[52px] shrink-0 select-none items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-[20px] font-semibold text-white shadow-[0_8px_18px_-12px_rgba(31,45,70,0.9)] ring-1 ring-inset ring-white/20 transition duration-200 group-hover:brightness-[1.06] ${className}`}
      >
        {initial.toUpperCase()}
      </span>
    );
  }

  return (
    <span
      aria-hidden
      className={`flex h-[52px] w-[52px] shrink-0 select-none items-center justify-center rounded-2xl bg-gradient-to-b from-white to-slate-50 text-[24px] leading-none ring-1 ring-slate-900/[0.06] shadow-[0_1px_2px_rgba(16,24,40,0.04),0_10px_20px_-16px_rgba(16,24,40,0.35)] transition duration-200 group-hover:ring-brand-300/70 group-hover:shadow-[0_2px_4px_rgba(16,24,40,0.05),0_12px_24px_-16px_rgba(31,45,70,0.4)] dark:from-white/[0.09] dark:to-white/[0.03] dark:ring-white/10 dark:group-hover:ring-brand-400/40 ${className}`}
    >
      {icon || "🧩"}
    </span>
  );
}
