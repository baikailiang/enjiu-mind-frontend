"use client";

import { useCallback, useEffect, useRef, useState, type SetStateAction } from "react";

/**
 * 管理端页内视图状态同步到地址栏查询参数。
 * 刷新当前页面时可按地址恢复子页面，浏览器前进/后退也能切换视图。
 */
export function useAdminView<T>(
  fallback: T,
  parse: (params: URLSearchParams) => T,
  serialize: (view: T) => Record<string, string | undefined>,
): [T, (action: SetStateAction<T>) => void] {
  const [view, setViewState] = useState<T>(() => {
    if (typeof window === "undefined") return fallback;
    try {
      return parse(new URLSearchParams(window.location.search));
    } catch {
      return fallback;
    }
  });
  const viewRef = useRef(view);
  viewRef.current = view;
  const fallbackRef = useRef(fallback);
  fallbackRef.current = fallback;
  const parseRef = useRef(parse);
  parseRef.current = parse;
  const serializeRef = useRef(serialize);
  serializeRef.current = serialize;

  const commit = useCallback((next: T) => {
    viewRef.current = next;
    setViewState(next);
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(serializeRef.current(next))) {
      if (value !== undefined && value !== "") params.set(key, value);
    }
    const query = params.toString();
    const current = window.location.pathname + window.location.search;
    const target = window.location.pathname + (query ? `?${query}` : "");
    if (target !== current) window.history.pushState(null, "", target + window.location.hash);
  }, []);

  const setView = useCallback(
    (action: SetStateAction<T>) => {
      const next =
        typeof action === "function"
          ? (action as (current: T) => T)(viewRef.current)
          : action;
      if (next === viewRef.current) return;
      commit(next);
    },
    [commit],
  );

  useEffect(() => {
    const onPopState = () => {
      let next: T;
      try {
        next = parseRef.current(new URLSearchParams(window.location.search));
      } catch {
        next = fallbackRef.current;
      }
      viewRef.current = next;
      setViewState(next);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  return [view, setView];
}
