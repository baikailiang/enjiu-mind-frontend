import type {
  ModelCatalog,
  ModelChoice,
  ModelType,
  VendorOption,
} from "@/types/model";

/** 某一家厂商在某一类用途上要补的候选 */
interface VendorSupplement {
  modelType: ModelType;
  vendor: string;
  models: ModelChoice[];
}

/**
 * 某一家厂商在某一类用途上，候选**整份替换**成这里写的。
 *
 * 和 CATALOG_SUPPLEMENTS 的区别在撞名时谁说了算：那边是「补目录里没有的，撞名以
 * 目录为准」，用于后端还没上架的新模型；这里是「不管目录给什么，一律用这一份」，
 * 用于模型换代——上一代的模型名必须从下拉里消失，只靠追加是做不到的。
 *
 * 深度思考、视觉理解两类的清单已经按新一代模型改过（后端
 * `model_catalog.VENDOR_MODELS` 是同一份），这里跟着写一遍，
 * 是为了让前端在后端还没发版时也显示对的清单。
 * 后端发版之后这一段可以直接删掉（把 MODEL_OVERRIDES 清空即可），
 * `applyCatalogSupplements` 会退回透传。
 */
interface VendorModelOverride {
  modelType: ModelType;
  vendor: string;
  models: ModelChoice[];
}

/**
 * 云厂商的 label 在目录里就等于 value，这里跟着来，免得列表里多出一段注释。
 *
 * value 是调接口时真正传的模型名，所以一律用厂商 API 文档里的写法（都是小写）。
 * 产品文档里的 `Doubao-embedding-vision`、`Embedding-V1` 是模型市场的展示名，
 * 拿去调接口不一定认。
 */
function choice(value: string, dimension?: number): ModelChoice {
  return {
    value,
    label: value,
    ...(dimension ? { dimension } : {}),
  };
}

/** 深度思考 / 视觉理解那两类的候选：没有维度也没有模态，label 直接等于模型名 */
function llm(value: string, note = ""): ModelChoice {
  return { value, label: note ? `${value}（${note}）` : value };
}

/**
 * 深度思考（后端的 llm）与视觉理解（vlm）两类的厂商候选，整份替换目录里的。
 *
 * 顺序、模型名都以产品给的清单为准。括号里那句注释是前端加的说明，不参与提交
 * ——提交的是 `value`，见 `splitChoice` 对 label 的拆分。
 *
 * 有几家两类给的是同一批模型名（火山的 seed 系列、Kimi 的 k 系列，一个模型同时
 * 吃文字和图片），那就两类各写一遍——`modelType` 是这张表的查找键，共用一份反而
 * 要在合并处判断，读起来更绕。
 */
