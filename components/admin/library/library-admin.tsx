"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, ShieldAlert, Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAdminBreadcrumbTitle } from "@/components/layout/admin-breadcrumb";
import { useAdminView } from "@/lib/admin-view-state";
import {
  ApiError,
  getLibraryOrgMaterials,
  listLibraryOrgs,
} from "@/lib/school-library-admin";
import type {
  LibraryMaterial,
  LibraryOrgMaterials,
  LibraryOrgTree as LibraryOrgTreeData,
} from "@/lib/school-library-admin";
import {
  MODEL_ERROR_NOTE_CLASS,
  MODEL_INFO_NOTE_CLASS,
  MODEL_OUTLINE_BUTTON_CLASS,
  AdminLoading,
  Panel,
} from "@/components/admin/models/model-ui";
import { LibraryOrgTree } from "@/components/admin/library/library-org-tree";
import { LibraryUploadPanel } from "@/components/admin/library/library-upload-panel";
import { LibraryMaterialList } from "@/components/admin/library/library-material-list";
import { LibraryMigrationView } from "@/components/admin/library/library-migration-view";

type LibraryView =
  | { name: "library"; orgId?: number }
  | { name: "migrate"; sourceOrgId: number; materialIds: number[]; targetOrgId?: number };

function parseView(params: URLSearchParams): LibraryView {
  const org = Number(params.get("org") || "");
  const validOrg = Number.isInteger(org) && org > 0;
  if (params.get("view") === "migrate" && validOrg) {
    const materialIds = (params.get("materials") ?? "")
      .split(",")
      .map(Number)
      .filter((id) => Number.isInteger(id) && id > 0);
    if (materialIds.length > 0) {
      const target = Number(params.get("target") || "");
      return {
        name: "migrate",
        sourceOrgId: org,
        materialIds,
        ...(Number.isInteger(target) && target > 0 ? { targetOrgId: target } : {}),
      };
    }
  }
  return { name: "library", ...(validOrg ? { orgId: org } : {}) };
}

function serializeView(view: LibraryView): Record<string, string | undefined> {
  if (view.name === "library") {
    return { org: view.orgId ? String(view.orgId) : undefined };
  }
  return {
    view: "migrate",
    org: String(view.sourceOrgId),
    materials: view.materialIds.join(","),
    target: view.targetOrgId ? String(view.targetOrgId) : undefined,
  };
}

function DetailSkeleton() {
  return (
    <Panel>
      <AdminLoading label="正在加载资料库…" className="min-h-[360px]" />
    </Panel>
  );
}

function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-start gap-2 rounded-[10px] border px-3.5 py-3 text-[13px]",
        MODEL_ERROR_NOTE_CLASS,
      )}
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 break-words">{message}</span>
      <button type="button" onClick={onRetry} className="shrink-0 font-medium underline underline-offset-2">
        重试
      </button>
    </div>
  );
}

function NoAccess({ onBack }: { onBack: () => void }) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-[28px] font-bold leading-9 text-[#172A24] dark:text-stone-100">
        无权限访问
      </h1>
      <Panel>
        <div className="flex items-start gap-3 p-4 sm:p-[18px]">
          <span
            className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-[#EAF3EE] text-[#17654E] dark:bg-[#2C6B56]/25 dark:text-[#BFD1CA]"
            aria-hidden
          >
            <ShieldAlert className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] leading-[1.8] text-[#556861] dark:text-stone-300">
              当前角色无权访问该资料库。请联系组织管理员调整开放范围。
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={onBack}
                className={cn(
                  MODEL_OUTLINE_BUTTON_CLASS,
                  "h-[34px] rounded-[17px] px-4 text-[13px] transition-colors",
                )}
              >
                返回资料库
              </Button>
            </div>
          </div>
        </div>
      </Panel>
    </div>
  );
}

