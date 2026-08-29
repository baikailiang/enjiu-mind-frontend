"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Loader2, Lock, User } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Logo } from "@/components/shared/logo";
import { ApiError, login } from "@/lib/api";
import { saveToken } from "@/lib/auth";

interface FormErrors {
  username?: string;
  password?: string;
}

const USERNAME_MIN = 3;
const PASSWORD_MIN = 6;

export default function LoginPage() {
  const router = useRouter();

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
      router.push("/dashboard");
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
    <div className="w-full max-w-md animate-fade-in">
      {/* Logo + 标题 */}
      <div className="flex flex-col items-center text-center">
        <Logo size="lg" className="drop-shadow-md" />
        <h1 className="mt-5 text-3xl font-bold tracking-tight text-blue-900 sm:text-4xl">
          恩久智脑
        </h1>
      </div>

      {/* 表单卡片 */}
      <div className="mt-8 rounded-2xl border border-blue-100/80 bg-white/80 p-6 shadow-xl shadow-blue-200/40 backdrop-blur-xl sm:p-8">
        <h2 className="mb-6 text-lg font-semibold text-blue-900">账号登录</h2>

        <form onSubmit={onSubmit} noValidate className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="username" className="text-slate-600">
              账号
            </Label>
            <div className="relative">
              <User
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-blue-400"
                aria-hidden
              />
              <Input
                id="username"
                name="username"
                type="text"
                autoComplete="username"
                inputMode="text"
                placeholder="请输入用户名"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  clearError("username");
                }}
                disabled={submitting}
                aria-invalid={!!errors.username}
                aria-describedby={errors.username ? "username-error" : undefined}
                className="h-11 border-blue-200 bg-blue-50/60 pl-9 text-slate-800 placeholder:text-slate-400 focus-visible:border-blue-500 focus-visible:ring-blue-400/30"
              />
            </div>
            {errors.username && (
              <p id="username-error" className="text-xs text-red-500">
                {errors.username}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="password" className="text-slate-600">
              密码
            </Label>
            <div className="relative">
              <Lock
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-blue-400"
                aria-hidden
              />
              <Input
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
                className="h-11 border-blue-200 bg-blue-50/60 pl-9 pr-10 text-slate-800 placeholder:text-slate-400 focus-visible:border-blue-500 focus-visible:ring-blue-400/30"
              />
              <button
                type="button"
                onClick={() => setShowPwd((v) => !v)}
                tabIndex={-1}
                aria-label={showPwd ? "隐藏密码" : "显示密码"}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-blue-400 transition-colors hover:bg-blue-100/60 hover:text-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-400/40"
              >
                {showPwd ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
            {errors.password && (
              <p id="password-error" className="text-xs text-red-500">
                {errors.password}
              </p>
            )}
          </div>

          {apiError && (
            <div
              role="alert"
              className="rounded-md border border-red-300/50 bg-red-50 px-3 py-2 text-sm text-red-600"
            >
              {apiError}
            </div>
          )}

          <Button
            type="submit"
            disabled={submitting}
            className="h-11 w-full bg-gradient-to-r from-blue-600 to-indigo-600 text-base font-semibold text-white shadow-md shadow-blue-400/30 transition-all hover:from-blue-700 hover:to-indigo-700 hover:shadow-blue-400/50 disabled:from-slate-400 disabled:to-slate-400 disabled:shadow-none"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                登录中…
              </>
            ) : (
              "登 录"
            )}
          </Button>
        </form>
      </div>

      {/* 底部版权 */}
      <footer className="mt-8 text-center text-xs text-blue-400/70">
        <p>© 2026 河南恩久科技信息有限公司</p>
      </footer>
    </div>
  );
}
