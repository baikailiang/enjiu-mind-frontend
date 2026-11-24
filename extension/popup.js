const DEFAULT_API_BASE = "http://127.0.0.1:8000";
const DEFAULT_WEB_BASE = "http://127.0.0.1:4000";

const state = {
  token: "",
  username: "",
  apiBase: DEFAULT_API_BASE,
  webBase: DEFAULT_WEB_BASE,
  targets: [],
  page: null,
  mode: "page",
  saving: false,
};

const $ = (id) => document.getElementById(id);

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function show(view) {
  for (const id of ["loginView", "mainView"]) {
    $(id).classList.toggle("hidden", id !== view);
  }
  $("logout").classList.toggle("hidden", view !== "mainView");
}

function normalizeBase(value, fallback) {
  const raw = String(value || "").trim() || fallback;
  return raw.replace(/\/+$/, "");
}

async function loadStored() {
  const stored = await chrome.storage.local.get([
    "enjiu_ext_token",
    "enjiu_ext_username",
    "enjiu_ext_api",
    "enjiu_ext_web",
  ]);
  state.token = stored.enjiu_ext_token || "";
  state.username = stored.enjiu_ext_username || "";
  state.apiBase = normalizeBase(stored.enjiu_ext_api, DEFAULT_API_BASE);
  state.webBase = normalizeBase(stored.enjiu_ext_web, DEFAULT_WEB_BASE);
  $("apiBase").value = state.apiBase;
  $("webBase").value = state.webBase;
  $("account").textContent = state.username
    ? `恩久AI · ${state.username}`
    : "恩久AI";
}

async function api(path, options = {}) {
  const headers = {
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(options.headers || {}),
  };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const response = await fetch(`${state.apiBase}/api/v1${path}`, {
    ...options,
    headers,
  });
  if (response.status === 401) {
    await logout(true);
    throw new Error("登录已过期，请重新登录");
  }
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    throw new Error(payload?.detail || `请求失败（${response.status}）`);
  }
  return payload;
}

