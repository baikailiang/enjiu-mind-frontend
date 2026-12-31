"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { ApiError, createModel, getModelDetail, updateModel } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SecretInput } from "@/components/ui/secret-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { AiModelDetail, ModelType } from "@/types/model";
import {
  Chip,
  MODEL_BACK_LINK_CLASS,
  MODEL_ERROR_NOTE_CLASS,
  MODEL_INPUT_CLASS,
  MODEL_MUTED_NOTE_CLASS,
  MODEL_OUTLINE_BUTTON_CLASS,
  MODEL_PRIMARY_BUTTON_CLASS,
  MODEL_SELECT_CONTENT_CLASS,
  MODEL_SELECT_ITEM_CLASS,
  MODEL_SKELETON_CLASS,
  MODEL_TYPE_LABEL,
  Panel,
} from "@/components/admin/models/model-ui";
import { ModelTestPanel } from "@/components/admin/models/model-test-panel";
import { useAdminBreadcrumbTitle } from "@/components/layout/admin-breadcrumb";

/** 本地模型的用途：学校自建的模型可以是任意一类，不限于向量模型 */
const MODEL_TYPE_OPTIONS: { value: ModelType; label: string }[] = [
  { value: "embedding", label: MODEL_TYPE_LABEL.embedding },
  { value: "llm", label: MODEL_TYPE_LABEL.llm },
  { value: "vlm", label: MODEL_TYPE_LABEL.vlm },
  { value: "rerank", label: MODEL_TYPE_LABEL.rerank },
];

/** 表单控件：原型 `.dlg-input input` 的规格（36px 高、8px 圆角、13px 字号） */
const FIELD_INPUT_CLASS = cn(
  MODEL_INPUT_CLASS,
  "h-9 rounded-[8px] px-[11px] text-[13px]",
);

interface LocalForm {
  name: string;
  modelName: string;
  apiBase: string;
  apiKey: string;
  remark: string;
  dimension: string;
}

const EMPTY_FORM: LocalForm = {
  name: "",
  modelName: "",
  apiBase: "",
  apiKey: "",
  remark: "",
  dimension: "",
};

/**
 * A02-03 本地模型配置。
 *
 * 学校自建、不经企业授权的模型：用途可以是向量 / 大语言 / 视觉 / 重排任意一类，
 * 只要服务提供 OpenAI 兼容接口即可。模型标识由用户按实际部署填写，不再要求
 * 命中厂商目录；本地模型的维度由运行时按配置默认值校验（登记时不可知）。
 */