const MODEL_OVERRIDES: VendorModelOverride[] = [
  {
    modelType: "llm",
    vendor: "qwen",
    models: [
      llm("qwen3.8-max", "效果最好"),
      llm("qwen3.8-flash", "最快"),
      llm("qwen3.7-plus", "均衡"),
    ],
  },
  {
    modelType: "llm",
    vendor: "zhipu",
    models: [
      llm("glm-5.3", "效果最好"),
      llm("glm-5.2"),
      llm("glm-5"),
      llm("glm-4.7", "性价比"),
    ],
  },
  {
    modelType: "llm",
    // 厂商标识仍是 doubao，显示名叫火山引擎，见 VENDOR_LABEL_OVERRIDES
    vendor: "doubao",
    models: [
      llm("doubao-seed-evolving", "旗舰"),
      llm("doubao-seed-2-1-turbo", "最快"),
      llm("doubao-seed-2-1-pro", "效果好"),
    ],
  },
  {
    modelType: "llm",
    vendor: "deepseek",
    models: [
      llm("deepseek-flash", "快、便宜"),
      llm("deepseek-v4-pro", "效果最好"),
    ],
  },
  {
    modelType: "llm",
    vendor: "moonshot",
    models: [
      llm("kimi-k3", "旗舰，1M 上下文"),
      llm("kimi-k2.6"),
      llm("kimi-k2.7-code", "代码强化"),
      llm("kimi-k2.7-code-highspeed", "代码高速版"),
    ],
  },
  {
    modelType: "llm",
    vendor: "hunyuan",
    models: [llm("hy4-preview", "预览版"), llm("hy3", "稳定版")],
  },
  {
    modelType: "llm",
    vendor: "siliconflow",
    models: [
      llm("deepseek-ai/DeepSeek-V4-Flash", "快"),
      llm("deepseek-ai/DeepSeek-V4-Pro", "效果好"),
    ],
  },
  {
    modelType: "llm",
    vendor: "minimax",
    models: [
      llm("MiniMax-M3", "推荐"),
      llm("MiniMax-M2.7"),
      llm("MiniMax-M2.7-highspeed", "低延迟"),
    ],
  },
  // ── 视觉理解（后端的 vlm）────────────────────────────────────────────
  {
    modelType: "vlm",
    vendor: "qwen",
    models: [
      llm("qwen3.8-max", "效果最好"),
      llm("qwen3.8-flash", "最快"),
      llm("qwen3-vl-plus", "视觉专用"),
    ],
  },
  {
    modelType: "vlm",
    vendor: "zhipu",
    models: [
      llm("glm-4.6v", "效果最好"),
      llm("glm-5v-turbo"),
      llm("glm-4.6v-flash", "快、便宜"),
    ],
  },
  {
    modelType: "vlm",
    vendor: "doubao",
    models: [
      llm("doubao-seed-evolving", "旗舰"),
      llm("doubao-seed-2-1-pro", "效果好"),
      llm("doubao-seed-2-1-turbo", "最快"),
    ],
  },
  {
    modelType: "vlm",
    vendor: "deepseek",
    models: [llm("deepseek-flash", "支持图片输入")],
  },
  {
    modelType: "vlm",
    vendor: "moonshot",
    models: [llm("kimi-k3", "旗舰，1M 上下文"), llm("kimi-k2.6")],
  },
  {
    modelType: "vlm",
    vendor: "hunyuan",
    models: [
      llm("hy-vision-2.0-instruct", "推荐"),
      // 与后端目录同一口径：TokenHub 调用示例给的是带日期的版本号
      llm("hunyuan-t1-vision-20250916", "深度推理"),
      llm("hunyuan-turbos-vision-video-20250728", "支持视频"),
    ],
  },
  {
    modelType: "vlm",
    vendor: "siliconflow",
    // 视觉这一类只能是多模态模型（VL/VLM 系列）：硅基流动的文本模型与多模态模型
    // 共用 /chat/completions，差别在 content 是字符串还是 [{type,image_url}] 数组
    models: [
      llm("Qwen/Qwen3-VL-32B-Instruct", "推荐"),
      llm("Qwen/Qwen3-VL-8B-Instruct", "快、便宜"),
      llm("Qwen/Qwen3-VL-30B-A3B-Instruct", "性价比"),
    ],
  },
];

/**
 * 前端临时补的模型候选。
 *
 * 模型清单的正经来源是后端 `/models/vendors`（见 `getModelCatalog` 上面那段），
 * 这里是后端目录还没补齐时的兜底。
 *
 * 合并规则见 `applyCatalogSupplements`：按模型名去重，撞名以目录为准。
 * 后端把这些加进目录之后，删掉这个文件、去掉 `getModelCatalog` 里那一行就行。
 *
 * 维度一律填厂商文档里的**默认值**：后端要求向量模型必须带维度（不带会 400
 * 「向量模型必须填写向量维度」），而这些模型多数支持 MRL 多档维度，不指定
 * `dimensions` 时就按默认档返回。填默认档＝和不传参数调用时实际拿到的向量长度对得上。
 *
 * 各档见文档：通义 qwen3.7-text-embedding 256~2560、v4 64~2048、v3 64~1024
 * （默认都是 1024），v1/v2/async-v2 固定 1536；智谱 embedding-3
 * 256~2048 默认 2048，embedding-2 固定 1024；火山 doubao-embedding-vision
 * 1024/2048 默认 2048；百度 embedding-v1 固定 384。
 *
 * 注意 MRL 的低维向量是高维的截断子集，同一模型不同维度之间不可混用检索——
 * 用户要改档得重建索引，那是后端目录该提供的选择，前端不替他做主。
 */