export function OrgLibrary() {
  const [view, setView] = useAdminView<LibraryView>(
    { name: "library" },
    parseView,
    serializeView,
  );
  const [orgs, setOrgs] = useState<LibraryOrgTreeData>({ active: [], deleted: [] });
  const [orgsLoading, setOrgsLoading] = useState(true);
  const [orgError, setOrgError] = useState("");
  const [detail, setDetail] = useState<LibraryOrgMaterials | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [notice, setNotice] = useState("");
  const [uploadOpen, setUploadOpen] = useState(false);
  const [selection, setSelection] = useState<{ orgId: number | null; ids: number[] }>({
    orgId: null,
    ids: [],
  });
  const [revision, setRevision] = useState(0);

  const refresh = useCallback(() => setRevision((value) => value + 1), []);

  useAdminBreadcrumbTitle(
    view.name === "migrate" ? ["资料库", "迁移资料"] : ["资料库"],
  );

  useEffect(() => {
    let alive = true;
    setOrgsLoading(true);
    listLibraryOrgs()
      .then((tree) => {
        if (!alive) return;
        setOrgs(tree);
        setOrgError("");
      })
      .catch((err) => {
        if (!alive) return;
        if (err instanceof ApiError && err.status === 403) {
          setForbidden(true);
          return;
        }
        setOrgError(err instanceof ApiError ? err.message : "加载组织资料库失败");
      })
      .finally(() => {
        if (alive) setOrgsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [revision]);

  const allOrgs = useMemo(() => [...orgs.active, ...orgs.deleted], [orgs]);
  const selectedOrg =
    view.name === "library"
      ? allOrgs.find((org) => org.id === view.orgId) ??
        orgs.active[0] ??
        orgs.deleted[0] ??
        null
      : null;
  const activeDetailOrgId =
    view.name === "library" ? selectedOrg?.id ?? null : view.sourceOrgId;

  useEffect(() => {
    if (forbidden) return;
    if (!activeDetailOrgId) {
      setDetail(null);
      setDetailLoading(false);
      setDetailError("");
      return;
    }
    let alive = true;
    setDetailLoading(true);
    setDetail((current) =>
      current && current.org.id !== activeDetailOrgId ? null : current,
    );
    setDetailError("");
    getLibraryOrgMaterials(activeDetailOrgId)
      .then((result) => {
        if (!alive) return;
        setDetail(result);
      })
      .catch((err) => {
        if (!alive) return;
        if (err instanceof ApiError && err.status === 403) {
          setForbidden(true);
          setDetail(null);
          return;
        }
        setDetailError(err instanceof ApiError ? err.message : "加载资料列表失败");
      })
      .finally(() => {
        if (alive) setDetailLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [activeDetailOrgId, revision, forbidden]);

  useEffect(() => {
    if (view.name !== "library" || !detail) return;
    setSelection((current) => {
      if (current.orgId !== detail.org.id) {
        return {
          orgId: detail.org.id,
          ids: detail.org.archived ? detail.materials.map((material) => material.id) : [],
        };
      }
      const valid = new Set(detail.materials.map((material) => material.id));
      const ids = current.ids.filter((id) => valid.has(id));
      return ids.length === current.ids.length ? current : { ...current, ids };
    });
  }, [detail, view.name]);

  const canUpload = Boolean(selectedOrg && !selectedOrg.archived && !orgsLoading);
  const visibleDetail =
    detail && selectedOrg && detail.org.id === selectedOrg.id ? detail : null;

  function toggleMaterial(materialId: number) {
    if (!detail) return;
    setSelection((current) => {
      const ids = current.ids.includes(materialId)
        ? current.ids.filter((id) => id !== materialId)
        : [...current.ids, materialId];
      return { orgId: detail.org.id, ids };
    });
  }

  function openMigration() {
    if (!detail || selection.orgId !== detail.org.id || selection.ids.length === 0) return;
    setUploadOpen(false);
    setNotice("");
    setView({
      name: "migrate",
      sourceOrgId: detail.org.id,
      materialIds: selection.ids,
    });
  }

  function backToSource() {
    if (view.name !== "migrate") return;
    setNotice("");
    setSelection({ orgId: view.sourceOrgId, ids: view.materialIds });
    setView({ name: "library", orgId: view.sourceOrgId });
  }

  if (forbidden) {
    return (
      <NoAccess
        onBack={() => {
          setForbidden(false);
          setNotice("");
          setUploadOpen(false);
          setOrgError("");
          setDetailError("");
          setView({ name: "library" });
          refresh();
        }}
      />
    );
  }

  if (view.name === "migrate") {
    const sourceDetail =
      detail && detail.org.id === view.sourceOrgId ? detail : null;
    const migrationMaterials: LibraryMaterial[] = sourceDetail
      ? view.materialIds
          .map((id) => sourceDetail.materials.find((material) => material.id === id))
          .filter((material): material is LibraryMaterial => Boolean(material))
      : [];

    if (!sourceDetail) {
      if (detailLoading) {
        return <DetailSkeleton />;
      }
      return (
        <div className="flex flex-col gap-4">
          <button
            type="button"
            onClick={backToSource}
            className="w-fit text-[13px] text-[#556861] hover:text-[#17654E] dark:text-stone-400 dark:hover:text-[#BFD1CA]"
          >
            返回资料库
          </button>
          <ErrorBanner
            message={detailError || "来源资料库不存在或已被删除，请返回资料库重新选择。"}
            onRetry={refresh}
          />
        </div>
      );
    }

    if (migrationMaterials.length !== view.materialIds.length || migrationMaterials.length === 0) {
      return (
        <div className="flex flex-col gap-4">
          <button
            type="button"
            onClick={backToSource}
            className="w-fit text-[13px] text-[#556861] hover:text-[#17654E] dark:text-stone-400 dark:hover:text-[#BFD1CA]"
          >
            返回资料库
          </button>
          <ErrorBanner
            message="所选资料不存在或已被移动，请返回资料库重新选择。"
            onRetry={backToSource}
          />
        </div>
      );
    }

    return (
      <LibraryMigrationView
        source={sourceDetail.org}
        materials={migrationMaterials}
        activeOrgs={orgs.active}
        initialTargetId={view.targetOrgId}
        onBack={backToSource}
        onMigrated={(result) => {
          setUploadOpen(false);
          setSelection({ orgId: result.target.id, ids: [] });
          setNotice(
            `迁移成功。${result.moved.length} 份资料已移入${result.target.name}，版本与文件大小已保留。`,
          );
          setView({ name: "library", orgId: result.target.id });
          refresh();
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-[28px] font-bold leading-9 text-[#172A24] dark:text-stone-100">
          资料库
        </h1>
        <Button
          type="button"
          variant="outline"
          disabled={!canUpload || uploadOpen}
          title={
            !selectedOrg
              ? "请先创建组织"
              : selectedOrg.archived
                ? "已删除组织不能上传资料"
                : undefined
          }
          onClick={() => {
            setUploadOpen(true);
            setNotice("");
          }}
          className={cn(
            MODEL_OUTLINE_BUTTON_CLASS,
            "h-[34px] rounded-[17px] px-4 text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-50",
          )}
        >
          <Upload className="mr-1.5 h-3.5 w-3.5" aria-hidden />
          上传资料
        </Button>
      </div>

      {notice ? (
        <div
          className={cn(
            "flex items-start gap-2 rounded-[10px] border px-3.5 py-3 text-[13px]",
            MODEL_INFO_NOTE_CLASS,
          )}
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span className="min-w-0 break-words">{notice}</span>
        </div>
      ) : null}

      {uploadOpen && selectedOrg && canUpload ? (
        <LibraryUploadPanel
          orgId={selectedOrg.id}
          onCancel={() => setUploadOpen(false)}
          onUploaded={() => {
            setUploadOpen(false);
            setNotice("资料已上传。");
            refresh();
          }}
        />
      ) : null}

      {orgError ? <ErrorBanner message={orgError} onRetry={refresh} /> : null}

      <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-[220px_minmax(0,1fr)] xl:grid-cols-[250px_minmax(0,1fr)] xl:gap-[18px]">
        <LibraryOrgTree
          active={orgs.active}
          deleted={orgs.deleted}
          selectedOrgId={selectedOrg?.id ?? null}
          loading={orgsLoading}
          onSelect={(org) => {
            setUploadOpen(false);
            setNotice("");
            setView({ name: "library", orgId: org.id });
          }}
        />

        <div className="flex min-w-0 flex-col gap-3.5">
          {detailError && visibleDetail ? (
            <ErrorBanner message={detailError} onRetry={refresh} />
          ) : null}
          {(detailLoading || orgsLoading) && !visibleDetail ? (
            <DetailSkeleton />
          ) : detailError && !visibleDetail && selectedOrg ? (
            <ErrorBanner message={detailError} onRetry={refresh} />
          ) : visibleDetail ? (
            <LibraryMaterialList
              detail={visibleDetail}
              selectedIds={selection.orgId === visibleDetail.org.id ? selection.ids : []}
              onToggle={toggleMaterial}
              onMigrate={openMigration}
            />
          ) : (
            <Panel>
              <div className="flex min-h-[220px] items-center justify-center p-6 text-[13px] text-[#7A8B84] dark:text-stone-400">
                暂无组织资料库。
              </div>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
