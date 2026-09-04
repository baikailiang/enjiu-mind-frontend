# 恩久智脑 (Enjiu Mind) - 前端

> 河南恩久科技信息有限公司 · AI 后端管理平台管理端 UI

基于 **Next.js (App Router) + TypeScript + Tailwind CSS + shadcn/ui** 构建的管理后台前端，为“恩久智脑”平台提供智能体、知识库、模型、技能、工具等模块的可视化运营界面。

## 技术栈

| 类别         | 技术                                   |
| ------------ | -------------------------------------- |
| 框架         | Next.js 14+ (App Router)               |
| 语言         | TypeScript 5.x                         |
| 样式         | Tailwind CSS 3.x                       |
| 组件库       | shadcn/ui (基于 Radix UI)              |
| 状态管理     | Zustand / React Query                  |
| 表单         | react-hook-form + zod                  |
| HTTP 客户端  | axios / fetch                          |
| 图标         | lucide-react                           |
| 代码规范     | ESLint + Prettier                      |
| 包管理       | pnpm（推荐） / npm / yarn              |

## 目录结构

```
enjiu-mind-frontend/
├── app/                                # Next.js App Router 根目录
│   ├── layout.tsx                      # 全局布局（根 layout）
│   ├── page.tsx                        # 根页面（可重定向至登录或控制台）
│   ├── globals.css                     # 全局样式（Tailwind 入口）
│   ├── loading.tsx                     # 全局 loading
│   ├── error.tsx                       # 全局错误边界
│   ├── not-found.tsx                   # 404 页面
│   │
│   ├── (auth)/                         # 路由分组：鉴权相关
│   │   ├── layout.tsx
│   │   ├── login/
│   │   │   └── page.tsx
│   │   └── register/
│   │       └── page.tsx
│   │
│   ├── (dashboard)/                    # 路由分组：控制台（带侧边栏布局）
│   │   ├── layout.tsx                  # 控制台布局（侧边栏 / 顶栏）
│   │   ├── dashboard/
│   │   │   └── page.tsx                # 概览首页
│   │   ├── agents/                     # 智能体管理
│   │   │   ├── page.tsx
│   │   │   └── [id]/
│   │   │       └── page.tsx
│   │   ├── knowledge/                  # 知识库管理
│   │   │   ├── page.tsx
│   │   │   └── [id]/
│   │   │       └── page.tsx
│   │   ├── models/                     # 模型管理
│   │   │   └── page.tsx
│   │   ├── skills/                     # 技能管理
│   │   │   └── page.tsx
│   │   └── settings/                   # 系统设置
│   │       └── page.tsx
│   │
│   └── api/                            # BFF / 路由处理器（按需）
│       └── ...
│
├── components/                         # 通用组件
│   ├── ui/                             # shadcn/ui 基础组件（Button、Input、Dialog...）
│   ├── layout/                         # 布局相关（Sidebar、Header、Footer）
│   └── shared/                         # 业务通用组件（DataTable、FormFields...）
│
├── lib/                                # 工具与基础库
│   ├── utils.ts                        # cn() 等工具方法
│   ├── api.ts                          # axios 实例 / 拦截器
│   ├── auth.ts                         # 登录态、Token 工具
│   └── format.ts                       # 通用格式化方法
│
├── hooks/                              # 自定义 React Hooks
│   ├── use-auth.ts
│   ├── use-debounce.ts
│   └── ...
│
├── types/                              # 全局类型声明
│   ├── api.d.ts
│   ├── user.d.ts
│   └── ...
│
├── styles/                             # 额外样式（如有）
│
├── public/                             # 静态资源
│   ├── images/
│   ├── icons/
│   └── favicon.ico
│
├── .env.example                        # 环境变量样例
├── .eslintrc.json                      # ESLint 配置
├── .gitignore
├── .prettierrc                         # Prettier 配置
├── next.config.js                      # Next.js 配置
├── tailwind.config.ts                  # Tailwind 配置
├── postcss.config.js                   # PostCSS 配置
├── tsconfig.json                       # TypeScript 配置
├── components.json                     # shadcn/ui 配置
├── package.json
├── pnpm-lock.yaml
└── README.md
```

## 快速开始

### 1. 环境要求

- Node.js 18.17+ （推荐 20 LTS）
- 包管理器：pnpm（推荐）/ npm / yarn

### 2. 安装依赖

```bash
pnpm install
# 或
npm install
```

### 3. 配置环境变量

```bash
cp .env.example .env.local
# 编辑 .env.local，填入后端 API 地址等
```

### 4. 启动开发服务器

```bash
pnpm dev
# 默认运行在 http://localhost:4000
```

### 5. 构建生产版本

```bash
pnpm build
pnpm start
```

## 常用脚本

| 命令              | 说明                                |
| ----------------- | ----------------------------------- |
| `pnpm dev`        | 启动开发服务器（含热更新）          |
| `pnpm build`      | 构建生产产物                        |
| `pnpm start`      | 启动生产服务器                      |
| `pnpm lint`       | 运行 ESLint                         |
| `pnpm typecheck`  | 运行 TypeScript 类型检查            |
| `pnpm format`     | 格式化代码（Prettier）              |

## shadcn/ui 组件引入

```bash
# 添加一个 shadcn/ui 组件
pnpm dlx shadcn@latest add button
pnpm dlx shadcn@latest add card
pnpm dlx shadcn@latest add dialog
```

组件将自动写入 `components/ui/` 目录。

## 与后端的连接

- 默认通过 `NEXT_PUBLIC_API_BASE_URL` 配置后端地址
- 通过 `lib/api.ts` 统一封装 axios，统一处理鉴权（JWT）和错误提示
- 用户 Token 存于 `localStorage`（或 HttpOnly Cookie），由 `lib/auth.ts` 管理

## 浏览器支持

| 浏览器 | 版本     |
| ------ | -------- |
| Chrome | ≥ 90     |
| Edge   | ≥ 90     |
| Firefox| ≥ 90     |
| Safari | ≥ 14     |

## 许可证

Copyright © 2026 河南恩久科技信息有限公司. All Rights Reserved.
