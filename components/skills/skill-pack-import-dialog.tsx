"use client";

import { useEffect, useRef, useState } from "react";
import { Download, GitBranch, Loader2, Search, Upload } from "lucide-react";
import { toast } from "sonner";

import {
  ApiError,
  importSkillPackFromGit,
  importSkillPackZip,
  installSkillPackFromMarket,
  searchSkillMarket,
} from "@/lib/api";
import type { SkillPackMarketItem } from "@/types/skill-pack";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

/**
 * 导入技能包：三种来源（上传 zip / 填 git 地址 / skills.sh 市场）汇入同一条后端管道。
 * 导入后的包一律是「待启用 + 脚本关」，由管理员再确认。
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

  // market
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SkillPackMarketItem[] | null>(null);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTab("zip");
    setError(null);
    setBusy(false);
    setGitUrl("");
    setGitRef("");
    setGitSkill("");
    setQuery("");
    setResults(null);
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

  async function doSearch() {
    if (!query.trim()) return;
    setSearching(true);
    setError(null);
    try {
      const res = await searchSkillMarket(query.trim());
      setResults(res.items);
    } catch (err) {
      setResults([]);
      setError(err instanceof ApiError ? err.message : "搜索失败");
    } finally {
      setSearching(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>导入技能包</DialogTitle>
          <DialogDescription>
            三种来源都走同一条管道：<b>校验</b>（必须有 SKILL.md、name 合规）→{" "}
            <b>安全扫描</b>（列出脚本与外联）→ 落库为<b>待启用</b>（脚本默认关）。
          </DialogDescription>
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
              <div className="flex gap-2">
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void doSearch();
                  }}
                  placeholder="搜 skills.sh，例如 pdf、react、写周报…"
                />
                <Button type="button" size="sm" variant="outline" disabled={searching} onClick={() => void doSearch()}>
                  {searching ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Search className="h-3.5 w-3.5" aria-hidden />}
                </Button>
              </div>

              {results === null ? (
                <p className="text-[12px] text-slate-400 dark:text-stone-500">
                  搜索来自 skills.sh（服务端代理）。安装时会从对应 GitHub 仓库拉取。
                </p>
              ) : results.length === 0 ? (
                <p className="text-[13px] text-slate-500 dark:text-stone-400">没有搜到结果。</p>
              ) : (
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {results.map((item) => (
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
