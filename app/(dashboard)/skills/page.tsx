import { Wrench } from "lucide-react";

export default function Page() {
  return (
    <div className="flex flex-col gap-6">
      {/* 页头的壳和已完成的页面保持一致，未开放的模块不该长得像另一个产品 */}
      <div className="glass-panel p-4 sm:p-5">
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-brand-800">
          <Wrench className="h-6 w-6 text-brand-600" />
          技能
        </h1>
        <p className="mt-1.5 text-sm text-slate-500">管理智能体可调用的技能与工具集合</p>
      </div>

      <div className="glass-panel-dashed flex flex-col items-center justify-center px-6 py-20 text-center">
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-100">
          <Wrench className="h-7 w-7 text-brand-600" />
        </div>
        <p className="text-sm font-medium text-slate-700">页面开发中</p>
        <p className="mt-1 text-xs text-slate-400">该模块正在建设，敬请期待</p>
      </div>
    </div>
  );
}
