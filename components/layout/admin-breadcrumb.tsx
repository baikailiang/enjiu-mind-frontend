"use client";

import { createContext, useContext, useEffect, useState } from "react";

/**
 * 管理端面包屑层级（组织名之后的各级页面文案）的共享状态。
 *
 * 模型 / 连接器 / 专家 / 技能的子页面都在同一个路由内切换，外壳只看得到路由，
 * 具体层级（如「技能详情 › 技能名称」）由视图自己上报；没有上报时外壳回落到导航项名称。
 */

const SetBreadcrumbContext = createContext<(items: string[] | null) => void>(() => {});
const BreadcrumbContext = createContext<string[] | null>(null);

export function AdminBreadcrumbProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<string[] | null>(null);
  return (
    <SetBreadcrumbContext.Provider value={setItems}>
      <BreadcrumbContext.Provider value={items}>{children}</BreadcrumbContext.Provider>
    </SetBreadcrumbContext.Provider>
  );
}

/** 外壳读取当前页上报的面包屑层级 */
export function useAdminBreadcrumb(): string[] | null {
  return useContext(BreadcrumbContext);
}

/** 视图把自己的面包屑层级（页面名、对象名）上报给外壳；卸载时清空 */
export function useAdminBreadcrumbTitle(segments: Array<string | null | undefined>): void {
  const setBreadcrumb = useContext(SetBreadcrumbContext);
  const items = segments
    .map((item) => item?.trim() ?? "")
    .filter((item) => item.length > 0);
  const key = JSON.stringify(items);
  useEffect(() => {
    setBreadcrumb(JSON.parse(key) as string[]);
    return () => setBreadcrumb(null);
  }, [setBreadcrumb, key]);
}
