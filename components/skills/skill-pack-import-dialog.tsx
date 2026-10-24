"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Download, GitBranch, Loader2, Search, Upload } from "lucide-react";
import { toast } from "sonner";

import {
  ApiError,
  importSkillPackFromGit,
  importSkillPackZip,
  installSkillPackFromMarket,
  installSkillPackFromSkillHub,
  searchSkillHubMarket,
  searchSkillMarket,
} from "@/lib/api";
import type {
  SkillHubMarketItem,
  SkillMarketSource,
  SkillPackMarketItem,
} from "@/types/skill-pack";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/settings/section-ui";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

/** 市场来源（顺序即展示顺序，默认第一个） */
const MARKET_SOURCES: { value: SkillMarketSource; label: string; hint: string }[] = [
  { value: "skillhub", label: "SkillHub", hint: "skillhub.cn：境内直连，20 万+ 中文技能，支持付费标注" },
  { value: "skills.sh", label: "skills.sh", hint: "skills.sh：从 GitHub 仓库克隆，境外源" },
];

/** 市场官网：文案里的来源名做成可点链接，点开就是对应站点 */
const MARKET_URLS: Record<SkillMarketSource, string> = {
  skillhub: "https://skillhub.cn/",
  "skills.sh": "https://www.skills.sh/",
};

/** 行内来源链接：跟随正文字号，仅用颜色与下划线区分，不抢视觉 */
function MarketLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className="font-medium text-brand-600 underline decoration-brand-300/70 underline-offset-2 transition-colors hover:text-brand-700 hover:decoration-brand-500 dark:text-brand-300 dark:hover:text-brand-200"
    >
      {children}
    </a>
  );
}

/** 6 位以上用「万」压一下，卡片一行放得下 */
function formatCount(value: number): string {
  if (!value || value < 0) return "0";
  if (value < 10000) return String(value);
  return `${(value / 10000).toFixed(value < 100000 ? 1 : 0)} 万`;
}

/**
 * 导入技能包：四种来源（上传 zip / 填 git 地址 / skills.sh / SkillHub）汇入同一条后端管道。
 * 导入后的包一律是「待启用 + 脚本关」，由管理员再确认；付费技能额外标「需授权」。
 */
