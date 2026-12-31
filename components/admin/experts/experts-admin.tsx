"use client";

import { useCallback, useState } from "react";

import { useAdminBreadcrumbTitle } from "@/components/layout/admin-breadcrumb";
import { useAdminView } from "@/lib/admin-view-state";
import { ExpertListView } from "@/components/admin/experts/expert-list-view";
import { ExpertNewView } from "@/components/admin/experts/expert-new-view";
import { ExpertConfigView } from "@/components/admin/experts/expert-config-view";
import { ExpertRefSkillView } from "@/components/admin/experts/expert-ref-skill-view";
import { ExpertRefKbView } from "@/components/admin/experts/expert-ref-kb-view";
import { ExpertAuthView } from "@/components/admin/experts/expert-auth-view";

type View =
  | { name: "list" }
  | { name: "new" }
  | { name: "config"; id: string; title?: string }
  | { name: "auth"; id: string; title: string }
  | { name: "refs-skill"; id: string; title?: string }
  | { name: "refs-kb"; id: string; title?: string };

function parseView(params: URLSearchParams): View {
  const name = params.get("view");
  const id = params.get("id") ?? "";
  const title = params.get("title") ?? "";
  if (name === "new") return { name: "new" };
  if (name === "config" && id) return { name: "config", id, ...(title ? { title } : {}) };
  if (name === "auth" && id) return { name: "auth", id, title };
  if (name === "refs-skill" && id) return { name: "refs-skill", id, ...(title ? { title } : {}) };
  if (name === "refs-kb" && id) return { name: "refs-kb", id, ...(title ? { title } : {}) };
  return { name: "list" };
}

function serializeView(view: View): Record<string, string | undefined> {
  if (view.name === "list") return {};
  if (view.name === "new") return { view: "new" };
  return {
    view: view.name,
    id: view.id,
    title: "title" in view ? view.title : undefined,
  };
}

/** 学校管理端「专家管理」模块：列表 / 新增 / 配置 三个页内视图。 */
export function ExpertsAdmin() {
  const [view, setView] = useAdminView<View>({ name: "list" }, parseView, serializeView);
  const [refreshToken, setRefreshToken] = useState(0);
  const updateTitle = useCallback((title: string) => {
    setView(current => current.name === "config" && current.title !== title ? { ...current, title } : current);
  }, []);

  useAdminBreadcrumbTitle(
    view.name === "list"
      ? ["专家列表"]
      : view.name === "new"
        ? ["新增专家"]
        : view.name === "refs-skill"
          ? ["引用技能", view.title]
          : view.name === "refs-kb"
            ? ["引用知识库", view.title]
            : view.name === "auth"
              ? ["编辑开放范围", view.title]
              : ["专家配置", view.title],
  );

  const refresh = () => setRefreshToken((token) => token + 1);

  if (view.name === "new") {
    return (
      <ExpertNewView
        onBack={() => setView({ name: "list" })}
        onCreated={(expert) => {
          refresh();
          setView({ name: "config", id: expert.id, title: expert.name });
        }}
      />
    );
  }

  if (view.name === "config") {
    return (
      <ExpertConfigView
        expertId={view.id}
        onBack={() => {
          refresh();
          setView({ name: "list" });
        }}
        onTitleChange={updateTitle}
        onEditRefs={(kind) =>
          setView(
            kind === "kb"
              ? { name: "refs-kb", id: view.id, ...(view.title ? { title: view.title } : {}) }
              : { name: "refs-skill", id: view.id, ...(view.title ? { title: view.title } : {}) },
          )
        }
      />
    );
  }

  if (view.name === "auth") {
    return (
      <ExpertAuthView
        expertId={view.id}
        title={view.title}
        onBack={() => {
          refresh();
          setView({ name: "list" });
        }}
      />
    );
  }

  if (view.name === "refs-skill") {
    return (
      <ExpertRefSkillView
        expertId={view.id}
        onBack={() => setView({ name: "config", id: view.id, ...(view.title ? { title: view.title } : {}) })}
        onSwitchToKb={() => setView({ name: "refs-kb", id: view.id, ...(view.title ? { title: view.title } : {}) })}
      />
    );
  }

  if (view.name === "refs-kb") {
    return (
      <ExpertRefKbView
        expertId={view.id}
        onBack={() => setView({ name: "config", id: view.id, ...(view.title ? { title: view.title } : {}) })}
        onSwitchToSkill={() => setView({ name: "refs-skill", id: view.id, ...(view.title ? { title: view.title } : {}) })}
      />
    );
  }

  return (
    <ExpertListView
      refreshToken={refreshToken}
      onCreate={() => setView({ name: "new" })}
      onConfigure={(expert) =>
        setView({ name: "config", id: expert.id, title: expert.name })
      }
      onOpenAuth={(expert) =>
        setView({ name: "auth", id: expert.id, title: expert.name })
      }
      onImported={(expert) => {
        refresh();
        setView({ name: "config", id: expert.id, title: expert.name });
      }}
    />
  );
}
