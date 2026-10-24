"use client"

import * as React from "react"
import * as SliderPrimitive from "@radix-ui/react-slider"

import { cn } from "@/lib/utils"

/**
 * 读屏用的名字要挂在 Thumb 上，不能挂在 Root 上。
 *
 * Radix 的 Root 渲染成一个**没有 role 的 span**，而真正被读屏识别为滑块的只有
 * Thumb（`role="slider"`）。名字写在 Root 上时 Thumb 是匿名元素，读屏只会念
 * 「滑块 512」，不说这是什么参数（实测 Chrome 无障碍树：Root 的 name 为空、
 * role 是 generic）。单值滑块传字符串即可；将来做区间滑块时传数组，按顺序逐个对应。
 */
type SliderProps = Omit<
  React.ComponentPropsWithoutRef<typeof SliderPrimitive.Root>,
  "aria-label" | "aria-valuetext"
> & {
  "aria-label"?: string | string[]
  /** 值的读法。用于「低 / 中 / 高」这类语义化取值，否则读屏只会念出索引数字 */
  "aria-valuetext"?: string | string[]
}

const THUMB_CLASS =
  "block h-4 w-4 rounded-full border border-brand-500 bg-white shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:pointer-events-none disabled:opacity-50 dark:border-brand-400 dark:bg-[#1a2431]"

/** 取索引对应的那一条；只给一个字符串时所有滑块共用 */
const pick = (value: string | string[] | undefined, index: number) =>
  Array.isArray(value) ? value[index] : value

const Slider = React.forwardRef<
  React.ElementRef<typeof SliderPrimitive.Root>,
  SliderProps
>(({ className, "aria-label": ariaLabel, "aria-valuetext": ariaValueText, ...props }, ref) => {
  const values = props.value ?? props.defaultValue
  // 没给 value/defaultValue 时 Radix 默认一个滑块
  const thumbCount = Array.isArray(values) && values.length > 0 ? values.length : 1

  return (
    <SliderPrimitive.Root
      ref={ref}
      className={cn(
        "relative flex w-full touch-none select-none items-center",
        className
      )}
      {...props}
    >
      <SliderPrimitive.Track className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-brand-100 dark:bg-brand-500/15">
        <SliderPrimitive.Range className="absolute h-full bg-brand-500" />
      </SliderPrimitive.Track>
      {Array.from({ length: thumbCount }, (_, index) => (
        <SliderPrimitive.Thumb
          key={index}
          aria-label={pick(ariaLabel, index)}
          aria-valuetext={pick(ariaValueText, index)}
          className={THUMB_CLASS}
        />
      ))}
    </SliderPrimitive.Root>
  )
})
Slider.displayName = SliderPrimitive.Root.displayName

export { Slider }
