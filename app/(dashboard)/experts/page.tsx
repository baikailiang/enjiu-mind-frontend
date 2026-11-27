"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { BadgeCheck, Bot, KeyRound, RefreshCw, Star, Trash2, XCircle } from "lucide-react";
import { toast } from "sonner";

import {
  ApiError,
  approveExpertVersion,
  deleteExpertRecommendation,
  disableExpertItem,
  grantExpertEntitlement,
  listExpertEntitlements,
  listExpertMarket,
  listExpertRecommendations,
  listExpertReviews,
  rejectExpertVersion,
  revokeExpertEntitlement,
  upsertExpertRecommendation,
} from "@/lib/api";
import type {
  ExpertEntitlement,
  ExpertMarketItem,
  ExpertRecommendation,
  ExpertReviewItem,
} from "@/types/expert-market";
import { cachedOrgContext, loadOrgContext } from "@/lib/org-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import {
  Chip,
  EmptyState,
  Panel,
  tableClass,
  tdClass,
  thClass,
  trClass,
} from "@/components/settings/section-ui";

const ACCESS_LABELS: Record<string, string> = {
  free: "免费",
  tenant: "组织授权",
  subscription: "订阅",
  paid: "付费",
};

function formatTime(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("zh-CN", { hour12: false });
}

