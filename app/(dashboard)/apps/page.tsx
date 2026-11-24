import { redirect } from "next/navigation";

/**
 * 「智能体」列表已经并入工作流：应用是工作流的 1:1 发布产物，
 * 不需要单独一页。旧地址保留重定向，避免收藏夹和历史链接 404。
 */
export default function AppsPage() {
  redirect("/workflows");
}
