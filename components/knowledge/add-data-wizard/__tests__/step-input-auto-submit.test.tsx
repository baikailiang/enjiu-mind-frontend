/**
 * 上传即导入：文件写入表单后立即回调，且每次只收一个文件。
 *
 * 「上传文件 / 上传问答对文档」不再弹确认框，选完文件就直接提交。单文件约束
 * 也必须在这一层生效——拖进来多个时只取第一个，不能让第二个静默跟着入库。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useForm, useWatch } from "react-hook-form";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { defaultValues } from "../schema";
import { StepInput } from "../step-input";
import type { WizardFormData } from "../types";

const mounted: { container: HTMLDivElement; root: Root }[] = [];

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  for (const item of mounted.splice(0)) {
    act(() => item.root.unmount());
    item.container.remove();
  }
});

function Harness({
  singleFile,
  onFileSelected,
}: {
  singleFile: boolean;
  onFileSelected: () => void;
}) {
  const { control, setValue } = useForm<WizardFormData>({
    defaultValues: { ...defaultValues, files: [], url: "" },
  });
  const files = useWatch({ control, name: "files" });
  return (
    <div>
      <span data-testid="count">{files.length}</span>
      <StepInput
        control={control}
        setValue={setValue}
        mode="file"
        onModeChange={() => {}}
        hideModeSwitch
        singleFile={singleFile}
        onFileSelected={onFileSelected}
      />
    </div>
  );
}

async function render(singleFile: boolean) {
  const onFileSelected = vi.fn();
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted.push({ container, root });
  await act(async () => {
    root.render(<Harness singleFile={singleFile} onFileSelected={onFileSelected} />);
  });
  return { container, onFileSelected };
}

async function selectFiles(container: HTMLElement, files: File[]) {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error("没找到文件输入框");
  Object.defineProperty(input, "files", { value: files, configurable: true });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

function pdf(name: string): File {
  return new File(["x"], name, { type: "application/pdf" });
}

describe("StepInput · 上传即导入", () => {
  it("选中文件后写入表单并立即触发提交回调", async () => {
    const { container, onFileSelected } = await render(true);
    await selectFiles(container, [pdf("方案.pdf")]);

    expect(container.querySelector('[data-testid="count"]')?.textContent).toBe("1");
    expect(container.textContent).toContain("已选择 1 个文件");
    expect(onFileSelected).toHaveBeenCalledTimes(1);
  });

  it("一次选中多个文件时只保留第一个", async () => {
    const { container, onFileSelected } = await render(true);
    await selectFiles(container, [pdf("a.pdf"), pdf("b.pdf")]);

    expect(container.querySelector('[data-testid="count"]')?.textContent).toBe("1");
    expect(onFileSelected).toHaveBeenCalledTimes(1);
  });

  it("非单文件模式（网页等其它入口）保持多选", async () => {
    const { container, onFileSelected } = await render(false);
    await selectFiles(container, [pdf("a.pdf"), pdf("b.pdf")]);

    expect(container.querySelector('[data-testid="count"]')?.textContent).toBe("2");
    expect(onFileSelected).toHaveBeenCalledTimes(1);
  });
});
