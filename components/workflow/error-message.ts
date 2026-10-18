/**
 * 把后端返回的校验错误翻译成用户能直接看懂、并且知道怎么改的提示。
 *
 * 为什么需要这一层：后端抛的是**面向开发者的**诊断文本，例如
 *   「图 DSL 校验失败：工作流必须恰好有 1 个开始节点，当前 2 个」
 * 直接甩给用户有三个问题：
 *   1. 「图 DSL 校验失败」是内部术语，用户不知道 DSL 是什么；
 *   2. 只说了「哪里不对」，没说「怎么改」；
 *   3. 无法定位到具体节点 —— 用户还得自己一个个点开找。
 *
 * 这里把消息归一化成 {title, detail, hint, nodeId}：
 *   - title  一句话说清哪里不对（取代「图 DSL 校验失败」这种前缀）
 *   - detail 具体事实（数量、ID、路径等原文里有用的一部分）
 *   - hint   该怎么办
 *   - nodeId 能定位到具体节点时给出，界面据此提供「定位」按钮
 *
 * 匹配不上的一律走兜底：剥掉内部前缀，原文照实展示，不编造。
 */

export interface FriendlyError {
  /** 一句话说清「哪里不对」 */
  title: string;
  /** 具体细节（数量 / ID / 路径等） */
  detail?: string;
  /** 该怎么改 */
  hint?: string;
  /** 能定位到具体节点时给出节点 ID */
  nodeId?: string;
  /**
   * 这次失败只是「没连上 / 超时 / 服务端一时抽风」，原样再试一次有意义。
   * 界面据此给一个「重新保存」按钮 —— 网络类错误光看文字也难判断该不该重试。
   */
  retryable?: boolean;
}

/** 后端/前端会在消息前面挂的内部术语前缀，展示前剥掉 */
const JARGON_PREFIXES: RegExp[] = [
  /^图\s*DSL\s*校验失败[：:]\s*/,
  /^DSL\s*校验失败[：:]\s*/,
  /^图\s*DSL\s*图校验失败[：:]\s*/,
];

function stripJargon(raw: string): string {
  let text = (raw || "").trim();
  for (const re of JARGON_PREFIXES) text = text.replace(re, "");
  return text.trim();
}

type Rule = {
  re: RegExp;
  /** 第二个参数是完整原文：有些规则要从里面再抠一段（如请求地址）才说得清 */
  make: (m: RegExpMatchArray, text: string) => FriendlyError;
};

/** 节点配置类：文案结构一致，用一张表生成 */
const NODE_CONFIG_RULES: { re: RegExp; what: string; how: string }[] = [
  {
    re: /LLM 节点 (\S+) 未配置模型/,
    what: "LLM 节点还没选模型",
    how: "双击该节点，在配置面板里选择一个模型。",
  },
  {
    re: /代码节点 (\S+) 未填写代码/,
    what: "代码节点还是空的",
    how: "双击该节点，填入 main(variables) 函数体。",
  },
  {
    re: /代码节点 (\S+) 不支持的语言/,
    what: "代码节点的语言不支持",
    how: "目前只支持 python3 与 javascript，双击该节点改过来。",
  },
  {
    re: /HTTP 节点 (\S+) 未配置 URL/,
    what: "HTTP 节点还没填 URL",
    how: "双击该节点，填入以 http:// 或 https:// 开头的地址。",
  },
  {
    re: /HTTP 节点 (\S+) 的 URL 必须以/,
    what: "HTTP 节点的 URL 格式不对",
    how: "URL 必须以 http:// 或 https:// 开头。",
  },
  {
    re: /HTTP 节点 (\S+) 非法的 Method/,
    what: "HTTP 节点的请求方法不支持",
    how: "双击该节点，换用 GET / POST / PUT / PATCH / DELETE / HEAD。",
  },
  {
    re: /知识库检索节点 (\S+) 未选择知识库/,
    what: "知识库检索节点还没选知识库",
    how: "双击该节点，选择一个知识库。",
  },
  {
    re: /知识库检索节点 (\S+) 未配置查询变量或检索语句/,
    what: "知识库检索节点还没填检索语句",
    how: "双击该节点，填入检索语句（可以引用上游变量）。",
  },
  {
    re: /模板转换节点 (\S+) 缺少 template 配置/,
    what: "模板转换节点还没填模板",
    how: "双击该节点，填入 Jinja2 模板内容。",
  },
  {
    re: /迭代节点 (\S+) 缺少 items 输入配置/,
    what: "迭代节点还没指定要遍历的数组",
    how: "双击该节点，把 items 指向一个上游的数组变量。",
  },
  {
    re: /参数提取节点 (\S+) 未配置/,
    what: "参数提取节点还没配置字段",
    how: "双击该节点，至少添加一个要提取的字段。",
  },
  {
    re: /分类节点 (\S+) 未配置/,
    what: "问题分类节点还没配置分类",
    how: "双击该节点，至少添加一个分类。",
  },
  {
    re: /(?:问题分类|分类)节点 (\S+) 未配置分类/,
    what: "问题分类节点还没配置分类",
    how: "双击该节点，至少添加一个分类。",
  },
];