export default function ExpertMarketPage() {
  const [ctx, setCtx] = useState<{ is_superuser: boolean; tenant_role: string | null } | null>(() => {
    const cached = cachedOrgContext();
    return cached
      ? { is_superuser: Boolean(cached.is_superuser), tenant_role: cached.tenant_role ?? null }
      : null;
  });
  const [items, setItems] = useState<ExpertMarketItem[]>([]);
  const [reviews, setReviews] = useState<ExpertReviewItem[]>([]);
  const [recommendations, setRecommendations] = useState<ExpertRecommendation[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<ExpertReviewItem | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [granting, setGranting] = useState<ExpertMarketItem | null>(null);
  const [grantKind, setGrantKind] = useState("subscription");
  const [grantUser, setGrantUser] = useState("");
  const [grantDays, setGrantDays] = useState("30");
  const [entitlements, setEntitlements] = useState<ExpertEntitlement[]>([]);
  const [recommending, setRecommending] = useState<ExpertMarketItem | null>(null);
  const [recScenario, setRecScenario] = useState("");
  const [recPriority, setRecPriority] = useState("0");
  const [recNote, setRecNote] = useState("");
  const [disabling, setDisabling] = useState<ExpertMarketItem | null>(null);

  useEffect(() => {
    let alive = true;
    void loadOrgContext().then((loaded) => {
      if (!alive) return;
      setCtx(loaded
        ? { is_superuser: Boolean(loaded.is_superuser), tenant_role: loaded.tenant_role ?? null }
        : { is_superuser: false, tenant_role: null });
    });
    return () => { alive = false; };
  }, []);

  const canManage = Boolean(
    ctx && (ctx.is_superuser || ctx.tenant_role === "owner" || ctx.tenant_role === "admin"),
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [market, pending, rec] = await Promise.all([
        listExpertMarket({ page_size: 50 }),
        listExpertReviews("pending", 1, 50),
        listExpertRecommendations(),
      ]);
      setItems(market.items);
      setReviews(pending.items);
      setRecommendations(rec.items);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "加载专家市场失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (canManage) void load();
  }, [canManage, load]);

  const recommendationByBundle = useMemo(() => {
    const map = new Map<string, ExpertRecommendation>();
    for (const row of recommendations) {
      if (row.recommendation_id) map.set(row.bundle, row);
    }
    return map;
  }, [recommendations]);

  async function approve(row: ExpertReviewItem) {
    const versionId = row.version.id;
    if (!versionId) return;
    setBusy("approve:" + versionId);
    try {
      await approveExpertVersion(versionId, "审核通过");
      toast.success(`已上架「${row.display_name}」v${row.version.semver}`);
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "审核失败");
    } finally {
      setBusy(null);
    }
  }

  async function submitReject() {
    if (!rejecting?.version.id) return;
    setBusy("reject");
    try {
      await rejectExpertVersion(rejecting.version.id, rejectNote);
      toast.success("已驳回");
      setRejecting(null);
      setRejectNote("");
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "驳回失败");
    } finally {
      setBusy(null);
    }
  }

  async function openGrant(item: ExpertMarketItem) {
    setGranting(item);
    setGrantKind(item.access_kind === "paid" ? "paid" : "subscription");
    setGrantUser("");
    setGrantDays("30");
    try {
      setEntitlements((await listExpertEntitlements(item.bundle)).items);
    } catch {
      setEntitlements([]);
    }
  }

  async function submitGrant() {
    if (!granting) return;
    setBusy("grant");
    try {
      const userId = grantUser.trim() ? Number(grantUser.trim()) : undefined;
      if (grantUser.trim() && (!Number.isSafeInteger(userId) || Number(userId) < 1))
        throw new Error("用户 ID 必须是正整数");
      const days = Number(grantDays);
      if (!Number.isFinite(days) || days < 1 || days > 3650) throw new Error("有效期需在 1–3650 天");
      await grantExpertEntitlement(granting.bundle, {
        kind: grantKind,
        user_id: userId,
        expires_at: new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 19),
        source: "web-admin",
      });
      toast.success("授权已添加");
      setEntitlements((await listExpertEntitlements(granting.bundle)).items);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : err instanceof Error ? err.message : "授权失败");
    } finally {
      setBusy(null);
    }
  }

  async function revoke(id: number) {
    if (!granting) return;
    setBusy("revoke:" + id);
    try {
      await revokeExpertEntitlement(id);
      setEntitlements((await listExpertEntitlements(granting.bundle)).items);
      toast.success("已撤销授权");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "撤销失败");
    } finally {
      setBusy(null);
    }
  }

  function openRecommend(item: ExpertMarketItem) {
    const existing = recommendationByBundle.get(item.bundle);
    setRecommending(item);
    setRecScenario(existing?.scenario ?? "");
    setRecPriority(String(existing?.recommendation_id ? 10 : 0));
    setRecNote(existing?.reason && existing.reason !== "近期热门" ? existing.reason : "");
  }

  async function submitRecommend() {
    if (!recommending) return;
    setBusy("recommend");
    try {
      await upsertExpertRecommendation({
        bundle: recommending.bundle,
        scenario: recScenario,
        priority: Number(recPriority) || 0,
        note: recNote,
      });
      toast.success("推荐已保存");
      setRecommending(null);
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "保存推荐失败");
    } finally {
      setBusy(null);
    }
  }

  async function removeRecommend(item: ExpertMarketItem) {
    const existing = recommendationByBundle.get(item.bundle);
    if (!existing?.recommendation_id) return;
    setBusy("recommend:" + item.bundle);
    try {
      await deleteExpertRecommendation(existing.recommendation_id);
      toast.success("已取消推荐");
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "取消推荐失败");
    } finally {
      setBusy(null);
    }
  }

  async function disable(item: ExpertMarketItem) {
    setBusy("disable:" + item.bundle);
    try {
      await disableExpertItem(item.bundle);
      toast.success(`已下架「${item.display_name}」`);
      setDisabling(null);
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "下架失败");
    } finally {
      setBusy(null);
    }
  }

  if (ctx === null) {
    return (
      <div className="glass-panel flex items-center justify-center gap-2 px-6 py-16 text-sm text-slate-400">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand-300 border-t-brand-600" aria-hidden />
        加载中
      </div>
    );
  }

  if (!canManage) {
    return (
      <Panel>
        <div className="px-4 py-10">
          <EmptyState
            icon={<Bot className="h-6 w-6" />}
            title="专家市场由管理员维护"
            description="只有组织管理员或平台管理员可以审核、授权与推荐专家。"
          />
        </div>
      </Panel>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="glass-panel p-4 sm:p-5">
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-brand-800 dark:text-brand-200">
          <Bot className="h-6 w-6 text-brand-600 dark:text-brand-300" />
          专家市场
        </h1>
        <p className="mt-1.5 text-sm text-slate-500 dark:text-stone-400">
          审核桌面端提交的自建专家，管理上架状态、使用授权与场景推荐
        </p>
      </div>

      <Tabs defaultValue="reviews">
        <TabsList>
          <TabsTrigger value="reviews">待审核 {reviews.length ? `(${reviews.length})` : ""}</TabsTrigger>
          <TabsTrigger value="items">已上架</TabsTrigger>
        </TabsList>

        <TabsContent value="reviews">
          <Panel>
            <div className="flex items-center justify-between border-b border-slate-100/80 px-4 py-3 dark:border-white/10">
              <span className="text-sm font-semibold text-slate-700 dark:text-stone-200">待审核版本</span>
              <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
                <RefreshCw className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
                刷新
              </Button>
            </div>
            {reviews.length === 0 ? (
              <div className="px-4 py-10">
                <EmptyState icon={<BadgeCheck className="h-6 w-6" />} title="没有待审核版本" description="桌面端提交自建专家后会出现在这里。" />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className={tableClass}>
                  <thead>
                    <tr>
                      <th className={thClass}>专家</th>
                      <th className={thClass}>版本</th>
                      <th className={thClass}>可见性</th>
                      <th className={thClass}>权限</th>
                      <th className={thClass}>说明</th>
                      <th className={thClass}>提交时间</th>
                      <th className={thClass}>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reviews.map((row) => (
                      <tr key={row.bundle + row.version.semver} className={trClass}>
                        <td className={tdClass}>
                          <div className="font-medium text-slate-800 dark:text-stone-100">{row.display_name}</div>
                          <div className="text-xs text-slate-400">{row.bundle}</div>
                        </td>
                        <td className={tdClass}>v{row.version.semver}</td>
                        <td className={tdClass}>
                          <Chip tone={row.visibility === "public" ? "sky" : "gray"}>
                            {row.visibility === "public" ? "平台公共" : "本组织"}
                          </Chip>
                        </td>
                        <td className={tdClass}>
                          <div className="max-w-[220px] truncate text-xs text-slate-500" title={row.version.permissions.tools.join("、")}>
                            工具：{row.version.permissions.tools.join("、") || "无"}
                          </div>
                          <div className="max-w-[220px] truncate text-xs text-slate-400" title={row.version.permissions.connectors.join("、")}>
                            连接器：{row.version.permissions.connectors.join("、") || "无"}
                          </div>
                        </td>
                        <td className={tdClass}>
                          <div className="max-w-[220px] truncate text-xs text-slate-500" title={row.changelog}>
                            {row.changelog || "—"}
                          </div>
                          <div className="text-xs text-slate-400">{row.version.prompt_chars} 字符</div>
                        </td>
                        <td className={tdClass}>{formatTime(row.created_at)}</td>
                        <td className={tdClass}>
                          <div className="flex gap-2">
                            <Button size="sm" disabled={busy === "approve:" + row.version.id} onClick={() => void approve(row)}>
                              <BadgeCheck className="h-4 w-4" />通过
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => { setRejecting(row); setRejectNote(""); }}>
                              <XCircle className="h-4 w-4" />驳回
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </TabsContent>

        <TabsContent value="items">
          <Panel>
            <div className="flex items-center justify-between border-b border-slate-100/80 px-4 py-3 dark:border-white/10">
              <span className="text-sm font-semibold text-slate-700 dark:text-stone-200">已上架专家</span>
              <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
                <RefreshCw className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
                刷新
              </Button>
            </div>
            {items.length === 0 ? (
              <div className="px-4 py-10">
                <EmptyState icon={<Bot className="h-6 w-6" />} title="还没有上架专家" description="审核通过后，专家会出现在这里。" />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className={tableClass}>
                  <thead>
                    <tr>
                      <th className={thClass}>专家</th>
                      <th className={thClass}>版本</th>
                      <th className={thClass}>授权方式</th>
                      <th className={thClass}>安装量</th>
                      <th className={thClass}>推荐</th>
                      <th className={thClass}>更新时间</th>
                      <th className={thClass}>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item) => {
                      const rec = recommendationByBundle.get(item.bundle);
                      return (
                        <tr key={item.bundle} className={trClass}>
                          <td className={tdClass}>
                            <div className="font-medium text-slate-800 dark:text-stone-100">{item.display_name}</div>
                            <div className="text-xs text-slate-400">{item.bundle} · {item.profession || "通用"}</div>
                          </td>
                          <td className={tdClass}>v{item.latest_version || "—"}</td>
                          <td className={tdClass}>
                            <Chip tone={item.access_kind === "free" ? "green" : "amber"}>
                              {ACCESS_LABELS[item.access_kind] || item.access_kind}
                            </Chip>
                          </td>
                          <td className={tdClass}>{item.install_count}</td>
                          <td className={tdClass}>
                            {rec ? (
                              <Chip tone="sky">{rec.scenario || "通用"} · {rec.reason}</Chip>
                            ) : (
                              <span className="text-xs text-slate-400">未推荐</span>
                            )}
                          </td>
                          <td className={tdClass}>{formatTime(item.updated_at)}</td>
                          <td className={tdClass}>
                            <div className="flex flex-wrap gap-2">
                              <Button size="sm" variant="outline" onClick={() => void openGrant(item)}>
                                <KeyRound className="h-4 w-4" />授权
                              </Button>
                              <Button size="sm" variant="outline" onClick={() => openRecommend(item)}>
                                <Star className="h-4 w-4" />推荐
                              </Button>
                              {rec?.recommendation_id ? (
                                <Button size="sm" variant="ghost" onClick={() => void removeRecommend(item)}>
                                  <Trash2 className="h-4 w-4" />取消推荐
                                </Button>
                              ) : null}
                              <Button size="sm" variant="ghost" onClick={() => setDisabling(item)}>
                                <XCircle className="h-4 w-4" />下架
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </TabsContent>
      </Tabs>

      <Dialog open={Boolean(rejecting)} onOpenChange={(open) => { if (!open) setRejecting(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>驳回「{rejecting?.display_name}」v{rejecting?.version.semver}</DialogTitle>
            <DialogDescription>驳回原因会展示给发布者，请写清需要修改的内容。</DialogDescription>
          </DialogHeader>
          <textarea
            className="min-h-[96px] w-full rounded-xl border border-slate-200 bg-white/80 p-3 text-sm outline-none focus:border-brand-300 dark:border-white/10 dark:bg-white/5"
            value={rejectNote}
            maxLength={2000}
            placeholder="例如：版本说明不足，或工具权限过大"
            onChange={(event) => setRejectNote(event.target.value)}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejecting(null)}>取消</Button>
            <Button variant="destructive" disabled={busy === "reject"} onClick={() => void submitReject()}>确认驳回</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(granting)} onOpenChange={(open) => { if (!open) setGranting(null); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>授权「{granting?.display_name}」</DialogTitle>
            <DialogDescription>订阅/付费专家需要有效授权才能开工；用户 ID 留空表示整个组织。</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <label className="flex flex-col gap-1 text-xs text-slate-500">
              类型
              <select
                className="h-10 rounded-xl border border-slate-200 bg-white/80 px-3 text-sm dark:border-white/10 dark:bg-white/5"
                value={grantKind}
                onChange={(event) => setGrantKind(event.target.value)}
              >
                <option value="subscription">订阅</option>
                <option value="paid">付费</option>
                <option value="tenant">组织授权</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-slate-500">
              用户 ID（可空）
              <Input value={grantUser} inputMode="numeric" placeholder="整个组织" onChange={(event) => setGrantUser(event.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-slate-500">
              有效天数
              <Input value={grantDays} inputMode="numeric" onChange={(event) => setGrantDays(event.target.value)} />
            </label>
            <div className="flex items-end">
              <Button className="w-full" disabled={busy === "grant"} onClick={() => void submitGrant()}>添加授权</Button>
            </div>
          </div>
          <div className="mt-3 max-h-52 overflow-y-auto rounded-xl border border-slate-100 dark:border-white/10">
            {entitlements.length === 0 ? (
              <p className="px-3 py-4 text-xs text-slate-400">暂无授权记录</p>
            ) : (
              entitlements.map((row) => (
                <div key={row.id} className="flex items-center justify-between border-b border-slate-50 px-3 py-2 text-xs last:border-0 dark:border-white/5">
                  <span>
                    {ACCESS_LABELS[row.kind] || row.kind} · {row.user_id ? "用户 " + row.user_id : "全组织"} · 到期 {formatTime(row.expires_at)}
                  </span>
                  <Button size="sm" variant="ghost" disabled={busy === "revoke:" + row.id} onClick={() => void revoke(row.id)}>撤销</Button>
                </div>
              ))
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setGranting(null)}>关闭</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(recommending)} onOpenChange={(open) => { if (!open) setRecommending(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>推荐「{recommending?.display_name}」</DialogTitle>
            <DialogDescription>推荐会出现在桌面端专家市场顶部；场景留空表示通用推荐。</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs text-slate-500">
              场景
              <Input value={recScenario} maxLength={40} placeholder="如：采购、教学" onChange={(event) => setRecScenario(event.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-slate-500">
              优先级
              <Input value={recPriority} inputMode="numeric" onChange={(event) => setRecPriority(event.target.value)} />
            </label>
          </div>
          <label className="mt-3 flex flex-col gap-1 text-xs text-slate-500">
            推荐语
            <Input value={recNote} maxLength={200} placeholder="一句话说明推荐理由" onChange={(event) => setRecNote(event.target.value)} />
          </label>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRecommending(null)}>取消</Button>
            <Button disabled={busy === "recommend"} onClick={() => void submitRecommend()}>保存推荐</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(disabling)}
        onOpenChange={(open) => { if (!open) setDisabling(null); }}
        title={`下架「${disabling?.display_name ?? ""}」？`}
        description="下架后无法再安装；已安装的用户仍可继续使用。"
        confirmText="确认下架"
        destructive
        busy={Boolean(disabling && busy === "disable:" + disabling.bundle)}
        onConfirm={() => disabling && void disable(disabling)}
      />
    </div>
  );
}