export function SkillPackImportDialog({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: () => void;
}) {
  const [tab, setTab] = useState("zip");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // git
  const [gitUrl, setGitUrl] = useState("");
  const [gitRef, setGitRef] = useState("");
  const [gitSkill, setGitSkill] = useState("");

  // market（两个市场入参不同，关键词与结果都按来源分开存，切来源不串）
  const [marketSource, setMarketSource] = useState<SkillMarketSource>("skillhub");
  const [shQuery, setShQuery] = useState("");
  const [ssQuery, setSsQuery] = useState("");
  const query = marketSource === "skillhub" ? shQuery : ssQuery;
  const setQuery = (value: string) =>
    marketSource === "skillhub" ? setShQuery(value) : setSsQuery(value);
  const [ssResults, setSsResults] = useState<SkillPackMarketItem[] | null>(null);
  const [shResults, setShResults] = useState<SkillHubMarketItem[] | null>(null);
  const [shTotal, setShTotal] = useState(0);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTab("zip");
    setError(null);
    setBusy(false);
    setGitUrl("");
    setGitRef("");
    setGitSkill("");
    setMarketSource("skillhub");
    setShQuery("");
    setSsQuery("");
    setSsResults(null);
    setShResults(null);
    setShTotal(0);
    if (fileRef.current) fileRef.current.value = "";
  }, [open]);

  async function run(task: () => Promise<unknown>, okText: string) {
    setBusy(true);
    setError(null);
    try {
      await task();
      toast.success(okText);
      onImported();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "导入失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  async function doSearch(keyword?: string) {
    const q = (keyword ?? query).trim();
    if (!q && marketSource === "skills.sh") return; // skills.sh 必须有关键词
    setSearching(true);
    setError(null);
    try {
      if (marketSource === "skillhub") {
        const res = await searchSkillHubMarket({ q, page_size: 20 });
        setShResults(res.items);
        setShTotal(res.total);
      } else {
        const res = await searchSkillMarket(q);
        setSsResults(res.items);
      }
    } catch (err) {
      if (marketSource === "skillhub") setShResults([]);
      else setSsResults([]);
      setError(err instanceof ApiError ? err.message : "搜索失败");
    } finally {
      setSearching(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-w-2xl">
        <DialogHeader className="mb-4">
          <DialogTitle>导入技能包</DialogTitle>
        </DialogHeader>

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="zip">上传 zip</TabsTrigger>
            <TabsTrigger value="git">git 地址</TabsTrigger>
            <TabsTrigger value="market">技能市场</TabsTrigger>
          </TabsList>

          <TabsContent value="zip">
            <div className="space-y-3 pt-2">
              <Label>技能包压缩包（.zip，根目录含 SKILL.md）</Label>
              <input
                ref={fileRef}
                type="file"
                accept=".zip,application/zip"
                className="block w-full text-[13px] text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-100 file:px-3 file:py-1.5 file:text-[13px] file:text-brand-800 dark:text-stone-300 dark:file:bg-brand-500/20 dark:file:text-brand-200"
              />
              <Button
                type="button"
                size="sm"
                disabled={busy}
                onClick={() => {
                  const file = fileRef.current?.files?.[0];
                  if (!file) {
                    setError("请先选择一个 zip 文件");
                    return;
                  }
                  void run(() => importSkillPackZip(file), "已导入技能包");
                }}
              >
                {busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden /> : <Upload className="mr-1 h-3.5 w-3.5" aria-hidden />}
                上传并导入
              </Button>
            </div>
          </TabsContent>

          <TabsContent value="git">
            <div className="space-y-3 pt-2">
              <div className="space-y-1.5">
                <Label>仓库地址</Label>
                <Input
                  value={gitUrl}
                  onChange={(e) => setGitUrl(e.target.value)}
                  placeholder="https://github.com/owner/repo.git"
                  className="font-mono text-[13px]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>分支 / tag（可选）</Label>
                  <Input value={gitRef} onChange={(e) => setGitRef(e.target.value)} placeholder="main" />
                </div>
                <div className="space-y-1.5">
                  <Label>技能目录名（可选）</Label>
                  <Input
                    value={gitSkill}
                    onChange={(e) => setGitSkill(e.target.value)}
                    placeholder="course-outline"
                    className="font-mono text-[13px]"
                  />
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                disabled={busy}
                onClick={() => {
                  if (!gitUrl.trim()) {
                    setError("请填写仓库地址");
                    return;
                  }
                  void run(
                    () =>
                      importSkillPackFromGit({
                        url: gitUrl.trim(),
                        ref: gitRef.trim() || null,
                        skill_name: gitSkill.trim() || null,
                      }),
                    "已从仓库导入技能包",
                  );
                }}
              >
                {busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden /> : <GitBranch className="mr-1 h-3.5 w-3.5" aria-hidden />}
                克隆并导入
              </Button>
            </div>
          </TabsContent>

          <TabsContent value="market">
            <div className="space-y-3 pt-2">
              {/* 两个市场的接口与入参完全不同（skills.sh 要 owner/repo，SkillHub 要 namespace/slug），
                  所以先选来源再搜；关键词与结果都按来源各自留存，切回来既不会串也不会丢。 */}
              <div className="flex items-center gap-1.5">
                {MARKET_SOURCES.map((src) => (
                  <button
                    key={src.value}
                    type="button"
                    onClick={() => {
                      setMarketSource(src.value);
                      setError(null);
                    }}
                    className={cn(
                      "rounded-full px-3 py-1 text-[12.5px] font-medium transition",
                      marketSource === src.value
                        ? "bg-brand-600 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/10 dark:text-stone-300 dark:hover:bg-white/15",
                    )}
                    title={src.hint}
                  >
                    {src.label}
                  </button>
                ))}
                <span className="ml-1 text-[12px] text-slate-400 dark:text-stone-500">
                  {marketSource === "skillhub" ? "境内直连、中文技能多、含付费标注" : "境外源，安装走 git clone"}
                </span>
              </div>

              <div className="flex gap-2">
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void doSearch();
                  }}
                  placeholder={
                    marketSource === "skillhub"
                      ? "搜 SkillHub（20 万+ 技能），例如 pdf、投标、周报…"
                      : "搜 skills.sh，例如 pdf、react、写周报…"
                  }
                />
                <Button type="button" size="sm" variant="outline" disabled={searching} onClick={() => void doSearch()}>
                  {searching ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Search className="h-3.5 w-3.5" aria-hidden />}
                </Button>
                {marketSource === "skillhub" ? (
                  <Button type="button" size="sm" variant="ghost" disabled={searching} onClick={() => void doSearch("")}>
                    热门
                  </Button>
                ) : null}
              </div>

              {marketSource === "skillhub" ? (
                shResults === null ? (
                  <p className="text-[12px] leading-relaxed text-slate-400 dark:text-stone-500">
                    搜索来自 <MarketLink href={MARKET_URLS.skillhub}>SkillHub</MarketLink>。安装是直接下载标准 zip 包，不走 git、不需要代理。
                    标「需授权」的是付费 / 按次计费技能：可以装，但要先在 SkillHub 拿到授权才能真正跑起来。
                  </p>
                ) : shResults.length === 0 ? (
                  <p className="text-[13px] text-slate-500 dark:text-stone-400">没有搜到结果。</p>
                ) : (
                  <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                    {shTotal > shResults.length ? (
                      <p className="pb-1 text-[12px] text-slate-400 dark:text-stone-500">
                        共 {formatCount(shTotal)} 个，先显示前 {shResults.length} 个
                      </p>
                    ) : null}
                    {shResults.map((item) => (
                      <div
                        key={`${item.namespace}/${item.slug}`}
                        className="flex items-start gap-3 rounded-xl border border-brand-100/70 bg-white/60 p-3 dark:border-white/10 dark:bg-white/5"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="truncate text-[13px] font-medium text-slate-800 dark:text-stone-100">
                              {item.name}
                            </p>
                            {item.verified ? <Chip tone="sky">已认证</Chip> : null}
                            {item.requires_authorization ? <Chip tone="amber">需授权</Chip> : null}
                          </div>
                          {item.description ? (
                            <p className="mt-1 line-clamp-2 text-[12px] leading-relaxed text-slate-500 dark:text-stone-400">
                              {item.description}
                            </p>
                          ) : null}
                          <p className="mt-1 truncate font-mono text-[11.5px] text-slate-400 dark:text-stone-500">
                            {item.namespace}/{item.slug}
                            {item.version ? ` · v${item.version}` : ""} · {formatCount(item.downloads)} 次下载
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() =>
                            void run(
                              () =>
                                installSkillPackFromSkillHub({
                                  namespace: item.namespace,
                                  slug: item.slug,
                                  display_name: item.name,
                                }),
                              item.requires_authorization
                                ? "已安装，该技能需在 SkillHub 授权后才能使用"
                                : "已从 SkillHub 安装",
                            )
                          }
                        >
                          <Download className="mr-1 h-3.5 w-3.5" aria-hidden />
                          安装
                        </Button>
                      </div>
                    ))}
                  </div>
                )
              ) : ssResults === null ? (
                <p className="text-[12px] leading-relaxed text-slate-400 dark:text-stone-500">
                  搜索来自 <MarketLink href={MARKET_URLS["skills.sh"]}>skills.sh</MarketLink>。安装时会从对应 GitHub 仓库拉取。
                </p>
              ) : ssResults.length === 0 ? (
                <p className="text-[13px] text-slate-500 dark:text-stone-400">没有搜到结果。</p>
              ) : (
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {ssResults.map((item) => (
                    <div
                      key={`${item.source}/${item.name}`}
                      className="flex items-start gap-3 rounded-xl border border-brand-100/70 bg-white/60 p-3 dark:border-white/10 dark:bg-white/5"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-mono text-[13px] text-slate-800 dark:text-stone-100">
                          {item.name}
                        </p>
                        <p className="mt-0.5 text-[12px] text-slate-500 dark:text-stone-400">
                          {item.source} · {item.installs} 次安装
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          void run(
                            () => installSkillPackFromMarket({ source: item.source, skill_name: item.name }),
                            "已从市场安装",
                          )
                        }
                      >
                        <Download className="mr-1 h-3.5 w-3.5" aria-hidden />
                        安装
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </TabsContent>
        </Tabs>

        {error ? (
          <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-700 dark:bg-red-500/10 dark:text-red-300">
            {error}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
