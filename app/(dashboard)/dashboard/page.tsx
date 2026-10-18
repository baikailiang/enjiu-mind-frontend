import { Workbench } from "@/components/dashboard/workbench";

/**
 * 工作台（/dashboard）。
 *
 * 具体实现放在 `components/dashboard/workbench.tsx`：这一页要读登录用户、
 * 知识库概览、模型 / 技能包 / 工作流列表，是一个纯客户端页面，
 * 页面文件只保留一层入口，免得路由层被数据逻辑占满。
 */
export default function DashboardPage() {
  return <Workbench />;
}
