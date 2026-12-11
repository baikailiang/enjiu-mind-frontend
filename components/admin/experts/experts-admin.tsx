"use client";

import { useState } from "react";

import { useAdminLeafTitle } from "@/components/layout/admin-breadcrumb";
import { ExpertListView } from "@/components/admin/experts/expert-list-view";
import { ExpertNewView } from "@/components/admin/experts/expert-new-view";
import { ExpertConfigView } from "@/components/admin/experts/expert-config-view";
import { ExpertRefSkillView } from "@/components/admin/experts/expert-ref-skill-view";
import { ExpertRefKbView } from "@/components/admin/experts/expert-ref-kb-view";

type View =
  | { name: "list" }
  | { name: "new" }
  | { name: "config"; id: number; title?: string }
  | { name: "refs-skill"; id: number }
  | { name: "refs-kb"; id: number };

/** 学校管理端「专家管理」模块：列表 / 新增 / 配置 三个页内视图。 */
export function ExpertsAdmin() {
  const [view, setView] = useState<View>({ name: "list" });
  const [refreshToken, setRefreshToken] = useState(0);

  useAdminLeafTitle(
    view.name === "list"
      ? "专家列表"
      : view.name === "new"
        ? "新增专家"
        : view.name === "refs-skill"
          ? "引用技能"
          : view.name === "refs-kb"
            ? "引用知识库"
            : view.title ?? "专家配置",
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
        onTitleChange={(title) =>
          setView((current) =>
            current.name === "config" ? { ...current, title } : current,
          )
        }
        onEditRefs={(kind) =>
          setView(
            kind === "kb"
              ? { name: "refs-kb", id: view.id }
              : { name: "refs-skill", id: view.id },
          )
        }
      />
    );
  }

  if (view.name === "refs-skill") {
    return (
      <ExpertRefSkillView
        expertId={view.id}
        onBack={() => setView({ name: "config", id: view.id })}
        onSwitchToKb={() => setView({ name: "refs-kb", id: view.id })}
      />
    );
  }

  if (view.name === "refs-kb") {
    return (
      <ExpertRefKbView
        expertId={view.id}
        onBack={() => setView({ name: "config", id: view.id })}
        onSwitchToSkill={() => setView({ name: "refs-skill", id: view.id })}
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
    />
  );
}