/**
 * 网络层失败的标志串。
 *
 * `Failed to fetch` 是浏览器 fetch() 在**一个响应都没拿到**时抛的通用错误，
 * 它不区分「后端没启动」「端口写错」「断网」「被跨域策略拦下」——
 * 也就是说这条消息本身不含任何可执行的信息。
 * 所以它必须走专门的分支，绝不能落进「按上面的提示调整后重试」的兜底。
 */
const NETWORK_FAIL_RE =
  /Failed to fetch|NetworkError|Load failed|fetch failed|Network request failed|网络连接失败|无法连接服务端/i;

/** 从「POST http://host/api/v1/xxx 没有拿到…」里抠出方法与地址 */
const REQUEST_RE = /\b(GET|POST|PUT|PATCH|DELETE|HEAD)\s+(https?:\/\/\S+)/i;

const RULES: Rule[] = [
  // ---------- 网络层：请求根本没到服务端 ----------
  // 排在最前面：这类错误的原文最没用，最需要翻译。
  {
    re: NETWORK_FAIL_RE,
    make: (_m, text) => {
      const req = text.match(REQUEST_RE);
      const addr = req ? `${req[1].toUpperCase()} ${req[2]}` : "";

      // 有具体地址时，直接给出「该打开的探活地址」，用户点一下就能自证
      let probe = "1. 先确认后端服务在运行：浏览器新开一个标签访问后端的 /docs 接口文档，打得开说明服务在跑。";
      if (req) {
        try {
          const origin = new URL(req[2]).origin;
          probe = `1. 先确认后端服务在运行：新标签页打开 ${origin}/docs ，打得开说明服务是活的。`;
        } catch {
          // 地址不是完整 URL：退回通用说法
        }
      }

      return {
        title: "没能连上服务器",
        detail:
          "请求没有拿到任何响应。Failed to fetch 是浏览器在这种情况下抛的通用错误，" +
          "它不区分「后端没启动」「地址端口写错」「断网」「被跨域策略拦下」，所以光看它看不出原因。" +
          (addr ? `出问题的请求：${addr}` : ""),
        hint: [
          probe,
          "2. 打得开还是失败，多半是前端配的后端地址不对：核对 NEXT_PUBLIC_API_BASE_URL 与实际端口是否一致。",
          "3. 地址没问题就查网络：是否断网、切换过 VPN、被浏览器插件拦截，然后刷新页面重试。",
          "4. 这不是工作流配置的问题，画布上的改动还在本地，连上后重新保存即可。",
        ].join("\n"),
        retryable: true,
      };
    },
  },
  {
    re: /请求超时|timed?\s?out|ETIMEDOUT/i,
    make: () => ({
      title: "请求超时了",
      detail: "请求发出去了，但服务端在预期时间内没有返回。",
      hint: [
        "1. 模型调用、知识库检索这类节点本身就慢，先等一会儿再重试一次。",
        "2. 反复超时说明后端卡住或网络很慢，去看后端日志与网络状况。",
      ].join("\n"),
      retryable: true,
    }),
  },

  // ---------- 服务端 HTTP 状态码（响应不是 JSON 时前端只会拿到状态码） ----------
  // 锚定开头：这条文案是 lib/api.ts 自己生成的「请求失败 (500)」。
  // 不加锚点会误伤节点执行报错里的「HTTP 请求失败：…」——那是**被调用的外部接口**
  // 返回的，说成「我们的服务端出错」会把人带偏。
  {
    re: /^请求失败 \((\d{3})\)/,
    make: (m) => {
      const code = Number(m[1]);
      if (code === 401)
        return {
          title: "登录状态已失效",
          detail: "服务端拒绝了这次请求（HTTP 401）",
          hint: "重新登录后再试。",
        };
      if (code === 403)
        return {
          title: "没有权限做这个操作",
          detail: "服务端拒绝了这次请求（HTTP 403）",
          hint: "这个工作流可能属于别人，或者你的角色没有编辑权限；请联系管理员。",
        };
      if (code === 404)
        return {
          title: "服务端找不到这个接口或资源",
          detail: "HTTP 404",
          hint: "工作流可能已被删除；也可能是前后端版本不一致，刷新页面重试。",
        };
      if (code === 409)
        return {
          title: "有冲突，服务端拒绝了这次保存",
          detail: "HTTP 409",
          hint: "通常是被别处改过或重名，刷新页面拿到最新内容后再改。",
        };
      if (code === 413)
        return {
          title: "内容太大了",
          detail: "HTTP 413",
          hint: "工作流图太大或附件超限，先精简再试。",
        };
      if (code >= 500)
        return {
          title: "服务端出错了",
          detail: `HTTP ${code}（这是后端内部异常，不是你的配置问题）`,
          hint: [
            "1. 先重试一次，偶发异常重试常常就好了。",
            "2. 一直失败就去看后端日志里的 traceback，那里才有真正的原因。",
          ].join("\n"),
        };
      return {
        title: `请求被拒绝（HTTP ${code}）`,
        detail: "服务端返回了一个前端无法解析的错误响应",
        hint: "刷新页面重试；仍失败请把状态码和后端日志一起反馈。",
      };
    },
  },
  // ---------- 开始节点数量 ----------
  {
    re: /工作流必须恰好有 1 个开始节点，当前 (\d+) 个/,
    make: (m) => {
      const n = Number(m[1]);
      return n === 0
        ? {
            title: "缺少开始节点",
            detail: "画布上还没有开始节点",
            hint: "从左侧「节点面板」拖一个「开始」节点到画布上。",
          }
        : {
            title: `开始节点有 ${n} 个，只能保留 1 个`,
            detail: `画布上有 ${n} 个开始节点`,
            hint: "开始节点是工作流的唯一入口，多余的请删掉。",
          };
    },
  },
  {
    re: /开始节点最多只能有一个/,
    make: () => ({
      title: "开始节点只能保留 1 个",
      detail: "画布上出现了多个开始节点",
      hint: "开始节点是工作流的唯一入口，多余的请删掉。",
    }),
  },
  {
    re: /缺少开始节点/,
    make: () => ({
      title: "缺少开始节点",
      hint: "从左侧「节点面板」拖一个「开始」节点到画布上。",
    }),
  },

  // ---------- 结构 ----------
  {
    re: /画布为空|nodes 或 nodes 为空/,
    make: () => ({
      title: "画布还是空的",
      detail: "没有任何节点，无法保存",
      hint: "先从左侧「节点面板」拖一个「开始」节点进来。",
    }),
  },
  {
    re: /草稿图为空/,
    make: () => ({
      title: "草稿图为空",
      hint: "先编排好工作流再发布。",
    }),
  },
  {
    re: /节点 ID 重复[：:]\s*(\S+)/,
    make: (m) => ({
      title: "有节点 ID 重复",
      detail: `重复的 ID：${m[1]}`,
      hint: "把重复的节点删掉一个（或改掉其中一个的 ID）。",
    }),
  },
  {
    re: /节点 ID (\S+) 为系统保留 ID/,
    make: (m) => ({
      title: "节点 ID 用了系统保留字",
      detail: `冲突的 ID：${m[1]}`,
      hint: "换一个不以 _ 开头的 ID。",
    }),
  },
  {
    re: /非法节点 ID[：:]\s*(\S+)/,
    make: (m) => ({
      title: "节点 ID 不合法",
      detail: `有问题的 ID：${m[1]}`,
      hint: "ID 只能用字母、数字、下划线、中划线，长度 1-64。",
    }),
  },
  {
    re: /图中存在循环依赖[：:]?\s*([\s\S]*)/,
    make: (m) => ({
      title: "连线形成了环",
      detail: m[1]?.trim() ? `环路：${m[1].trim()}` : "存在循环依赖",
      hint: "工作流不允许成环，检查这几条连线的方向。",
    }),
  },
  {
    re: /存在循环依赖/,
    make: () => ({
      title: "连线形成了环",
      hint: "工作流不允许成环，检查连线的方向。",
    }),
  },
  {
    re: /引用了不存在的节点[：:]?\s*(\S+)\s*->\s*(\S+)/,
    make: (m) => ({
      title: "有条连线指向了不存在的节点",
      detail: `${m[1]} → ${m[2]}`,
      hint: "这条线两端的节点已经不在了，删掉它重新连一次。",
    }),
  },
  {
    re: /开始节点 (\S+) 不能作为连线的目标/,
    make: (m) => ({
      title: "开始节点不能作为连线终点",
      detail: `连线指向了 ${m[1]}`,
      hint: "开始节点是入口，只能从它往外连。",
      nodeId: m[1],
    }),
  },
  {
    re: /结束节点 (\S+) 不能作为连线的源/,
    make: (m) => ({
      title: "结束节点不能作为连线起点",
      detail: `连线从 ${m[1]} 出发`,
      hint: "结束节点是出口，只能连到它。",
      nodeId: m[1],
    }),
  },
  {
    re: /只有条件分支\/分类节点可以使用分支连线/,
    make: () => ({
      title: "分支连线接在了不支持的节点上",
      hint: "只有「条件分支」和「问题分类」节点能拉出分支线，其余节点用普通连线。",
    }),
  },
  {
    re: /分支\s*(\S+)\s*不存在/,
    make: (m) => ({
      title: "连线的分支不存在",
      detail: `用到了不存在的分支：${m[1]}`,
      hint: "删掉这条线，从条件分支节点的具体分支端点重新拉一次。",
    }),
  },
  {
    re: /不支持的节点类型[：:]\s*(\S+)/,
    make: (m) => ({
      title: "有节点类型不受支持",
      detail: `类型：${m[1]}`,
      hint: "这个节点可能来自更高版本的 DSL，删掉后从面板重新添加。",
    }),
  },
];