async function login() {
  const username = $("username").value.trim();
  const password = $("password").value;
  $("loginError").textContent = "";
  if (!username || !password) {
    $("loginError").textContent = "请输入账号和密码";
    return;
  }
  $("loginBtn").disabled = true;
  try {
    const response = await fetch(`${state.apiBase}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ username, password }).toString(),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(payload?.detail || "登录失败");
    }
    state.token = payload.access_token;
    state.username = username;
    await chrome.storage.local.set({
      enjiu_ext_token: state.token,
      enjiu_ext_username: state.username,
    });
    $("password").value = "";
    $("account").textContent = `恩久AI · ${username}`;
    show("mainView");
    await enterMain();
  } catch (error) {
    $("loginError").textContent = error.message || "登录失败";
  } finally {
    $("loginBtn").disabled = false;
  }
}

async function logout(clearView = true) {
  state.token = "";
  state.username = "";
  state.targets = [];
  state.page = null;
  await chrome.storage.local.remove(["enjiu_ext_token", "enjiu_ext_username"]);
  $("account").textContent = "恩久AI";
  if (clearView) {
    show("loginView");
    $("username").focus();
  }
}

function folderOptions(kbId, selectedId) {
  const kb = state.targets.find((item) => item.id === Number(kbId));
  const folders = kb?.folders || [];
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const pathOf = (folder) => {
    const names = [folder.name];
    let parent = folder.parent_id;
    let guard = 0;
    while (parent && byId.has(parent) && guard < 8) {
      names.unshift(byId.get(parent).name);
      parent = byId.get(parent).parent_id;
      guard += 1;
    }
    return names.join(" / ");
  };
  const options = ['<option value="">根目录</option>'];
  for (const folder of folders) {
    options.push(
      `<option value="${folder.id}">${escapeHtml(pathOf(folder))}</option>`,
    );
  }
  $("folderSelect").innerHTML = options.join("");
  $("folderSelect").value = selectedId ? String(selectedId) : "";
}

function renderTargets(defaults = {}) {
  const kbs = state.targets;
  if (!kbs.length) {
    $("kbSelect").innerHTML = '<option value="">没有可写知识库</option>';
    $("folderSelect").innerHTML = '<option value="">根目录</option>';
    $("saveBtn").disabled = true;
    return;
  }
  $("saveBtn").disabled = false;
  $("kbSelect").innerHTML = kbs
    .map((kb) => `<option value="${kb.id}">${escapeHtml(kb.name)}</option>`)
    .join("");
  const preferred =
    defaults.kb_id && kbs.some((kb) => kb.id === defaults.kb_id)
      ? defaults.kb_id
      : kbs[0].id;
  $("kbSelect").value = String(preferred);
  folderOptions(preferred, defaults.folder_id);
  $("visibilitySelect").value = defaults.visibility === "kb" ? "kb" : "private";
}

async function loadTargets() {
  const payload = await api("/capture/targets");
  state.targets = payload.items || [];
  renderTargets(payload.default || {});
}

async function extractCurrentPage() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !/^https?:/i.test(tab.url || "")) {
    throw new Error("当前页面不支持保存");
  }
  const [injection] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: extractFromPage,
  });
  const page = injection?.result;
  if (!page) throw new Error("没有读取到页面内容");
  state.page = page;
  state.mode = "page";
  $("pageTitle").textContent = page.title || "未命名页面";
  try {
    const host = new URL(page.url).hostname;
    $("pageMeta").textContent = `${host}${page.publishedAt ? ` · ${page.publishedAt}` : ""}`;
  } catch {
    $("pageMeta").textContent = page.url || "";
  }
  renderModes();
  updateModeHint();
}

function extractFromPage() {
  const meta = (selector) => {
    const node = document.querySelector(selector);
    return node?.getAttribute("content") || "";
  };
  const pick =
    document.querySelector("article, main, [role='main']") || document.body;
  const clone = pick.cloneNode(true);
  clone
    .querySelectorAll(
      "script,style,noscript,nav,footer,aside,form,button,svg,iframe,template",
    )
    .forEach((node) => node.remove());
  const html = clone.innerHTML.slice(0, 1100000);
  const selection = (window.getSelection()?.toString() || "").slice(0, 600000);
  let imageUrl = "";
  const selected = window.getSelection();
  if (selected && selected.anchorNode) {
    const anchor =
      selected.anchorNode.nodeType === 1
        ? selected.anchorNode
        : selected.anchorNode.parentElement;
    const image =
      anchor?.closest?.("img") || anchor?.querySelector?.("img") || null;
    if (image) imageUrl = image.currentSrc || image.src || "";
  }
  if (!imageUrl) {
    const images = Array.from(pick.querySelectorAll("img"))
      .map((image) => ({
        src: image.currentSrc || image.src || "",
        width: image.naturalWidth || image.width || 0,
        height: image.naturalHeight || image.height || 0,
      }))
      .filter((item) => /^https?:/i.test(item.src) && item.width >= 200)
      .sort((a, b) => b.width * b.height - a.width * a.height);
    imageUrl = images[0]?.src || "";
  }
  return {
    title: document.title || "",
    url: location.href,
    author: meta("meta[name='author']") || meta("meta[property='article:author']"),
    publishedAt:
      meta("meta[property='article:published_time']") ||
      meta("meta[name='publishdate']"),
    selection,
    html,
    text: (pick.innerText || "").slice(0, 600000),
    imageUrl,
  };
}

function renderModes() {
  const page = state.page;
  for (const button of document.querySelectorAll(".mode")) {
    const mode = button.dataset.mode;
    let disabled = false;
    if (mode === "selection") disabled = !page.selection.trim();
    if (mode === "image") disabled = !page.imageUrl;
    button.disabled = disabled;
    button.classList.toggle("on", state.mode === mode);
    if (disabled && state.mode === mode) state.mode = "page";
  }
  document
    .querySelectorAll(".mode")
    .forEach((button) =>
      button.classList.toggle("on", button.dataset.mode === state.mode),
    );
}

function updateModeHint() {
  const page = state.page;
  const hints = {
    page: "保存当前页面正文",
    selection: page?.selection
      ? `将保存 ${page.selection.length} 个选中字符`
      : "当前页面没有选中文字",
    image: page?.imageUrl ? "保存页面中识别到的图片" : "当前页面没有可用图片",
    link: "只保存标题和链接",
  };
  $("modeHint").textContent = hints[state.mode] || "";
}

async function save() {
  if (state.saving || !state.page) return;
  const kbId = Number($("kbSelect").value);
  if (!kbId) {
    $("saveError").textContent = "请选择目标知识库";
    return;
  }
  state.saving = true;
  $("saveBtn").disabled = true;
  $("saveBtn").textContent = "保存中…";
  $("saveError").textContent = "";
  $("success").classList.add("hidden");
  const folderId = $("folderSelect").value
    ? Number($("folderSelect").value)
    : null;
  const visibility = $("visibilitySelect").value;
  const page = state.page;
  const payload = {
    client_capture_id:
      (crypto.randomUUID && crypto.randomUUID()) ||
      `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    capture_type: state.mode,
    kb_id: kbId,
    folder_id: folderId,
    visibility,
    source_url: page.url,
    canonical_url: page.url,
    title: page.title,
    author: page.author || "",
    published_at: page.publishedAt || "",
    metadata: {
      extension: "enjiu-capture",
      extension_version: "0.1.0",
    },
  };
  if (state.mode === "page") {
    payload.content_html = page.html;
    payload.content_text = page.text;
  } else if (state.mode === "selection") {
    payload.content_text = page.selection;
  } else if (state.mode === "image") {
    payload.image_url = page.imageUrl;
  } else {
    payload.content_text = `链接：${page.url}`;
  }
  try {
    await api("/capture/settings", {
      method: "PUT",
      body: JSON.stringify({
        default_kb_id: kbId,
        default_folder_id: folderId,
        default_visibility: visibility,
      }),
    });
    const result = await api("/capture", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    const kbName = result.kb_name || "知识库";
    $("successTitle").textContent = result.duplicate
      ? "内容已存在"
      : "已保存到知识库";
    $("successMeta").textContent = result.duplicate
      ? `已命中「${result.kb_name}」中的原文档`
      : `${kbName} · 正在后台导入`;
    $("openKb").href = `${state.webBase}/knowledge/${result.kb_id}`;
    $("success").classList.remove("hidden");
  } catch (error) {
    $("saveError").textContent = error.message || "保存失败";
  } finally {
    state.saving = false;
    $("saveBtn").disabled = false;
    $("saveBtn").textContent = "保存到知识库";
  }
}

async function enterMain() {
  show("mainView");
  $("pageTitle").textContent = "正在读取页面…";
  $("pageMeta").textContent = "";
  $("saveError").textContent = "";
  $("success").classList.add("hidden");
  try {
    await Promise.all([loadTargets(), extractCurrentPage()]);
  } catch (error) {
    $("saveError").textContent = error.message || "读取页面失败";
  }
}

async function saveConnectionSettings() {
  state.apiBase = normalizeBase($("apiBase").value, DEFAULT_API_BASE);
  state.webBase = normalizeBase($("webBase").value, DEFAULT_WEB_BASE);
  $("apiBase").value = state.apiBase;
  $("webBase").value = state.webBase;
  await chrome.storage.local.set({
    enjiu_ext_api: state.apiBase,
    enjiu_ext_web: state.webBase,
  });
  if (state.token) {
    try {
      await loadTargets();
    } catch (error) {
      $("saveError").textContent = error.message || "连接失败";
    }
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  await loadStored();
  $("loginBtn").addEventListener("click", login);
  $("password").addEventListener("keydown", (event) => {
    if (event.key === "Enter") login();
  });
  $("logout").addEventListener("click", () => logout(true));
  $("settingsToggle").addEventListener("click", () =>
    $("settingsPanel").classList.toggle("hidden"),
  );
  $("saveSettings").addEventListener("click", saveConnectionSettings);
  $("kbSelect").addEventListener("change", () => {
    folderOptions($("kbSelect").value, null);
  });
  for (const button of document.querySelectorAll(".mode")) {
    button.addEventListener("click", () => {
      if (button.disabled) return;
      state.mode = button.dataset.mode;
      renderModes();
      updateModeHint();
    });
  }
  $("saveBtn").addEventListener("click", save);

  if (!state.token) {
    show("loginView");
    $("username").focus();
    return;
  }
  await enterMain();
});
