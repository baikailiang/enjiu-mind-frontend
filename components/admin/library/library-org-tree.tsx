"use client";

import { useMemo, useState } from "react";
import { Archive, Building2, ChevronDown, ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";
import { AdminLoading, Panel } from "@/components/admin/models/model-ui";
import type { LibraryOrg } from "@/lib/school-library-admin";

type TreeNode = { org: LibraryOrg; children: TreeNode[] };

function buildTree(units: LibraryOrg[]): TreeNode[] {
  const byId = new Map<number, TreeNode>();
  units.forEach((unit) => byId.set(unit.id, { org: unit, children: [] }));
  const roots: TreeNode[] = [];
  byId.forEach((node) => {
    const parent = node.org.parent_id != null ? byId.get(node.org.parent_id) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  });
  return roots;
}

export function LibraryOrgTree({
  active,
  deleted,
  selectedOrgId,
  loading,
  onSelect,
}: {
  active: LibraryOrg[];
  deleted: LibraryOrg[];
  selectedOrgId: number | null;
  loading: boolean;
  onSelect: (org: LibraryOrg) => void;
}) {
  const tree = useMemo(() => buildTree(active), [active]);
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());

  function toggle(orgId: number) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(orgId)) next.delete(orgId);
      else next.add(orgId);
      return next;
    });
  }

  function renderNodes(nodes: TreeNode[], depth: number, parentKey = "root"): React.ReactNode {
    return nodes.map((node) => {
      const { org, children } = node;
      const isCollapsed = collapsed.has(org.id);
      const selected = selectedOrgId === org.id;
      return (
        <div key={`${parentKey}-${org.id}`}>
          <div
            className={cn(
              "flex items-center rounded-[7px] transition-colors",
              selected
                ? "bg-[#EAF3EE] text-[#17654E] shadow-[inset_0_0_0_1px_rgba(44,107,86,0.08)] dark:bg-[#2C6B56]/25 dark:text-[#BFD1CA]"
                : "text-[#33463F] hover:bg-[#F5F8F6] dark:text-stone-300 dark:hover:bg-white/[0.06]",
            )}
            style={{ paddingLeft: 8 + depth * 14 }}
          >
            {children.length > 0 ? (
              <button
                type="button"
                aria-label={`${isCollapsed ? "展开" : "折叠"} ${org.name}`}
                aria-expanded={!isCollapsed}
                onClick={() => toggle(org.id)}
                className="grid h-8 w-5 shrink-0 place-items-center rounded-md text-[#7A8B84] transition-colors hover:text-[#17654E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2C6B56]/25 dark:text-stone-500 dark:hover:text-[#BFD1CA]"
              >
                {isCollapsed ? (
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                )}
              </button>
            ) : (
              <span className="h-8 w-5 shrink-0" aria-hidden />
            )}
            <button
              type="button"
              onClick={() => onSelect(org)}
              title={org.path}
              aria-current={selected ? "true" : undefined}
              className={cn(
                "min-w-0 flex-1 truncate py-2 pr-2.5 text-left text-[13px] transition-colors",
                selected && "font-semibold",
              )}
            >
              {org.name}
            </button>
          </div>
          {children.length > 0 && !isCollapsed
            ? renderNodes(children, depth + 1, `${parentKey}-${org.id}`)
            : null}
        </div>
      );
    });
  }

  return (
    <Panel className="self-start">
      <div className="flex items-center gap-2 border-b border-[#EAEFEC] px-4 py-3.5 dark:border-white/10">
        <Building2 className="h-4 w-4 text-[#7A8B84] dark:text-stone-500" aria-hidden />
        <h2 className="text-[15px] font-bold text-[#172A24] dark:text-stone-100">本校组织</h2>
      </div>
      <div className="py-2 pb-3">
        {loading && active.length === 0 && deleted.length === 0 ? (
          <AdminLoading label="正在加载组织…" className="min-h-[160px]" />
        ) : active.length === 0 && deleted.length === 0 ? (
          <p className="px-3 py-3 text-[12.5px] text-[#7A8B84] dark:text-stone-400">
            暂无组织。
          </p>
        ) : (
          <>
            <div className="px-1.5">{renderNodes(tree, 0)}</div>
            {deleted.length > 0 ? (
              <div className="mt-2 border-t border-[#EAEFEC] px-1.5 pt-2 dark:border-white/10">
                <div className="flex items-center gap-1.5 px-2.5 pb-1.5 pt-1.5 text-[11px] font-medium tracking-wide text-[#9AA8A2] dark:text-stone-500">
                  <Archive className="h-3 w-3" aria-hidden />
                  已删除组织
                </div>
                {deleted.map((org) => {
                  const selected = selectedOrgId === org.id;
                  return (
                    <button
                      key={org.id}
                      type="button"
                      onClick={() => onSelect(org)}
                      title={org.path}
                      aria-current={selected ? "true" : undefined}
                      className={cn(
                        "flex w-full items-center gap-1.5 rounded-[7px] py-2 pl-[26px] pr-2.5 text-left text-[13px] transition-colors",
                        selected
                          ? "bg-[#EAF3EE] font-semibold text-[#17654E] shadow-[inset_0_0_0_1px_rgba(44,107,86,0.08)] dark:bg-[#2C6B56]/25 dark:text-[#BFD1CA]"
                          : "text-[#7A8B84] hover:bg-[#F5F8F6] dark:text-stone-400 dark:hover:bg-white/[0.06]",
                      )}
                    >
                      <span className="min-w-0 truncate">{org.name}（已删除）</span>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </>
        )}
      </div>
    </Panel>
  );
}
