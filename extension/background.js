const ALLOWED_ORIGINS = new Set([
  "http://127.0.0.1:4000",
  "http://localhost:4000",
]);

chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
  if (!sender.origin || !ALLOWED_ORIGINS.has(sender.origin)) {
    return;
  }
  if (message?.type === "enjiu-ping") {
    chrome.storage.local
      .get(["enjiu_ext_token", "enjiu_ext_username"])
      .then((stored) =>
        sendResponse({
          installed: true,
          loggedIn: Boolean(stored.enjiu_ext_token),
          username: stored.enjiu_ext_username || "",
          version: chrome.runtime.getManifest().version,
        }),
      )
      .catch(() => sendResponse({ installed: true, loggedIn: false }));
    return true;
  }

  if (message?.type === "enjiu-connect") {
    const code = String(message.code || "").trim();
    const apiBase = String(message.apiBase || "").replace(/\/+$/, "");
    if (!code || !/^https?:\/\//i.test(apiBase)) {
      sendResponse({ ok: false, error: "连接参数不正确" });
      return false;
    }
    fetch(`${apiBase}/api/v1/capture/connect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    })
      .then(async (response) => {
        const payload = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(payload?.detail || "连接码已失效");
        }
        await chrome.storage.local.set({
          enjiu_ext_token: payload.access_token,
          enjiu_ext_username: payload.user?.username || "",
          enjiu_ext_api: apiBase,
        });
        sendResponse({
          ok: true,
          username: payload.user?.username || "",
        });
      })
      .catch((error) =>
        sendResponse({ ok: false, error: error.message || "连接失败" }),
      );
    return true;
  }

  return false;
});
