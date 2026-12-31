"use client";

import { useEffect, useState } from "react";
import { Cpu } from "lucide-react";

import { cachedOrgContext, loadOrgContext, type OrgContext } from "@/lib/org-context";
import { useAdminView } from "@/lib/admin-view-state";
import { cn } from "@/lib/utils";
import { AdminLoading, Panel } from "@/components/admin/models/model-ui";
import { ModelListView } from "@/components/admin/models/model-list-view";
import { ModelDetailView } from "@/components/admin/models/model-detail-view";
import { ModelConfigView } from "@/components/admin/models/model-config-view";
import { ModelAccessView } from "@/components/admin/models/model-access-view";

type View =
  | { name: "list" }
  | { name: "detail"; id: number }
  | { name: "config"; id?: number }
  | { name: "access"; id: number; from: "list" | "detail" | "config" };

/**
 * 学校管理端「模型」模块。
 *
 * 四个视图（目录 / 详情 / 本地配置 / 启停授权）在同一个路由内切换：
 * 原型 A02 是同一个导航项下的页内层级，不额外占侧栏入口；列表状态在本组件里，
 * 从详情返回时不会重新拉一遍目录（数据变更时通过 refreshToken 显式刷新）。
 */
function parseView(params: URLSearchParams): View {
  const name = params.get("view");
  const idNum = Number(params.get("id"));
  const id = Number.isSafeInteger(idNum) && idNum > 0 ? idNum : undefined;
  if (name === "detail" && id) return { name: "detail", id };
  if (name === "config") return id ? { name: "config", id } : { name: "config" };
  if (name === "access" && id) {
    const from = params.get("from");
    if (from === "detail" || from === "config" || from === "list") return { name: "access", id, from };
  }
  return { name: "list" };
}

function serializeView(view: View): Record<string, string | undefined> {
  if (view.name === "list") return {};
  return {
    view: view.name,
    id: view.id === undefined ? undefined : String(view.id),
    from: view.name === "access" ? view.from : undefined,
  };
}

export function ModelsAdmin() {
  const [orgCtx, setOrgCtx] = useState<OrgContext | null>(() => cachedOrgContext());
  const [ctxReady, setCtxReady] = useState(() => cachedOrgContext() !== null);
  const [view, setView] = useAdminView<View>({ name: "list" }, parseView, serializeView);
  const [refreshToken, setRefreshToken] = useState(0);

  useEffect(() => {
    let alive = true;
    void loadOrgContext().then((ctx) => {
      if (alive) {
        setOrgCtx(ctx);
        setCtxReady(true);
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  // 模型管理权限码已下线：按学校管理员（owner/admin）放行
  const isSchoolAdmin =
    orgCtx?.tenant_role === "owner" || orgCtx?.tenant_role === "admin";
  const canRead = isSchoolAdmin;
  const canCreate = isSchoolAdmin;
  const canUpdate = isSchoolAdmin;

  const refresh = () => setRefreshToken((token) => token + 1);

  if (!ctxReady) {
    return (
      <Panel>
        <AdminLoading label="正在加载模型…" className="min-h-[320px]" />
      </Panel>
    );
  }

  if (!canRead) {
    return (
      <Panel>
        <div className="flex flex-col items-center justify-center px-6 py-14">
          <Cpu className="mb-3 h-10 w-10 text-[#7A8B84] dark:text-stone-400" />
          <p className="text-sm font-medium text-[#172A24] dark:text-stone-100">
            模型模块仅对学校管理员开放
          </p>
          <p className="mt-1 text-xs text-[#9AA8A2] dark:text-stone-500">
            当前账号不是本校所有者或管理员，无法查看模型。
          </p>
        </div>
      </Panel>
    );
  }

  if (view.name === "detail") {
    return (
      <ModelDetailView
        modelId={view.id}
        canUpdate={canUpdate}
        onBack={() => setView({ name: "list" })}
        onOpenAccess={(id) => setView({ name: "access", id, from: "detail" })}
        onOpenConfig={(id) => setView({ name: "config", id })}
      />
    );
  }

  if (view.name === "config") {
    return (
      <ModelConfigView
        modelId={view.id}
        canCreate={canCreate}
        canUpdate={canUpdate}
        onBack={() => setView({ name: "list" })}
        onOpenAccess={(id) => setView({ name: "access", id, from: "config" })}
        onCreated={(id) => {
          refresh();
          setView({ name: "config", id });
        }}
        onChanged={refresh}
      />
    );
  }

  if (view.name === "access") {
    const origin = view.from;
    return (
      <ModelAccessView
        modelId={view.id}
        onBack={() =>
          setView(
            origin === "detail"
              ? { name: "detail", id: view.id }
              : origin === "config"
                ? { name: "config", id: view.id }
                : { name: "list" },
          )
        }
        onChanged={refresh}
      />
    );
  }

  return (
    <ModelListView
      canCreate={canCreate}
      refreshToken={refreshToken}
      onOpenDetail={(id) => setView({ name: "detail", id })}
      onOpenConfig={(id) => setView({ name: "config", id })}
      onCreateLocal={() => setView({ name: "config" })}
    />
  );
}
