# 知识库权限 与 模型权限 解耦方案

> 目标：让「知识库角色」只控制知识库权限，「模型角色」独立承载模型权限，两者在数据、判定、分配入口、UI 上彻底分开。
> 状态：待评审（本文档不含任何代码改动）。

---

## 一、现状梳理（两套权限的真实逻辑）

### 1.1 知识库权限（`kb.read` / `kb.content.write` / `kb.manage`）

- 权限码定义：`app/services/permission_service.py:330-335`
- 判定链：`has_kb_permission` → `kb_write_role(db, kb_id, user_id)`（查 `kb_members` + `grants`）→ 角色 code → `role_permissions(db, code)`（查 `roles` / `role_permissions`）→ 判断权限是否在集合内。
  - 入口：`permission_service.py:412-427`
- 分配入口：知识库成员管理 `POST /api/v1/kb/{kb_id}/members`（`app/api/v1/endpoints/knowledge.py:1871-1925`），写 `kb_members.role` 并双写 `grants`。
- 前端下拉数据源：`GET /org/roles`（`components/knowledge/kb-member-dialog.tsx:89-136`）。

### 1.2 模型权限（`model.read` / `model.create` / `model.update` / `model.delete`）

- 权限码定义：`permission_service.py:340-343`
- 判定链：`model_permissions_for(ctx)` → **只读 `ctx.tenant_role`**，走硬编码映射 `_TENANT_ROLE_MODEL_PERMISSIONS`（owner/admin=全量，member=只读，无组织角色=空集）。
  - 映射表：`permission_service.py:374-378`
  - 入口：`permission_service.py:446-466`
  - `tenant_role` 来源：`tenant_members` 表（`permission_service.py:181-192`）
- 端点守卫：`app/api/v1/endpoints/models.py:39-45`（`_require_model_perm`）
- 分配入口：组织成员管理（`tenant_members.role` = owner/admin/member），前端在 `components/settings/user-management.tsx`（设置 `tenant_role`）。
- 前端显隐：`/org/context.model_permissions` → `components/layout/sidebar.tsx:154-213`、`app/(dashboard)/models/page.tsx:261-288`。

### 1.3 关键事实

**后端执行层已经隔离**：模型判定完全不读 `roles` / `role_permissions` 表。
**耦合发生在数据层与 UI 层**：

| 内置角色 | 现有权限集合（`roles`/`role_permissions`） |
|---|---|
| owner | `kb.*` + `model.*` |
| editor | `kb.read`、`kb.content.write`、`model.read` |
| viewer | `kb.read`、`model.read` |

（`permission_service.py:358-364`）

由此产生的三个真实问题：

1. 设置→角色的权限矩阵把 `kb` 与 `model` 放同一张表、同一个界面（`components/settings/role-management.tsx:561-640`）。
2. 知识库成员管理能选到带 `model.*` 的角色：`add_kb_member` 接受任意 `Role` 行（`knowledge.py:1889-1898`）。
3. **结果是「死权限」**：把带 `model.create` 的角色授给知识库成员，对模型权限毫无作用（模型只看 `tenant_role`）。
   → 现状 UI 展示的「角色控制模型权限」是**假的**，自定义角色里勾选 `model.*` 也**无效**。

---

## 二、目标态

- **知识库角色**：只承载 `kb.*`，只在「知识库成员管理」分配，只影响知识库。
- **模型角色**：只承载 `model.*`，只在「组织成员管理」分配，只影响模型。
- 定义、分配入口、权限矩阵在 UI 上分开；KB 成员管理不再出现模型类角色。

---

## 三、设计（采用「角色按作用域拆分」）

### 3.1 数据模型

| 变更 | 位置 | 说明 |
|---|---|---|
| 新增 `scope` 列 | `roles` | `VARCHAR(16) NOT NULL DEFAULT 'kb'`，取值 `kb` \| `org`。存量行默认 `kb`。 |
| 新增 `org_role_code` 列 | `tenant_members` | `VARCHAR(64) NULL`。成员在本组织的**模型角色** code；为空 = 未显式指定 → 回落现有 owner/admin/member 映射（**行为不变**）。 |

内置角色重新划分：

- kb 域（`scope='kb'`）：`owner` / `editor` / `viewer` → 权限**仅** `kb.*`
- org 域（`scope='org'`）：`org_owner` / `org_admin` / `org_member` → 权限 `model.*`
  - `org_owner` / `org_admin`：`model.read/create/update/delete`
  - `org_member`：`model.read`

### 3.2 判定层

- `PermissionContext` 增加 `org_role_code` 字段；`resolve_permission_context` 从 `tenant_members` 一并读出。
- `model_permissions_for(ctx)` 改为：
  1. 超管 → 全量；
  2. `ctx.org_role_code` 有值 → `role_permissions(db, org_role_code)`（只取 `model.*`）；
  3. 否则 → 回落 `_TENANT_ROLE_MODEL_PERMISSIONS[tenant_role]`（保持现状）。