const CATALOG_SUPPLEMENTS: VendorSupplement[] = [
  {
    modelType: "embedding",
    vendor: "qwen",
    // 与后端目录同一口径：只提供文本向量模型（多模态向量那套已整体移除）
    models: [
      choice("qwen3.7-text-embedding", 1024),
      choice("qwen3.7-text-embedding-flash", 1024),
      choice("text-embedding-v4", 1024),
      choice("text-embedding-v3", 1024),
      choice("text-embedding-v2", 1536),
      choice("text-embedding-v1", 1536),
      choice("text-embedding-async-v2", 1536),
    ],
  },
  {
    modelType: "embedding",
    vendor: "zhipu",
    models: [
      choice("embedding-3", 2048),
      choice("embedding-2", 1024),
    ],
  },
  {
    modelType: "embedding",
    // 厂商标识仍是 doubao（后端约定、logo 文件名都是它），只是显示名改叫火山引擎，
    // 见 VENDOR_LABEL_OVERRIDES
    vendor: "doubao",
    models: [
      // 模型本身支持文本 / 图片 / 视频向量化，但项目里只走文本向量链路
      // （与后端目录同一口径）
      choice("doubao-embedding-vision", 2048),
    ],
  },
];

/**
 * 某一类用途下要从目录里去掉的厂商。
 *
 * 只作用于列出来的那一类：需求说的是「向量模型」这两个页面，所以只摘 embedding
 * 那一类的。这几家在深度思考 / 视觉理解下还留着——需求没提，不动。
 *
 * 注意这只是不再让用户**新选**这几家。已经登记在库里的记录不受影响，仍然照常
 * 列出、能删；但点「编辑」时厂商那一排选不中它（目录里没有这一项了），
 * 接口地址也带不出来。后端目录摘掉它们之后，把这个表清空即可。
 */
const VENDOR_REMOVALS: Partial<Record<ModelType, string[]>> = {
  embedding: ["hunyuan", "siliconflow"],
};

/**
 * 厂商名的显示口径。只改显示，`vendor.value` 是和后端约定的标识（也是
 * `public/vendors/<标识>.svg` 那个文件名），提交、判重、logo 全靠它，不能动。
 */
const VENDOR_LABEL_OVERRIDES: Record<string, string> = {
  doubao: "火山引擎",
};

/**
 * 目录里整家都没有、需要前端补进来的厂商。
 *
 * 比补模型名重一档：接口地址得跟着一起编，编错了这条模型直接不可用。所以这里
 * 只放厂商 API 文档里写明的 OpenAI 兼容端点。
 *
 * 百度千帆 v2 版推理接口兼容 OpenAI 规范，向量端点是
 * `POST https://qianfan.baidubce.com/v2/embeddings`，鉴权用千帆的 API Key，
 * 地址里没有要用户自己填的段（不像百炼要业务空间 ID），所以 api_base_vars 为空。
 */
const VENDOR_ADDITIONS: Partial<Record<ModelType, VendorOption[]>> = {
  embedding: [
    {
      value: "baidu",
      label: "百度千帆",
      api_base: "https://qianfan.baidubce.com/v2",
      api_base_vars: [],
      model_hint: "",
      models: [
        choice("embedding-v1", 384),
        // bge-large-zh / bge-large-en 固定 1024 维（与后端目录同一口径）
        choice("bge-large-zh", 1024),
        choice("bge-large-en", 1024),
      ],
    },
  ],
  // 深度思考这一类也接百度千帆，走同一个 v2 兼容端点（对话端点是
  // `POST {base}/chat/completions`，调用方按 OpenAI 协议自己拼）
  llm: [
    {
      value: "baidu",
      label: "百度千帆",
      api_base: "https://qianfan.baidubce.com/v2",
      api_base_vars: [],
      model_hint: "",
      models: [
        llm("ernie-5.1", "效果最好"),
        llm("ernie-5.0"),
        // 千帆没有裸的 ernie-4.5-turbo，官方模型列表只有 -32k / -128k / -20260402
        llm("ernie-4.5-turbo-128k", "快、便宜"),
      ],
    },
  ],
};

