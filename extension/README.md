# 恩久AI 知识收藏扩展（一期）

把当前网页、选中文字、页面图片或链接保存到知识库。保存后走现有导入管线，
自动切分、向量化、生成概览和知识地图，并纳入智能专题。

## 本地安装

1. 打开 Chrome / Edge 的扩展管理页：
   - Chrome：`chrome://extensions`
   - Edge：`edge://extensions`
2. 打开「开发者模式」；
3. 点「加载已解压的扩展程序」，选择本目录 `extension/`；
4. 点击工具栏里的扩展图标。

## 首次使用

1. 打开项目 `系统设置 → 浏览器插件`；
2. 点“安装插件”。未配置商店地址时，开发态按下面步骤加载：
   - 打开 `chrome://extensions`；
   - 打开开发者模式；
   - 加载已解压的扩展程序，选择本目录 `extension/`；
   - 把页面里显示的扩展 ID 配到后端 `BROWSER_EXTENSION_ID`；
3. 安装后回到项目页面点“刷新状态”，再点“连接当前账号”；
4. 扩展会自动保存登录令牌，之后打开网页点扩展图标即可保存。

也可以在扩展弹窗里手动登录并选择默认知识库、目录、可见范围。

## 项目内安装与连接

项目页面：`/settings/browser`

后端需要配置：

```env
BROWSER_EXTENSION_ID=上架后的扩展 ID
BROWSER_EXTENSION_CHROME_STORE_URL=https://chromewebstore.google.com/detail/...
BROWSER_EXTENSION_EDGE_STORE_URL=https://microsoftedge.microsoft.com/addons/detail/...
```

页面会：

- 根据浏览器跳转对应商店；
- 通过 `externally_connectable` 检测扩展是否安装；
- 生成一次性连接码，扩展用它换取 JWT，不需要用户在插件里重复输密码。

## 权限说明

- `activeTab`：只在点击扩展时读取当前页面；
- `scripting`：提取当前页面正文/选中文字/图片地址；
- `storage`：保存登录令牌和默认连接设置；
- `host_permissions`：只允许访问本地后端。

扩展不读取浏览历史，不保存账号密码，不后台自动采集页面。

## 生产部署

- 修改 `manifest.json` 的 `host_permissions`，加入生产 API 域名；
- 修改 `manifest.json` 的 `externally_connectable.matches` 和 `background.js` 的
  `ALLOWED_ORIGINS`，加入生产知识库域名；
- 生产环境必须使用 HTTPS；
- 后端账号密码只用于换取短时 JWT，不落扩展存储；退出登录会清除令牌；
- 微信、小红书等页面结构变化时，正文提取可能退化，需要按平台补充规则。
