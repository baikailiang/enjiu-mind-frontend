"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Check, Loader2 } from "lucide-react";
import {
  LOGIN_FIELD,
  LOGIN_PRIMARY_BUTTON,
  LOGIN_PRIMARY_BUTTON_IDLE,
  LoginBrand,
  LoginButton,
  LoginCard,
  LoginError,
  LoginPanel,
  LoginPasswordInput,
  LoginQr,
  LoginSso,
  LoginTabs,
  type LoginTabKey,
} from "@/components/auth/login-panel";
import { apiUrl, login } from "@/lib/api";
import { getToken } from "@/lib/auth";
import { APP_NAME } from "@/lib/brand";
import { cn } from "@/lib/utils";

const callback = "steplume://auth/callback";
const randomValue = /^[A-Za-z0-9_-]{43}$/;

function openDesktopApp(target: string) {
  try {
    const link = document.createElement("a");
    link.href = target;
    link.rel = "noreferrer";
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();
  } catch {
    // 自动唤起被浏览器拦截时，保留页面按钮手动触发
  }
}

export function DesktopLogin() {
  const [request, setRequest] = useState("");
  const [initialized, setInitialized] = useState(false);
  const [existing, setExisting] = useState<{ username: string; token: string }>();
  const [href, setHref] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [tab, setTab] = useState<LoginTabKey>("account");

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
    const target = callback + "?" + new URLSearchParams({ code: result.code, state: result.state });
    setHref(target);
    window.history.replaceState(null, "", window.location.pathname);
    openDesktopApp(target);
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
    void run(async () => {
      const result = await login(username.trim(), password);
      await confirm(result.access_token);
    });
  }

  function switchTab(next: LoginTabKey) {
    setTab(next);
    setError("");
  }

  const ready = initialized && !!request;
  const qrTab = tab === "wechat" || tab === "dingtalk";

  return (
    <div className="flex min-h-screen w-full items-center justify-center px-4 pt-10 pb-[68px]">
      <LoginCard minHeight={href || ready ? 581 : 0}>
        <LoginBrand />

        {href ? (
          /* 设计稿 00-5：绿色圆勾 90 + 登录成功 20px + 200×50 打开按钮 */
          <div className="mt-[70px] flex flex-col items-center">
            <div className="grid h-[90px] w-[90px] place-items-center rounded-full bg-[#00BF73]">
              <Check className="h-11 w-11 text-white" strokeWidth={3.2} aria-hidden="true" />
            </div>
            <p className="mt-5 text-[20px] leading-[26px] text-[#333333] dark:text-stone-100">登录成功</p>
            <a
              href={href}
              rel="noreferrer"
              className={cn(
                LOGIN_PRIMARY_BUTTON,
                LOGIN_PRIMARY_BUTTON_IDLE,
                "mt-[75px] w-[200px] text-[16px] leading-5"
              )}
            >
              打开 {APP_NAME}
            </a>
          </div>
        ) : ready ? (
          <>
            <LoginTabs value={tab} onChange={switchTab} />

            {qrTab ? (
              <LoginPanel>
                <LoginQr name={tab === "wechat" ? "微信" : "钉钉"} />
              </LoginPanel>
            ) : (
              <LoginPanel>
                {existing ? (
                  <div className="flex w-full flex-col">
                    <p className="text-center text-[14px] leading-5 text-[#333333] dark:text-stone-200">
                      将使用「<span className="font-medium">{existing.username}</span>」登录桌面端
                    </p>
                    <LoginButton
                      type="button"
                      busy={busy}
                      onClick={() => void run(() => confirm(existing.token))}
                      className="mt-[30px]"
                    >
                      {busy ? "正在确认…" : "确认使用此账号"}
                    </LoginButton>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => { setExisting(undefined); setError(""); }}
                      className="mt-3 flex h-[50px] w-full items-center justify-center rounded-[10px] border border-[#E3E3E3] bg-white text-[14px] leading-[18px] text-[#333333] transition-colors hover:bg-[#F7F7F7] disabled:opacity-60 dark:border-white/10 dark:bg-transparent dark:text-stone-200 dark:hover:bg-white/[0.06]"
                    >
                      使用其他账号
                    </button>
                    {error && <LoginError>{error}</LoginError>}
                  </div>
                ) : (
                  <form onSubmit={submit} className="flex w-full flex-col">
                    <input
                      className={LOGIN_FIELD}
                      name="username"
                      autoComplete="username"
                      placeholder="请输入登录账号"
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                      required
                      maxLength={256}
                      disabled={busy}
                    />
                    <div className="mt-5">
                      <LoginPasswordInput
                        id="desktop-login-password"
                        value={password}
                        onChange={setPassword}
                        disabled={busy}
                      />
                    </div>
                    {error && <LoginError>{error}</LoginError>}
                    <LoginButton
                      busy={busy}
                      disabled={!username.trim() || !password}
                      className="mt-[30px]"
                    >
                      {busy ? "正在登录…" : "登录"}
                    </LoginButton>
                  </form>
                )}
              </LoginPanel>
            )}

            <LoginSso />
          </>
        ) : (
          <LoginPanel>
            {!initialized ? (
              <p
                role="status"
                className="flex items-center justify-center gap-2 text-[14px] leading-5 text-[#999999] dark:text-stone-400"
              >
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                正在检查网页登录状态…
              </p>
            ) : (
              <p role="alert" className="text-center text-[14px] leading-5 text-[#B44236] dark:text-red-300">
                找不到有效的桌面端登录请求，请从桌面端重新发起。
              </p>
            )}
          </LoginPanel>
        )}
      </LoginCard>
    </div>
  );
}
