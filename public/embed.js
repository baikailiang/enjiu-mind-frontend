/**
 * 恩久 AI 浮窗嵌入脚本。
 *
 * 用法：
 * <script src="https://<前端域名>/embed.js"
 *         data-token="<应用访问令牌>"
 *         data-position="right"
 *         data-color="#0f766e"></script>
 *
 * 图标、颜色、默认位置以应用「显示设置」为准；data-* 只作为加载前的兜底。
 */
(function () {
  var script = document.currentScript;
  if (!script) return;
  var token = script.getAttribute("data-token");
  if (!token) return;
  var origin = new URL(script.src, window.location.href).origin;

  var side = script.getAttribute("data-position") === "left" ? "left" : "right";
  var vside = "bottom";
  var offsetX = 24;
  var offsetY = 24;
  var color = script.getAttribute("data-color") || "#0f766e";
  var title = script.getAttribute("data-title") || "在线助手";
  var icon = "";
  var draggable = false;
  var DEFAULT_ICON_SVG =
    '<svg viewBox="0 0 32 32" width="26" height="26" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:middle">' +
    '<rect x="7.5" y="11.5" width="17" height="12.5" rx="6"/>' +
    '<path d="M16 5v6.5"/><circle cx="16" cy="4" r="1.4" fill="#fff" stroke="none"/>' +
    '<path d="M12.8 17.2h.01M19.2 17.2h.01"/><path d="M13.5 20.6h5"/></svg>';
  var storageKey = "enjiu-float-pos:" + token;

  function clampOffset(value) {
    var number = Number(value);
    if (!isFinite(number)) return 24;
    return Math.max(0, Math.min(500, number));
  }

  var button = document.createElement("button");
  button.type = "button";
  button.setAttribute("aria-label", title);
  button.innerHTML = DEFAULT_ICON_SVG;
  button.style.cssText = [
    "position:fixed",
    "z-index:2147483000",
    "width:56px",
    "height:56px",
    "border:0",
    "border-radius:999px",
    "cursor:pointer",
    "font-size:24px",
    "line-height:56px",
    "text-align:center",
    "color:#fff",
    "box-shadow:0 10px 30px rgba(15,23,42,.25)",
    "touch-action:none",
  ].join(";");

  var panel = document.createElement("div");
  panel.style.cssText = [
    "position:fixed",
    "z-index:2147483000",
    "display:none",
    "width:380px",
    "max-width:calc(100vw - 32px)",
    "height:600px",
    "max-height:calc(100vh - 120px)",
    "background:#fff",
    "border-radius:16px",
    "overflow:hidden",
    "box-shadow:0 20px 50px rgba(15,23,42,.3)",
  ].join(";");

  var iframe = document.createElement("iframe");
  iframe.src = origin + "/embed/" + encodeURIComponent(token) + "?float=1";
  iframe.title = title;
  iframe.style.cssText = "width:100%;height:100%;border:0;display:block;";
  iframe.setAttribute("loading", "lazy");
  panel.appendChild(iframe);

  var dragged = null;

  function applyColor() {
    button.style.background = color;
    if (icon) {
      button.style.backgroundImage = "url(" + JSON.stringify(icon) + ")";
      button.style.backgroundSize = "cover";
      button.style.backgroundPosition = "center";
      button.textContent = "";
    }
  }

  function applyPosition() {
    var saved = null;
    try {
      saved = JSON.parse(window.localStorage.getItem(storageKey) || "null");
    } catch (e) {
      saved = null;
    }
    if (saved && typeof saved.left === "number" && typeof saved.top === "number") {
      button.style.left = saved.left + "px";
      button.style.top = saved.top + "px";
      button.style.right = "auto";
      button.style.bottom = "auto";
      side = saved.left + 56 / 2 < window.innerWidth / 2 ? "left" : "right";
      vside = saved.top + 56 / 2 < window.innerHeight / 2 ? "top" : "bottom";
    } else {
      button.style.left = "auto";
      button.style.top = "auto";
      button.style.right = "auto";
      button.style.bottom = "auto";
      button.style[side] = clampOffset(offsetX) + "px";
      button.style[vside] = clampOffset(offsetY) + "px";
    }
    positionPanel();
  }

  function positionPanel() {
    panel.style.left = "auto";
    panel.style.right = "auto";
    panel.style.top = "auto";
    panel.style.bottom = "auto";
    panel.style[side] = "24px";
    panel.style[vside === "top" ? "top" : "bottom"] = "92px";
  }

  var opened = false;
  function toggle() {
    opened = !opened;
    panel.style.display = opened ? "block" : "none";
    if (icon) {
      button.style.backgroundImage = opened ? "none" : "url(" + JSON.stringify(icon) + ")";
      button.textContent = opened ? "×" : "";
    } else {
      button.innerHTML = opened ? "×" : DEFAULT_ICON_SVG;
    }
  }
  button.addEventListener("click", function () {
    if (dragged && dragged.moved) return;
    toggle();
  });

  function onPointerDown(event) {
    if (!draggable) return;
    var rect = button.getBoundingClientRect();
    dragged = {
      moved: false,
      startX: event.clientX,
      startY: event.clientY,
      left: rect.left,
      top: rect.top,
    };
    if (button.setPointerCapture && event.pointerId !== undefined) {
      button.setPointerCapture(event.pointerId);
    }
  }

  function onPointerMove(event) {
    if (!dragged) return;
    var dx = event.clientX - dragged.startX;
    var dy = event.clientY - dragged.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragged.moved = true;
    if (!dragged.moved) return;
    var left = Math.max(8, Math.min(window.innerWidth - 64, dragged.left + dx));
    var top = Math.max(8, Math.min(window.innerHeight - 64, dragged.top + dy));
    button.style.left = left + "px";
    button.style.top = top + "px";
    button.style.right = "auto";
    button.style.bottom = "auto";
  }

  function onPointerUp() {
    if (!dragged) return;
    if (dragged.moved) {
      var rect = button.getBoundingClientRect();
      side = rect.left + rect.width / 2 < window.innerWidth / 2 ? "left" : "right";
      vside = rect.top + rect.height / 2 < window.innerHeight / 2 ? "top" : "bottom";
      positionPanel();
      try {
        window.localStorage.setItem(
          storageKey,
          JSON.stringify({ left: rect.left, top: rect.top })
        );
      } catch (e) {
        // 隐私模式下不记忆位置
      }
      // 拖拽结束时不要触发一次点击
      window.setTimeout(function () {
        if (dragged) dragged.moved = false;
      }, 0);
    }
    dragged = null;
  }

  button.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);

  window.addEventListener("message", function (event) {
    if (event.source !== iframe.contentWindow) return;
    var data = event.data || {};
    if (data.type !== "enjiu-embed-height") return;
    var height = Math.max(320, Math.min(760, Number(data.height) || 600));
    panel.style.height = height + "px";
  });

  applyColor();
  applyPosition();
  document.body.appendChild(button);
  document.body.appendChild(panel);

  function applyConfig(app) {
    if (!app) return;
    if (app.theme_color) color = app.theme_color;
    if (app.name) title = app.name;
    if (app.float_icon_url) icon = app.float_icon_url;
    if (app.float_position) {
      side = app.float_position.side === "left" ? "left" : "right";
      vside = app.float_position.vside === "top" ? "top" : "bottom";
      offsetX = app.float_position.offsetX;
      offsetY = app.float_position.offsetY;
    }
    draggable = app.float_draggable === true;
    button.setAttribute("aria-label", title);
    iframe.title = title;
    applyColor();
    applyPosition();
  }

  fetch(origin + "/api/v1/public/apps/" + encodeURIComponent(token))
    .then(function (response) {
      return response.ok ? response.json() : null;
    })
    .then(applyConfig)
    .catch(function () {
      // 配置读取失败时沿用脚本属性里的兜底值
    });
})();
