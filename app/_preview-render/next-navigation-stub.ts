/**
 * 预览用：把 `next/navigation` 换成纯内存实现。
 *
 * 目的只是「在普通浏览器里把组件渲染出来截图」，不模拟真实路由。
 * 入口在 render 之前调 `__previewSetRoute()` 设定当前路径与路由参数，
 * 组件里的 `usePathname()` / `useParams()` 就能拿到值。
 */
let pathname = "/";
let params: Record<string, string> = {};
const noop = () => {};

export function __previewSetRoute(nextPath: string, nextParams: Record<string, string> = {}) {
  pathname = nextPath;
  params = nextParams;
}

export function usePathname() {
  return pathname;
}

export function useParams() {
  return params;
}

export function useRouter() {
  return {
    push: noop,
    replace: noop,
    back: noop,
    forward: noop,
    refresh: noop,
    prefetch: noop,
  };
}

export function useSearchParams() {
  return new URLSearchParams();
}

export function notFound(): never {
  throw new Error("notFound()：路由段不在 settings-sections 里");
}

export function redirect(): never {
  throw new Error("redirect()：预览里不模拟重定向");
}