/** 节点配置类规则排在结构类之后，避免误匹配 */
for (const { re, what, how } of NODE_CONFIG_RULES) {
  RULES.push({
    re,
    make: (m) => ({
      title: what,
      detail: `节点：${m[1]}`,
      hint: how,
      nodeId: m[1],
    }),
  });
}

export function describeWorkflowError(raw: string, fallbackTitle = "保存失败"): FriendlyError {
  const text = (raw || "").trim();
  if (!text) return { title: fallbackTitle, hint: "请稍后重试；如果一直失败，请查看浏览器控制台。" };

  for (const { re, make } of RULES) {
    const m = text.match(re);
    if (m) return make(m, text);
  }

  // 兜底：剥掉内部前缀，原文照实展示，不编造解释。
  // fallbackTitle 由调用方给出上下文（保存 / 发布 / 导出 / 运行…），
  // 否则「发布失败」会被统一写成「保存失败」。
  const cleaned = stripJargon(text);
  return {
    title: fallbackTitle,
    detail: cleaned || text,
    // 兜底文案也得给一条能走的路：认不出来的原文用户多半也看不懂，
    // 「按上面的提示调整」在那种情况下等于什么都没说。
    hint: "按上面的提示调整后重试；看不出问题就打开浏览器控制台（F12 → Console），把红色报错一起反馈。",
  };
}
