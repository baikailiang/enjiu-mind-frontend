# 知识导入：原始文件 + 解析产物全量落 MinIO

## Context（为什么做、要达成什么）

知识导入链路的产物当前散落在两个地方：**原始上传文件**走已有的 Storage Adapter（`local`/`minio` 可切换，默认 local 落在 `uploads/`），**解析产物**则直接写在本地 `parsed/` 目录，完全绕过适配器。

本次要把两类数据统一放到 MinIO（`106.75.245.188:9005`，`minioadmin/minioadmin`），实现存储与计算节点解耦、私有化部署数据集中管理。要求 MinIO 地址/账号/密码可配置，且除本任务外不改动其它业务逻辑（**接口出参形状与前端保持不变**）。

### 已确认的决策

| 项    | 决策                                                              |
| ---- | --------------------------------------------------------------- |
| 迁移范围 | **`parsed/`** **目录下全部内容**：解析结果本体、URL 抓取中间文件（page.txt / 附件）、网页快照 |
| 本地副本 | **不保留**。解析在本地临时工作目录进行，产物上传成功后删除本地                               |
| 存量数据 | 不考虑，可不迁移                                                        |
| 前端   | 零改动                                                             |

### 关键前置结论（已核实）

* 解析出的正文/片段/QA 在**写向量库、生成摘要、构建图谱**时全部走内存（`ParseResult`），**不重新读盘** → 产物上传成功后即可立刻删本地临时目录，主链路不受影响。

* `app/haystack/` 的**入库链路是死代码**（无生产调用点）；查询链路 `search` 不碰文件系统 → 无需改造。

* 原文档的 adapter 已存在且完备（`requirements.txt` 已含 `minio>=7.2.0`），本次只需启用并补齐两处能力。

## 总体设计

引入一个门面模块 `app/services/parsed_store.py`，作为**唯一知道** **`parsed/`** **命名空间**的地方；业务侧只认识「相对 key」字符串，key 与既有本地相对布局一一对应，把改动压到最小：

```
业务层(knowledge.py / import_task_service.py / url_crawler.py)  ── 只认 key 字符串
        ▼
app/services/parsed_store.py   ── 新增门面：key 构造 / 临时工作目录 / 上传 / 取回 / 前缀删除
        ▼
app/services/storage/*（既有适配器：local / minio）
```

**key 规范（一律** **`/`** **拼接，禁止** **`str(Path(...))`）**

| 场景          | key                                                                                   |
| ----------- | ------------------------------------------------------------------------------------- |
| 文档/图片/音视频产物 | `parsed/kb_{kb_id}/{task_id}/content.md`、`.../picture_N.png`、`.../frames/frame_x.jpg` |
| URL 页面任务    | `parsed/url_{source_id}/{task_id}/page.txt`                                           |
| URL 附件任务    | `parsed/url_{source_id}/{task_id}/attachment{suffix}`                                 |
| URL 父任务（空壳） | `parsed/url_{source_id}/parent_{parent_task_id}`                                      |
| 网页快照        | `parsed/url_{source_id}/snapshots/{content_hash}.html`                                |

不加 `tenants/{tid}/` 前缀：`kb_id`/`source_id` 全局唯一，且读取统一过 API 权限层（`_task_or_404` + `PermissionDep`）。收益是每个读写点无需再取 `tenant_id`（URL 子任务链上容易取到 `None`）。

**临时工作目录**：新增配置 `PARSED_WORK_ROOT`（默认空 → 系统 temp 下的 `enjiu-mind-parsed`）。worker 解析前建一次性目录，`document_parser` / `video_processor` 照旧只认本地 Path（**零改动**），解析完递归上传整目录后删除。

**DB 字段语义变更、无需迁移**：`output_dir` / `markdown_path` / `image_paths_json` / `source_path` 从「本地绝对路径」改为「对象 key」，列类型长度（`String(512)` / `Text`）不变，列名保留。

## 改动清单（按文件）

### 新增

* `app/services/parsed_store.py` —— 门面。签名：

  * key 构造：`task_prefix` / `url_task_prefix` / `url_parent_prefix` / `snapshot_prefix` / `snapshot_key` / `is_parsed_key`

  * 工作目录：`new_work_dir(prefix)`（内部断言工作根不在存储根内）/ `remove_work_dir(path)`

  * 写入：`upload_dir(local_dir, *, prefix)`（**递归**整目录上传，失败先 `delete_prefix` 回滚再抛）/ `write_bytes` / `write_text`

  * 读取：`localize(key) -> Optional[Path]` / `exists` / `open` / `stat`

  * 清理：`delete_prefix(prefix)` / `delete(key)`

