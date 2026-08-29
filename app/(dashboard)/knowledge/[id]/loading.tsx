/**
 * 导航到知识库详情时立即渲染的骨架屏。
 * 有了这个 Suspense 边界，点击卡片后不会停在列表页「像卡住了」，
 * 而是马上切页并展示占位。
 */
export default function Loading() {
  return (
    <div className="flex h-full flex-col">
      <div className="mb-6 h-32 animate-pulse rounded-2xl bg-slate-200" />
      <div className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-20 animate-pulse rounded-xl bg-slate-200" />
        ))}
      </div>
      <div className="flex-1 animate-pulse rounded-2xl bg-slate-200" />
    </div>
  );
}
