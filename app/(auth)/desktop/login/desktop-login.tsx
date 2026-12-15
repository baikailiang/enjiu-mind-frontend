"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { apiUrl, login } from "@/lib/api";
import { getToken } from "@/lib/auth";

const callback = "steplume://auth/callback";
const randomValue = /^[A-Za-z0-9_-]{43}$/;

export function DesktopLogin() {
  const [request, setRequest] = useState("");
  const [initialized, setInitialized] = useState(false);
  const [existing, setExisting] = useState<{ username: string; token: string }>();
  const [href, setHref] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const signedRequest = new URLSearchParams(window.location.search).get("request") ?? "";
    if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(signedRequest) || signedRequest.length > 2048) {
      setInitialized(true);
      return;
    }
    setRequest(signedRequest);
    const abort = new AbortController();
    const token = getToken();
    if (!token) {
      setInitialized(true);
      return;
    }
    const timer = setTimeout(() => abort.abort(), 8000);
    let active = true;
    void fetch(apiUrl("/auth/me"), {
      headers: { Authorization: "Bearer " + token },
      cache: "no-store",
      signal: abort.signal,
    }).then(async response => {
      if (!response.ok) return;
      const identity = await response.json();
      if (active && typeof identity?.username === "string") setExisting({ username: identity.username, token });
    }).catch(() => undefined).finally(() => {
      clearTimeout(timer);
      if (active) setInitialized(true);
    });
    return () => { active = false; clearTimeout(timer); abort.abort(); };
  }, []);

  async function confirm(token: string) {
    const response = await fetch(apiUrl("/desktop-auth/authorize"), {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      cache: "no-store",
      body: JSON.stringify({ request }),
      signal: AbortSignal.timeout(15_000),
    });
    if (response.status === 401 || response.status === 403) {
      setExisting(undefined);
      throw Error("当前网页登录已失效或账号不可用，请重新登录。");
    }
    if (response.status === 400 || response.status === 409) throw Error("登录请求已失效或已经确认，请返回桌面端重新发起。");
    if (!response.ok) throw Error("暂时无法确认桌面登录，请重试。");
    const result = await response.json();
    if (!randomValue.test(result?.code) || !randomValue.test(result?.state)) throw Error("登录返回结果无效，请重新发起。");
    setHref(callback + "?" + new URLSearchParams({ code: result.code, state: result.state }));
    window.history.replaceState(null, "", window.location.pathname);
  }

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "登录失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => {
      const result = await login(String(form.get("username") ?? "").trim(), String(form.get("password") ?? ""));
      await confirm(result.access_token);
    });
  }

  return <div className="grid min-h-screen place-items-center px-6 py-12">
    <section className="w-full max-w-md space-y-6 rounded-2xl border bg-background p-8 shadow-lg">
      <h1 className="text-2xl font-semibold">{href ? "网页登录成功" : "登录 Steplume 桌面端"}</h1>
      {href ? <>
        <p className="text-sm text-muted-foreground">点击下方按钮回到工作台。浏览器询问是否打开应用时，请选择打开。</p>
        <Button asChild className="w-full"><a href={href} rel="noreferrer">打开 Steplume</a></Button>
      </> : !initialized ? <p role="status">正在检查网页登录状态…</p>
        : !request ? <p role="alert">找不到有效的桌面端登录请求，请从 Steplume 重新发起。</p>
          : existing ? <div className="space-y-3">
            <p>将使用「{existing.username}」登录桌面端。</p>
            <Button disabled={busy} className="w-full" onClick={() => void run(() => confirm(existing.token))}>
              {busy ? "正在确认…" : "确认使用此账号"}
            </Button>
            <Button variant="outline" disabled={busy} className="w-full" onClick={() => setExisting(undefined)}>使用其他账号</Button>
          </div> : <form className="space-y-4" onSubmit={submit}>
            <label className="block space-y-2">账号
              <input className="block w-full rounded-md border bg-background px-3 py-2" name="username" autoComplete="username"
                required maxLength={256} disabled={busy} />
            </label>
            <label className="block space-y-2">密码
              <input className="block w-full rounded-md border bg-background px-3 py-2" name="password" type="password"
                autoComplete="current-password" required disabled={busy} />
            </label>
            <Button type="submit" disabled={busy} className="w-full">{busy ? "正在登录…" : "登录并继续"}</Button>
          </form>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </section>
  </div>;
}