### 适配器补齐能力

* [base.py](file:///d:/python_workspace/enjiu-mind-backend/app/services/storage/base.py)：新增 `save_bytes(key, data, content_type)`（非抽象，默认包 `save_stream`）、抽象方法 `localize(key) -> Optional[Path]`（不存在返回 None，对应 404 语义）、抽象方法 `delete_prefix(prefix) -> int`（前缀先规范化为 `rstrip('/') + '/'`，避免 `t1` 误删 `t10`）。**既有方法契约一律不动**。

* [local.py](file:///d:/python_workspace/enjiu-mind-backend/app/services/storage/local.py)：`localize` = 存在则返回 `local_path`；`delete_prefix` = 复用越界校验（拒绝解析到存储根）后 `rmtree`/`unlink`。

* [minio\_s3.py](file:///d:/python_workspace/enjiu-mind-backend/app/services/storage/minio_s3.py)：`localize` = 复用 `_cache_path` + `download_to`，`StorageError` → None；`delete_prefix` = `list_objects(recursive=True)` 逐个 `remove_object`，并同步清本地缓存子树。

### 配置

* [config.py](file:///d:/python_workspace/enjiu-mind-backend/app/core/config.py#L316-L331)：新增 `PARSED_WORK_ROOT: str = ""`；`STORAGE_CACHE_DIR` 默认由 `parsed/storage_cache` 改为 `.cache/parsed`（避免缓存目录坐在 `parsed/` 命名空间里，见风险 R3）。`PARSED_DIR` 保留为本地兜底/缓存根。

* `.env`（补齐）、[.env.example](file:///d:/python_workspace/enjiu-mind-backend/.env.example#L256-L274)（更新说明）：

  ```
  STORAGE_TYPE=minio
  STORAGE_MINIO_ENDPOINT=106.75.245.188:9005
  STORAGE_MINIO_ACCESS_KEY=minioadmin
  STORAGE_MINIO_SECRET_KEY=minioadmin
  STORAGE_MINIO_BUCKET=enjiu-knowledge
  STORAGE_MINIO_SECURE=false
  STORAGE_CACHE_DIR=.cache/parsed
  ```

### 业务侧改造

* [knowledge.py](file:///d:/python_workspace/enjiu-mind-backend/app/api/v1/endpoints/knowledge.py#L501-L576)：任务创建去掉 `Path(PARSED_DIR)` 与 `mkdir`，`output_dir = parsed_store.task_prefix(...)`（字符串 key）。快照端点（L945-L951）改 `parsed_store.localize(snapshot_key(...))` → 仍返回 `FileResponse`。三个产物下载端点（L1553-L1602）**代码不动**（service 层消化 key→Path）。

* [import\_task\_service.py](file:///d:/python_workspace/enjiu-mind-backend/app/services/import_task_service.py)（改动最重）：

  * `create_url_parent_task`（L182-L199）：`output_dir`/`source_path` 改为 key。

  * `resolve_source_path`（L336）：最前面加 `is_parsed_key(task.source_path) → localize` 分支。

  * 新增 `_persist_parsed_artifacts(task, result, work_dir)`：`upload_dir` 整目录上传 + 把 `ParseResult.markdown_path`/`image_paths` 改写为 key；失败向上抛。

  * `_parse_document`（L1123-L1150）：解析目标目录由 `task.output_dir` 换成 `new_work_dir(...)`。

  * `process_task`（L699-L712, L762-L765）：解析 → 上传 → `finally` 删工作目录；回写 DB 时显式用字符串（规避 Windows 反斜杠，见 R1）。

  * `_conventional_markdown_paths` / `task_markdown_file` / `task_image_file`（L923-L963）：改为 key + `localize`；**保留**既有 `_resolve_within(..., PARSED_DIR)` 存量兜底分支。

  * `_remove_task_files`（L395-L416）：`output_dir` 为 parsed key 时走 `delete_prefix`；保留存量分支。

* [url\_crawler.py](file:///d:/python_workspace/enjiu-mind-backend/app/services/url_crawler.py)：`snapshot_dir/file/exists`（L117-L130）改 key 版并新增 `snapshot_local_path` 供下载端点；`_save_page_task`/`_save_attachment`（L354-L413）改 `write_text`/`write_bytes`；快照写入（L575-L578）改 `write_bytes`；全局去掉产物相关的 `mkdir`。

* [document\_parser.py](file:///d:/python_workspace/enjiu-mind-backend/app/services/document_parser.py) / [video\_processor.py](file:///d:/python_workspace/enjiu-mind-backend/app/services/video_processor.py)：**零改动**（只认本地工作目录）。

* [haystack/pipelines.py](file:///d:/python_workspace/enjiu-mind-backend/app/haystack/pipelines.py#L91-L92)：死代码，仅加注释说明语义变更（不启用）。

* `app/tasks/import_tasks.py`：**零改动**（清理载荷装的是 key，`_remove_task_files` 已能处理）。

### 测试

* `tests/test_storage_adapter.py`：补 `localize` / `delete_prefix` 用例（目录、单文件、`t1` 不误伤 `t10`、存储根保护），`FakeMinioClient` 补 `list_objects` 打桩。

* `tests/test_url_snapshot.py`、`tests/test_import_result_details.py`：随函数名调整；存量绝对路径断言保留。

## 关键风险与规避（实现时必须遵守）

* **R1 Windows 反斜杠污染 key（最高危）**：门面内所有 key 必须 f-string / `"/".join` 构造，**禁止** **`str(Path(...))`**；`process_task` 回写 DB 是唯一 Path→str 的地方，显式处理。

* **R2 前缀误伤**：`delete_prefix` 必须先规范化为 `rstrip("/") + "/"`。

* **R3 缓存/命名空间重叠**：缓存目录挪到 `.cache/parsed`；MinIO `delete_prefix` 同步清缓存子树。

* **R4 存量兜底分支保留**：删掉会连带改测试，且遇历史脏行会 500；保留成本为零。

* **R7 子目录不能漏**：视频帧在 `frames/` 子目录，必须**递归整目录上传**，不能按已知文件清单上传。

* **R9 删目录时机**：必须在 `_persist_parsed_artifacts` 之后；`picture_ocr` 在 `parse_document` 内部读图，天然安全（留注释说明该不变量）。

* **R10 工作根与存储根重叠**：`new_work_dir` 内断言工作根不在存储根内，否则 local 模式会「零拷贝 → 立刻自删」。

* **R6 已知行为（需在验收时知悉）**：网页快照按内容哈希共享、不属于单个 task，删除任务不连带删快照，会产生孤儿快照（累积到 URL 来源删除为止）。本次刻意不动。

* **R12 本地模式路径变化**：`STORAGE_TYPE=local` 下产物从 `<项目根>/parsed/...` 变成 `<UPLOAD_DIR>/parsed/...`；生产用 MinIO 时无此问题。

## 验证步骤

1. 填 `.env`（上面配置块），重启 API 与 Celery worker。
2. 通过前端向导或 `POST /api/v1/knowledge/{kb_id}/documents` 导入一个文档，拿 `task_id`。
3. 登录 MinIO 控制台（`http://106.75.245.188:9005`）核对 bucket `enjiu-knowledge`：

   * 原件 `tenants/{tid}/knowledge_bases/{kb}/documents/{task_id}_xxx`

   * 产物 `parsed/kb_{kb}/{task_id}/content.md`、`.../picture_N.png`
4. 确认本地临时工作目录（`PARSED_WORK_ROOT`）**无残留**。
5. 接口出参形状不变：`/result/markdown` 200、`/result/images/{i}` 200、`/result/source` 200 且带原文件名、`/result` 的 `has_markdown/images/ocr_items` 正常。
6. URL 链路：新建 URL 来源导入 → 校验 `parsed/url_{sid}/snapshots/{hash}.html` 与 `parsed/url_{sid}/{task_id}/page.txt`；快照端点 200；删任务后该前缀为空。
7. 失败路径：endpoint 配错 → 上传 503；解析期上传失败 → 任务 `failed` 且 `error_message` 是存储错误。
8. 回归：`pytest tests/test_storage_adapter.py tests/test_url_snapshot.py tests/test_import_result_details.py tests/test_import_task_delete.py`。

## 明确不做

* 不改前端任何代码；不改三个产物下载端点的出参形状。

* 不改原文档存储路径规范与 `chat.py` 的 Range 播放链路。

* 不做存量数据迁移；不清理历史 `parsed/` 目录（由使用者自行删除）。

* 不改造 haystack 入库链路（死代码，仅加注释）。

