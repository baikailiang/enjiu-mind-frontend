"use client";

import { useState } from "react";

import { useAdminBreadcrumbTitle } from "@/components/layout/admin-breadcrumb";
import { useAdminView } from "@/lib/admin-view-state";
import { SkillListView } from "@/components/admin/skills/skill-list-view";
import { SkillImportView } from "@/components/admin/skills/skill-import-view";
import { SkillVersionsView } from "@/components/admin/skills/skill-versions-view";
import { SkillDetailView } from "@/components/admin/skills/skill-detail-view";
import { SkillAuthView } from "@/components/admin/skills/skill-auth-view";

type View =
  | { name: "list" }
  | { name: "import"; id?: string; title?: string }
  | { name: "versions"; id: string; title: string }
  | { name: "detail"; id: string; title: string }
  | { name: "auth"; id: string; title: string; from?: "detail" };

function parseView(params: URLSearchParams): View {
  const name = params.get("view");
  const id = params.get("id") ?? "";
  const title = params.get("title") ?? "";
  if (name === "import") return id ? { name: "import", id, title: title || undefined } : { name: "import" };
  if (name === "detail" && id) return { name: "detail", id, title };
  if (name === "versions" && id) return { name: "versions", id, title };
  if (name === "auth" && id) {
    return {
      name: "auth",
      id,
      title,
      ...(params.get("from") === "detail" ? { from: "detail" as const } : {}),
    };
  }
  return { name: "list" };
}

function serializeView(view: View): Record<string, string | undefined> {
  if (view.name === "list") return {};
  return {
    view: view.name,
    id: "id" in view ? view.id : undefined,
    title: "title" in view ? view.title : undefined,
    from: view.name === "auth" ? view.from : undefined,
  };
}

export function SkillsAdmin() {
  const [view, setView] = useAdminView<View>({ name: "list" }, parseView, serializeView);
  const [refreshToken, setRefreshToken] = useState(0);

  useAdminBreadcrumbTitle(
    view.name === "list"
      ? ["技能列表"]
      : view.name === "import"
        ? view.id
          ? ["导入新版本", view.title]
          : ["导入技能"]
        : view.name === "versions"
          ? ["版本记录", view.title]
          : view.name === "detail"
            ? ["技能详情", view.title]
            : ["编辑开放范围", view.title],
  );

  const refresh = () => setRefreshToken((token) => token + 1);

  if (view.name === "import") {
    return (
      <SkillImportView
        skillId={view.id}
        onBack={() => view.id && view.title
          ? setView({ name: "detail", id: view.id, title: view.title }) : setView({ name: "list" })}
        onImported={(skill) => {
          refresh();
          setView({ name: "detail", id: skill.id, title: skill.name });
        }}
      />
    );
  }

  if (view.name === "versions") {
    return (
      <SkillVersionsView
        skillId={view.id}
        title={view.title}
        onBack={() => setView({ name: "detail", id: view.id, title: view.title })}
      />
    );
  }

  if (view.name === "detail") {
    return (
      <SkillDetailView
        skillId={view.id}
        onBack={() => {
          refresh();
          setView({ name: "list" });
        }}
        onOpenVersions={() =>
          setView({ name: "versions", id: view.id, title: view.title })
        }
        onOpenAuth={() =>
          setView({ name: "auth", id: view.id, title: view.title, from: "detail" })
        }
        onImportVersion={() => setView({ name: "import", id: view.id, title: view.title })}
        onChanged={refresh}
      />
    );
  }

  if (view.name === "auth") {
    return (
      <SkillAuthView
        skillId={view.id}
        title={view.title}
        backLabel={view.from === "detail" ? "返回技能详情" : undefined}
        onBack={() => {
          refresh();
          setView(
            view.from === "detail"
              ? { name: "detail", id: view.id, title: view.title }
              : { name: "list" },
          );
        }}
      />
    );
  }

  return (
    <SkillListView
      refreshToken={refreshToken}
      onImport={() => setView({ name: "import" })}
      onOpenDetail={(skill) =>
        setView({ name: "detail", id: skill.id, title: skill.name })
      }
      onOpenAuth={(skill) =>
        setView({ name: "auth", id: skill.id, title: skill.name })
      }
    />
  );
}
