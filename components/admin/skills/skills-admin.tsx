"use client";

import { useState } from "react";

import { useAdminLeafTitle } from "@/components/layout/admin-breadcrumb";
import { SkillListView } from "@/components/admin/skills/skill-list-view";
import { SkillImportView } from "@/components/admin/skills/skill-import-view";
import { SkillVersionsView } from "@/components/admin/skills/skill-versions-view";
import { SkillDetailView } from "@/components/admin/skills/skill-detail-view";
import { SkillAuthView } from "@/components/admin/skills/skill-auth-view";

type View =
  | { name: "list" }
  | { name: "import" }
  | { name: "versions"; id: number; title: string }
  | { name: "detail"; id: number; title: string }
  | { name: "auth"; id: number; title: string };

export function SkillsAdmin() {
  const [view, setView] = useState<View>({ name: "list" });
  const [refreshToken, setRefreshToken] = useState(0);

  useAdminLeafTitle(
    view.name === "list"
      ? "技能列表"
      : view.name === "import"
        ? "导入技能"
        : view.name === "versions"
          ? "版本记录"
          : view.title,
  );

  const refresh = () => setRefreshToken((token) => token + 1);

  if (view.name === "import") {
    return (
      <SkillImportView
        onBack={() => setView({ name: "list" })}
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
        onOpenAuth={() => setView({ name: "auth", id: view.id, title: view.title })}
        onChanged={refresh}
      />
    );
  }

  if (view.name === "auth") {
    return (
      <SkillAuthView
        skillId={view.id}
        title={view.title}
        onBack={() => setView({ name: "detail", id: view.id, title: view.title })}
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
      onOpenVersions={(skill) =>
        setView({ name: "versions", id: skill.id, title: skill.name })
      }
      onOpenAuth={(skill) =>
        setView({ name: "auth", id: skill.id, title: skill.name })
      }
    />
  );
}
