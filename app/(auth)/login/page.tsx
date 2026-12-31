"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import {
  LOGIN_FIELD,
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
import { ApiError, login } from "@/lib/api";
import { getToken, saveToken } from "@/lib/auth";
import { loadOrgContext, resetOrgContext } from "@/lib/org-context";
import { isOrgAdmin } from "@/lib/settings-sections";
import { cn } from "@/lib/utils";

interface FormErrors {
  username?: string;
  password?: string;
}

const USERNAME_MIN = 3;
const PASSWORD_MIN = 6;

export default function LoginPage() {
  const router = useRouter();

  // 已登录用户直接进对应首页：组织管理员进学校管理端，其余进权限说明页。
  // 退出登录时 clearAuth() 会先清 token 再跳这里，不会被这个 effect 弹回去。
  useEffect(() => {
    if (!getToken()) return;
    let alive = true;
    void loadOrgContext().then((ctx) => {
      if (alive) router.replace(isOrgAdmin(ctx) ? "/admin" : "/no-access");
    });
    return () => {
      alive = false;
    };
  }, [router]);

  const [tab, setTab] = useState<LoginTabKey>("account");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FormErrors>({});
  const [apiError, setApiError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  function toast(text: string) {
    setNotice(text);
    clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 2200);
  }

  function validate(): FormErrors {
    const e: FormErrors = {};
    const u = username.trim();
    if (!u) e.username = "请输入账号";
    else if (u.length < USERNAME_MIN) e.username = `账号至少 ${USERNAME_MIN} 个字符`;

    if (!password) e.password = "请输入密码";
    else if (password.length < PASSWORD_MIN) e.password = `密码至少 ${PASSWORD_MIN} 个字符`;
    else if (password.length > 64) e.password = "密码最多 64 个字符";

    return e;
  }

  function clearError(field: keyof FormErrors) {
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  }

  function switchTab(next: LoginTabKey) {
    setTab(next);
    setApiError(null);
    setErrors({});
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setApiError(null);

    const v = validate();
    setErrors(v);
    if (Object.keys(v).length > 0) return;

    setSubmitting(true);
    try {
      const data = await login(username.trim(), password);
      saveToken(data.access_token);
      // 换账号登录必须清掉上一个账号的组织上下文缓存 —— 否则侧边栏会按
      // 上一个账号的身份渲染（如普通管理员看到管理员入口）
      resetOrgContext();
      // 组织管理员（owner/admin）直接进学校管理端；普通成员进权限说明页
      const ctx = await loadOrgContext();
      router.push(isOrgAdmin(ctx) ? "/admin" : "/no-access");
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        setApiError(err.status === 401 ? "账号或密码错误" : err.message);
      } else {
        setApiError("网络异常，请稍后重试");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen w-full items-center justify-center px-4 pt-10 pb-[68px]">
      <LoginCard>
        <LoginBrand />
        <LoginTabs value={tab} onChange={switchTab} />

        {tab === "wechat" && (
          <LoginPanel>
            <LoginQr name="微信" />
          </LoginPanel>
        )}
        {tab === "dingtalk" && (
          <LoginPanel>
            <LoginQr name="钉钉" />
          </LoginPanel>
        )}
        {tab === "account" && (
          <LoginPanel>
            <form onSubmit={onSubmit} method="post" noValidate className="flex w-full flex-col">
              <input
                id="username"
                name="username"
                type="text"
                autoComplete="username"
                placeholder="请输入登录账号"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  clearError("username");
                }}
                disabled={submitting}
                aria-invalid={!!errors.username || undefined}
                className={cn(
                  LOGIN_FIELD,
                  errors.username && "ring-2 ring-red-300 dark:ring-red-800"
                )}
              />
              {errors.username && (
                <p className="mt-1.5 text-[12px] leading-4 text-[#B44236] dark:text-red-300">
                  {errors.username}
                </p>
              )}

              <div className="mt-5">
                <LoginPasswordInput
                  id="password"
                  value={password}
                  onChange={(value) => {
                    setPassword(value);
                    clearError("password");
                  }}
                  disabled={submitting}
                  invalid={!!errors.password}
                  placeholder="请输入登录密码"
                />
                {errors.password && (
                  <p className="mt-1.5 text-[12px] leading-4 text-[#B44236] dark:text-red-300">
                    {errors.password}
                  </p>
                )}
              </div>

              {apiError && <LoginError>{apiError}</LoginError>}

              <LoginButton
                busy={submitting}
                disabled={!username.trim() || !password}
                className="mt-[30px]"
              >
                {submitting ? "登录中…" : "登录"}
              </LoginButton>
            </form>
          </LoginPanel>
        )}

        <LoginSso onClick={() => toast("单点登录（SSO）暂未开放，敬请期待")} />
      </LoginCard>

      {/* 轻提示 toast */}
      {notice && (
        <div
          role="status"
          className="fixed bottom-8 left-1/2 z-50 -translate-x-1/2 rounded-full bg-[#222222]/90 px-4 py-2 text-[13px] text-white shadow-lg dark:bg-white/[0.16]"
        >
          {notice}
        </div>
      )}
    </div>
  );
}