- `has_kb_permission` **不改**（只查 `kb.*`）。
- `role_permissions` 增加按 `scope` 过滤的变体；兜底表 `_BUILTIN_ROLE_PERMISSIONS` 同步拆分 kb / org 两份。

### 3.3 端点层

- `GET /org/roles` 增加 `scope` 查询参数；`RoleOut` 增加 `scope` 字段。
- `GET /org/permissions` 支持按 `scope` / `resource` 过滤。
- `POST /org/roles`、`PATCH /org/roles/{id}`：`scope` 由所在域决定，并**校验该角色的权限必须全部属于同一域**（禁止再出现混合角色）。角色 code 全局唯一规则不变（`org.py:507-509`）。
- `POST /kb/{kb_id}/members`：只接受 `scope='kb'` 的角色，否则 400。
- 组织成员管理：设置成员模型角色 → 更新 `tenant_members.org_role_code`（复用/扩展现有 `/org/members` 或用户管理接口）。
- `/org/context.model_permissions` 自动跟随新的 `model_permissions_for`，端点无需单独改。

### 3.4 迁移（新增 `0030_role_scope_split.py`，接在 `0029_model_permissions` 之后）

1. `roles` 增加 `scope` 列，存量行设为 `kb`。
2. `tenant_members` 增加 `org_role_code` 列（NULL）。
3. 插入内置 org 角色行（`org_owner`/`org_admin`/`org_member`，`scope='org'`）及其 `role_permissions`（`model.*`；权限码 `0029` 已灌入 `permissions` 表，无需重复）。
4. 从 `owner`/`editor`/`viewer` 的 `role_permissions` 中**删除所有 `model.*`**。
5. 内置 kb 角色行标注 `scope='kb'`。
6. **历史自定义角色**：按权限域推断并回填 `scope`；若一个自定义角色同时含 `kb.*` 与 `model.*`，无法自动归属 —— 记录待人工拆分（见「六、待决策」）。

### 3.5 前端

- `lib/api.ts`：`OrgRole` / `RoleOut` 增加 `scope`；`listRoles(scope?)`；新增成员模型角色相关类型与接口。
- `components/settings/role-management.tsx`：顶部加 **Tab「知识库角色 / 模型角色」**；权限矩阵按当前 Tab 的 `scope` 过滤；新建/编辑角色时 `scope` 由当前 Tab 决定；文案区分两套角色的作用范围。
- `components/knowledge/kb-member-dialog.tsx`：角色下拉改为 `listRoles('kb')`。
- `components/settings/user-management.tsx`：成员列表/详情增加「模型角色」设置入口，下拉取 `scope='org'` 的角色。
- `components/layout/sidebar.tsx`、`app/(dashboard)/models/page.tsx`：**不改**，继续读 `/org/context.model_permissions`。

---

## 四、改完后各场景的行为

| 场景 | 结果 |
|---|---|
| 在知识库成员管理给人授「editor」 | 只影响该库的 `kb.read` / `kb.content.write`；模型权限不受影响 |
| 在组织成员管理给人授「模型角色=org_member」 | 模型只读；不改变任何知识库权限 |
| 未指定模型角色的成员 | 回落组织角色映射（owner/admin 全量、member 只读），与现状一致 |
| 设置→角色 里新建「知识库角色」 | 矩阵只有 `kb.*`，只能被知识库成员管理使用 |
| 设置→角色 里新建「模型角色」 | 矩阵只有 `model.*`，只能被组织成员管理使用 |
| 超管 | 模型全量、知识库本租户全可见（不变） |

---

## 五、兼容性与风险

- **存量知识库授权**：角色仍是 kb 域，行为不变。
- **存量模型权限**：`org_role_code` 为空 → 回落 `tenant_role` 映射，行为不变（零迁移风险）。
- **历史自定义角色混合两类权限**：需人工拆分，见下节。
- **回归面**：`role_permissions` / `_BUILTIN_ROLE_PERMISSIONS` 的兜底方向必须保持「查不到 → 内置表」，不得返回空集或全集（`permission_service.py:387-389`）。

---

## 六、待决策

1. **历史自定义角色若同时含 `kb.*` 与 `model.*`** 如何处理？
   - A. 迁移脚本自动拆分（复制一份 org 角色，保留原 kb 角色）；
   - B. 迁移只打日志、由运维手工拆分；
   - C. 存量自定义角色可直接删除重来（若当前无正式使用）。

2. **模型角色是否允许在 UI 上新建自定义**（如「模型只读审计员」），还是先只提供 `org_owner`/`org_admin`/`org_member` 三个内置？
   - 本方案默认支持自定义（与知识库角色一致），如需先收紧可只开放内置。

---

## 七、明确不改动的部分

- 模型端点的守卫逻辑（`models.py:39-45`）、`has_kb_permission` 语义、`kb_read_conditions` 可见性过滤。
- 前端模型菜单/页面继续以 `/org/context.model_permissions` 为准。
- 组织管理（部门/成员增删）与权限审计的既有行为。