"use client";

import { createContext, useContext, useEffect, useState } from "react";

/**
 * 管理端面包屑末段（当前页面）的共享状态。
 *
 * 模型模块的目录 / 详情 / 配置 / 授权是同一个路由 `/admin/models` 内的页内视图，
 * 外壳只看得到路由，末段文案得由视图自己上报；没有上报时外壳回落到导航项名称。
 */

const SetLeafContext = createContext<(title: string | null) => void>(() => {});
const LeafContext = createContext<string | null>(null);

export function AdminBreadcrumbProvider({ children }: { children: React.ReactNode }) {
  const [leaf, setLeaf] = useState<string | null>(null);
  return (
    <SetLeafContext.Provider value={setLeaf}>
      <LeafContext.Provider value={leaf}>{children}</LeafContext.Provider>
    </SetLeafContext.Provider>
  );
}

/** 外壳读取当前页上报的末段文案 */
export function useAdminLeaf(): string | null {
  return useContext(LeafContext);
}

/** 视图把自己的页面名上报为面包屑末段；卸载时清空 */
export function useAdminLeafTitle(title: string | null): void {
  const setLeaf = useContext(SetLeafContext);
  useEffect(() => {
    setLeaf(title);
    return () => setLeaf(null);
  }, [setLeaf, title]);
}