export function ModelConfigView({
  modelId,
  canCreate,
  canUpdate,
  onBack,
  onOpenAccess,
  onCreated,
  onChanged,
}: {
  /** 不传表示新增 */
  modelId?: number;
  canCreate: boolean;
  canUpdate: boolean;
  onBack: () => void;
  onOpenAccess: (id: number) => void;
  onCreated: (id: number) => void;
  onChanged: () => void;
}) {
  const [detail, setDetail] = useState<AiModelDetail | null>(null);
  const [modelType, setModelType] = useState<ModelType>("embedding");
  const [form, setForm] = useState<LocalForm>(EMPTY_FORM);
  const [loading, setLoading] = useState(Boolean(modelId));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const isNew = !modelId;
  const canSave = isNew ? canCreate : canUpdate;

  useAdminBreadcrumbTitle(isNew ? ["新增本地模型"] : ["本地模型配置", detail?.name]);

  const loadDetail = useCallback(async () => {
    if (!modelId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await getModelDetail(modelId);
      setDetail(data);
      setModelType(data.model_type as ModelType);
      setForm({
        name: data.name,
        modelName: data.model_name,
        apiBase: data.api_base,
        apiKey: "",
        remark: data.remark,
        dimension: data.dimension ? String(data.dimension) : "",
      });
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载本地模型配置失败");
    } finally {
      setLoading(false);
    }
  }, [modelId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  function setField<K extends keyof LocalForm>(key: K, value: LocalForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function handleSave() {
    const name = form.name.trim();
    const modelName = form.modelName.trim();
    const apiBase = form.apiBase.trim();
    if (!name || !modelName || !apiBase) {
      toast.error("请填写模型名称、模型标识和服务地址");
      return;
    }
    const dimensionText = form.dimension.trim();
    let dimension: number | undefined;
    if (modelType === "embedding" && dimensionText) {
      dimension = Number(dimensionText);
      if (!Number.isInteger(dimension) || dimension < 1 || dimension > 32768) {
        toast.error("向量维度需为 1–32768 之间的整数");
        return;
      }
    }
    setSaving(true);
    setError("");
    try {
      if (isNew) {
        const created = await createModel({
          name,
          model_type: modelType,
          deploy_type: "local",
          vendor: "",
          model_name: modelName,
          api_base: apiBase,
          api_key: form.apiKey.trim() || undefined,
          dimension,
          remark: form.remark.trim(),
          enabled: true,
        });
        toast.success("本地模型已登记，可测试接入");
        onChanged();
        onCreated(created.id);
      } else {
        const payload: Parameters<typeof updateModel>[1] = {
          name,
          model_name: modelName,
          api_base: apiBase,
          remark: form.remark.trim(),
        };
        // 留空 = 保留已保存密钥（后端口径：不传就不动）
        if (form.apiKey.trim()) payload.api_key = form.apiKey.trim();
        if (modelType === "embedding" && dimension !== undefined) {
          payload.dimension = dimension;
        }
        await updateModel(modelId, payload);
        toast.success("配置已保存");
        setForm((current) => ({ ...current, apiKey: "" }));
        onChanged();
        await loadDetail();
      }
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "保存失败，请稍后重试";
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  if (loading && !detail) {
    return (
      <div className="flex flex-col gap-4">
        <div className={cn("skeleton-block h-9 w-40 rounded-lg", MODEL_SKELETON_CLASS)} />
        <div className={cn("skeleton-block h-56 rounded-xl", MODEL_SKELETON_CLASS)} />
      </div>
    );
  }

  if (!isNew && detail && detail.deploy_type !== "local") {
    return (
      <div className="flex flex-col gap-4">
        <button
          type="button"
          onClick={onBack}
          className={MODEL_BACK_LINK_CLASS}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          返回模型目录
        </button>
        <Panel>
          <div className="p-5 text-[13px] text-[#556861] dark:text-stone-300">
            该模型不是本地部署，不能在这里配置。请回到模型目录查看详情。
          </div>
        </Panel>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        onClick={onBack}
        className={MODEL_BACK_LINK_CLASS}
      >
        <ArrowLeft className="h-4 w-4" aria-hidden />
        返回模型目录
      </button>

      <h1 className="text-[28px] font-bold leading-9 text-[#172A24] dark:text-stone-100">
        {isNew ? "新增本地模型" : detail?.name || "本地模型配置"}
      </h1>

      {error ? (
        <div
          className={cn(
            "flex items-start gap-2 rounded-xl border p-3 text-[13px]",
            MODEL_ERROR_NOTE_CLASS,
          )}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      ) : null}

      {!canSave ? (
        <div
          className={cn(
            "rounded-xl border p-3 text-[13px]",
            MODEL_MUTED_NOTE_CLASS,
          )}
        >
          当前角色只能查看配置，不能修改。
        </div>
      ) : null}

      <Panel>
        <PanelHead>基础信息</PanelHead>
        <div className="space-y-[14px] p-[18px]">
          <FormRow label="模型用途">
            <Select
              value={modelType}
              onValueChange={(value) => setModelType(value as ModelType)}
              disabled={!canSave || !isNew}
            >
              <SelectTrigger className={FIELD_INPUT_CLASS}>
                <SelectValue placeholder="选择模型用途" />
              </SelectTrigger>
              <SelectContent className={MODEL_SELECT_CONTENT_CLASS}>
                {MODEL_TYPE_OPTIONS.map((option) => (
                  <SelectItem
                    key={option.value}
                    value={option.value}
                    className={MODEL_SELECT_ITEM_CLASS}
                  >
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormRow>
          <FormRow label="模型名称">
            <Input
              value={form.name}
              onChange={(event) => setField("name", event.target.value)}
              placeholder={isNew ? "输入模型名称" : ""}
              disabled={!canSave}
              className={FIELD_INPUT_CLASS}
            />
          </FormRow>
          <FormRow label="模型标识">
            <Input
              value={form.modelName}
              onChange={(event) => setField("modelName", event.target.value)}
              placeholder={isNew ? "输入模型标识" : ""}
              disabled={!canSave}
              className={FIELD_INPUT_CLASS}
            />
          </FormRow>
          {modelType === "embedding" ? (
            <FormRow label="向量维度">
              <Input
                value={form.dimension}
                onChange={(event) =>
                  setField("dimension", event.target.value.replace(/[^\d]/g, ""))
                }
                placeholder="如 1024；留空按服务端默认维度处理"
                inputMode="numeric"
                disabled={!canSave}
                className={FIELD_INPUT_CLASS}
              />
            </FormRow>
          ) : null}
        </div>
      </Panel>

      <Panel>
        <PanelHead>接入配置</PanelHead>
        <div className="space-y-[14px] p-[18px]">
          <FormRow label="服务地址">
            <Input
              value={form.apiBase}
              onChange={(event) => setField("apiBase", event.target.value)}
              placeholder="例如 http://127.0.0.1:8000/v1（OpenAI 兼容地址）"
              disabled={!canSave}
              className={FIELD_INPUT_CLASS}
            />
          </FormRow>
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-3">
              <span className="text-[11px] text-[#7A8B84] dark:text-stone-400">
                接入凭据
              </span>
              <Chip tone={detail?.has_api_key ? "green" : "gray"}>
                {detail?.has_api_key ? "已保存" : "未设置"}
              </Chip>
            </div>
            <SecretInput
              value={form.apiKey}
              onChange={(event) => setField("apiKey", event.target.value)}
              placeholder={detail?.has_api_key ? "留空则保留已保存凭据" : "输入接入凭据"}
              disabled={!canSave}
              className={FIELD_INPUT_CLASS}
            />
          </div>
          <FormRow label="备注">
            <Input
              value={form.remark}
              onChange={(event) => setField("remark", event.target.value)}
              placeholder="可选：部署机器、用途说明"
              disabled={!canSave}
              className={FIELD_INPUT_CLASS}
            />
          </FormRow>
        </div>
      </Panel>

      <Panel>
        <PanelHead>接入测试</PanelHead>
        <div className="p-[18px]">
          <ModelTestPanel
            modelId={detail?.id ?? null}
            canTest={Boolean(detail?.can_test)}
            showTitle={false}
          />
        </div>
      </Panel>

      <Panel>
        <PanelHead>开放范围</PanelHead>
        <div className="p-[18px]">
          {isNew || !detail ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-[11px] text-[#7A8B84] dark:text-stone-400">
                  学校状态
                </span>
                <Chip tone="gray">未保存</Chip>
              </div>
              <Button
                type="button"
                variant="outline"
                className={MODEL_OUTLINE_BUTTON_CLASS}
                disabled
              >
                请先保存配置
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-[11px] text-[#7A8B84] dark:text-stone-400">
                  学校状态
                </span>
                <Chip tone={detail.enabled ? "green" : "gray"}>
                  {detail.enabled ? "已启用" : "已停用"}
                </Chip>
              </div>
              <Button
                type="button"
                variant="outline"
                className={MODEL_OUTLINE_BUTTON_CLASS}
                onClick={() => onOpenAccess(detail.id)}
              >
                管理启停与授权
              </Button>
            </div>
          )}
        </div>
      </Panel>

      <div className="flex flex-wrap items-center gap-[9px]">
        <Button
          type="button"
          variant="outline"
          className={MODEL_OUTLINE_BUTTON_CLASS}
          onClick={onBack}
        >
          取消
        </Button>
        <Button
          type="button"
          className={MODEL_PRIMARY_BUTTON_CLASS}
          onClick={() => void handleSave()}
          disabled={!canSave || saving}
        >
          {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
          {saving ? "保存中…" : "保存"}
        </Button>
      </div>
    </div>
  );
}

/** 卡片标题条：与原型 `.adm-panel-head` 同规格（14/18px 内边距 + 底部分割线） */
function PanelHead({ children }: { children: React.ReactNode }) {
  return (
    <div className="border-b border-[#EAEFEC] px-[18px] py-[14px] dark:border-white/10">
      <h2 className="text-[15px] font-bold text-[#172A24] dark:text-stone-100">{children}</h2>
    </div>
  );
}

/** 字段：标签在上、控件整行铺满（原型 `.dlg-input` 的排法） */
function FormRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11px] text-[#7A8B84] dark:text-stone-400">{label}</span>
      {children}
    </div>
  );
}