/**
 * 用途名的显示口径。
 *
 * 后端目录里这两类叫「大语言模型」「视觉模型」，产品上要改叫「深度思考」
 * 「视觉理解」。名字在页签、新增按钮、弹窗标题、各处提示语里出现十来次，
 * 都读的是 `type.label`，所以在这一层统一换掉，不去每个渲染处各改一遍。
 *
 * 只改显示：`type.value`（embedding / llm / vlm）是和后端约定的标识，
 * 提交、分组、判重全靠它，一个字都不能动。
 * 后端目录改名之后，把这个表清空即可。
 */
const TYPE_LABEL_OVERRIDES: Partial<Record<ModelType, string>> = {
  llm: "深度思考",
  vlm: "视觉理解",
};

/** 给一家厂商补上目录里没有的模型名。撞名以目录为准（后端那份才是新的） */
function mergeVendorModels(
  vendor: VendorOption,
  supplements: VendorSupplement[],
): VendorOption {
  const supplement = supplements.find((s) => s.vendor === vendor.value);
  if (!supplement) return vendor;
  const known = new Set((vendor.models ?? []).map((m) => m.value));
  const extra = supplement.models.filter((m) => !known.has(m.value));
  if (extra.length === 0) return vendor;
  return { ...vendor, models: [...(vendor.models ?? []), ...extra] };
}

/**
 * 把一家厂商的候选整份换成指定的那一份。
 *
 * 模型换代时要的是「换掉」而不是「补上」：上一代的模型名得从下拉里消失。
 * 没写覆盖的厂商原样返回，所以后端发版后把 LLM_MODEL_OVERRIDES 清空即可退回透传。
 */
function overrideVendorModels(
  vendor: VendorOption,
  overrides: VendorModelOverride[],
): VendorOption {
  const override = overrides.find((o) => o.vendor === vendor.value);
  return override ? { ...vendor, models: override.models } : vendor;
}

/**
 * 把上面那几份兜底数据合进后端下发的目录。
 *
 * 顺序：先摘掉不要的厂商，再给留下的换 / 补模型名和显示名，最后追加整家新增的。
 * 除此之外目录给什么就是什么，包括厂商本身的先后顺序。
 */
export function applyCatalogSupplements(catalog: ModelCatalog): ModelCatalog {
  // 后端返回的东西不合预期时原样放过：兜底逻辑不该是新的崩溃点
  if (!catalog?.model_types) return catalog;

  return {
    ...catalog,
    model_types: catalog.model_types.map((rawType) => {
      const labelOverride = TYPE_LABEL_OVERRIDES[rawType.value];
      const type = labelOverride
        ? { ...rawType, label: labelOverride }
        : rawType;

      if (!type.vendors) return type;

      const removed = VENDOR_REMOVALS[type.value] ?? [];
      const supplements = CATALOG_SUPPLEMENTS.filter(
        (s) => s.modelType === type.value,
      );
      const overrides = MODEL_OVERRIDES.filter(
        (o) => o.modelType === type.value,
      );
      const added = VENDOR_ADDITIONS[type.value] ?? [];

      const kept = type.vendors
        .filter((v) => !removed.includes(v.value))
        .map((v) => {
          // 先整份替换（换代），再补目录里没有的（新增）：反过来的话补上去的
          // 那几个会被紧接着的替换抹掉
          const replaced = overrideVendorModels(v, overrides);
          const withModels = mergeVendorModels(replaced, supplements);
          const override = VENDOR_LABEL_OVERRIDES[v.value];
          return override ? { ...withModels, label: override } : withModels;
        });

      // 目录里已经有的就不重复追加——后端补齐后这一步自动变成空操作
      const known = new Set(kept.map((v) => v.value));
      const extraVendors = added.filter((v) => !known.has(v.value));

      return { ...type, vendors: [...kept, ...extraVendors] };
    }),
  };
}
