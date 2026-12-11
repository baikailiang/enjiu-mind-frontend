"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ApiError, login } from "@/lib/api";
import { getToken, saveToken } from "@/lib/auth";
import { APP_NAME } from "@/lib/brand";
import { loadOrgContext, resetOrgContext } from "@/lib/org-context";
import { isOrgAdmin } from "@/lib/settings-sections";
import { cn } from "@/lib/utils";

interface FormErrors {
  username?: string;
  password?: string;
}

const USERNAME_MIN = 3;
const PASSWORD_MIN = 6;

/**
 * 浮动标签输入框：标签常驻在框内左上角，输入内容在其下方。
 *
 * 与「placeholder 当标签」的做法相比，它在已填写状态下标签依然可见，
 * 用户回看表单时不用清空内容才知道这一栏填的是什么。
 */
function FloatingField({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div
        className={cn(
          "relative rounded-xl border bg-white/70 px-4 pb-2.5 pt-3 transition-colors dark:bg-white/5 dark:focus-within:bg-white/10",
          "focus-within:border-brand-500 focus-within:bg-white dark:focus-within:bg-white/10 dark:focus-within:border-brand-400",
          error ? "border-red-300 dark:border-red-800" : "border-black/10 dark:border-white/10"
        )}
      >
        <label
          htmlFor={id}
          className="block text-[12px] font-medium tracking-wide text-slate-500 dark:text-stone-400"
        >
          {label}
        </label>
        {children}
      </div>
      {error && <p className="mt-1.5 px-1 text-xs text-red-500 dark:text-red-400">{error}</p>}
    </div>
  );
}

/** 输入框本体的公共类：去掉边框与内边距，交给外层的 FloatingField 处理 */
const BARE_INPUT =
  "w-full border-0 bg-transparent p-0 text-[16px] text-slate-800 dark:text-stone-200 outline-none " +
  "placeholder:text-slate-300 dark:placeholder:text-stone-600 disabled:cursor-not-allowed disabled:opacity-60";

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

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const [apiError, setApiError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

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
    <div className="flex min-h-screen w-full flex-col lg:flex-row">
      {/* 左半：品牌字标。窄屏时收成顶部一小块，不跟表单抢空间 */}
      <section className="flex shrink-0 items-center justify-center px-6 pb-2 pt-12 lg:w-1/2 lg:px-12 lg:py-0">
        <div className="animate-fade-in text-center lg:text-left">
          <h1
            className={cn(
              "bg-clip-text text-[2.25rem] font-extrabold tracking-tight text-transparent",
              "sm:text-[2.75rem] lg:text-[3.75rem]",
              // 字面的底色由 background-color 提供（bg-clip-text 同样会裁剪它），
              // 渐变只负责那一道高光，两侧收成透明，让底色透出来。
              // 以前把深色写在渐变里，高光扫完必须停在某个位置上，
              // 加上背景默认 repeat，平铺出来的下一道亮带正好落在字中间——
              // 那就是「扫到一半停住不动」的来源。
              "bg-[#1c3a70] dark:bg-[#91b8e2]",
              "bg-[linear-gradient(100deg,transparent_0%,transparent_42%,#dbe9f8_47%,#ffffff_50%,#dbe9f8_53%,transparent_58%,transparent_100%)]",
              // 不平铺：起止位置都在画外，间歇期整块字就是纯深蓝
              "bg-[length:300%_100%] bg-[position:200%_50%] bg-no-repeat",
              // 关掉动效时把渐变整条撤掉，否则 text-transparent 会让字消失
              "animate-text-shine motion-reduce:animate-none motion-reduce:bg-none motion-reduce:text-[#1c3a70] dark:motion-reduce:text-[#91b8e2]"
            )}
          >
            {APP_NAME}
          </h1>
          <p className="mt-3.5 text-sm text-brand-700/90 sm:text-base lg:mt-4 lg:text-[17px] dark:text-brand-300/90">
            打造懂教育 能执行的 AI 知识大脑
          </p>
        </div>
      </section>

      {/* 右半：登录卡片 */}
      <section className="flex flex-1 items-center justify-center px-4 pb-10 pt-4 sm:px-6 lg:py-0">
        <div className="w-full max-w-[468px] animate-fade-in">
          <div className="rounded-[26px] border border-white/70 bg-[#fffdfa]/90 p-8 shadow-[0_20px_60px_-15px_rgba(31,45,70,0.22)] backdrop-blur-xl dark:border-white/10 dark:bg-[#131c28]/90 dark:shadow-[0_20px_60px_-15px_rgba(0,0,0,0.6)] sm:p-10">
            <h2 className="text-center text-[30px] font-bold tracking-tight text-slate-900 dark:text-stone-100">
              登录
            </h2>
            <p className="mt-2 text-center text-[15px] text-slate-500 dark:text-stone-400">
              使用账号和密码登录您的账户
            </p>

            <form onSubmit={onSubmit} method="post" noValidate className="mt-8 space-y-4">
              <FloatingField id="username" label="账号" error={errors.username}>
                <input
                  id="username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  placeholder="请输入用户名"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    clearError("username");
                  }}
                  disabled={submitting}
                  aria-invalid={!!errors.username}
                  aria-describedby={errors.username ? "username-error" : undefined}
                  className={BARE_INPUT}
                />
              </FloatingField>

              <FloatingField id="password" label="密码" error={errors.password}>
                <div className="flex items-center gap-2">
                  <input
                    id="password"
                    name="password"
                    type={showPwd ? "text" : "password"}
                    autoComplete="current-password"
                    placeholder="请输入密码"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      clearError("password");
                    }}
                    disabled={submitting}
                    aria-invalid={!!errors.password}
                    aria-describedby={errors.password ? "password-error" : undefined}
                    className={BARE_INPUT}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd((v) => !v)}
                    tabIndex={-1}
                    aria-label={showPwd ? "隐藏密码" : "显示密码"}
                    className="shrink-0 rounded-md p-1 text-slate-400 transition-colors hover:text-brand-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 dark:focus-visible:ring-brand-400/40 dark:text-stone-500 dark:hover:text-brand-300"
                  >
                    {showPwd ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </FloatingField>

              {apiError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50/80 px-3.5 py-2.5 text-sm text-red-600 dark:border-red-800/60 dark:bg-red-950/50 dark:text-red-300"
                >
                  {apiError}
                </div>
              )}

              <Button
                type="submit"
                disabled={submitting}
                className="mt-1 h-[52px] w-full rounded-xl bg-brand-600 text-base font-semibold text-white shadow-sm transition-colors hover:bg-brand-700 disabled:bg-brand-600/50 dark:bg-brand-700 dark:hover:bg-brand-600 dark:disabled:bg-brand-700/40"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    登录中…
                  </>
                ) : (
                  "登录"
                )}
              </Button>
            </form>
          </div>

          <footer className="mt-7 text-center text-xs text-brand-700/70 dark:text-brand-300/80">
            <p>© 2026 河南恩久科技信息有限公司</p>
          </footer>
        </div>
      </section>
    </div>
  );
}
