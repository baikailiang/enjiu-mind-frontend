/**
 * 整屏柔和的彩色网格渐变（mesh gradient）背景。
 *
 * 背景由若干重叠的大半径色团构成，各自加重模糊后融成一片，
 * 桃橙 -> 粉 -> 紫 -> 蓝 的色相沿对角线过渡。
 * 色团用 `blur-[100px]` 而不是 CSS 滤镜叠加，避免在低端机上掉帧。
 *
 * 登录页和主界面共用这一份，改配色只改这里，两边不会走偏。
 */

/** 噪点纹理：一张 120×120 的 fractalNoise SVG，平铺开来给渐变加一点颗粒感 */
const NOISE_SVG =
  "data:image/svg+xml," +
  encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120'>" +
      "<filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4'/></filter>" +
      "<rect width='120' height='120' filter='url(#n)'/>" +
      "</svg>"
  );

/**
 * @param muted 主界面用。内容密度比登录页高，色团调淡一档，
 *   否则文字压在浓渐变上读起来累。
 */
export function MeshBackdrop({ muted = false }: { muted?: boolean }) {
  return (
    <>
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        {/* 左上：暖桃 */}
        <div
          className={`absolute -left-[10%] -top-[15%] h-[55vw] w-[55vw] rounded-full bg-[#f9c9a3] blur-[100px] dark:bg-[#4a3325] ${
            muted ? "opacity-50" : "opacity-70"
          }`}
        />
        {/* 左中偏下：橙红，整屏最暖的一块 */}
        <div
          className={`absolute -left-[5%] top-[35%] h-[45vw] w-[45vw] rounded-full bg-[#f4a582] blur-[100px] dark:bg-[#4a2a1d] ${
            muted ? "opacity-40" : "opacity-60"
          }`}
        />
        {/* 中部：淡紫，衔接暖色与冷色 */}
        <div
          className={`absolute left-[28%] top-[10%] h-[50vw] w-[50vw] rounded-full bg-[#d9c2e8] blur-[100px] dark:bg-[#2e2840] ${
            muted ? "opacity-35" : "opacity-55"
          }`}
        />
        {/* 右上：天蓝 */}
        <div
          className={`absolute -right-[8%] -top-[10%] h-[48vw] w-[48vw] rounded-full bg-[#bcd4f0] blur-[100px] dark:bg-[#22334a] ${
            muted ? "opacity-45" : "opacity-65"
          }`}
        />
        {/* 右下：粉 */}
        <div
          className={`absolute -bottom-[20%] right-[5%] h-[50vw] w-[50vw] rounded-full bg-[#f2c4d4] blur-[100px] dark:bg-[#3f2a33] ${
            muted ? "opacity-40" : "opacity-60"
          }`}
        />
        {/* 左下：奶白，把左下角提亮，避免暖色压得太沉 */}
        <div
          className={`absolute -bottom-[15%] -left-[10%] h-[40vw] w-[40vw] rounded-full bg-[#fdf1e3] blur-[100px] dark:bg-[#2a221b] ${
            muted ? "opacity-55" : "opacity-70"
          }`}
        />
      </div>

      {/* 极淡的一层噪点，压掉大面积渐变的色带感。
          用 style 而不是 Tailwind 任意值：data URI 里的引号会把 JSX 属性截断 */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.035] mix-blend-overlay"
        style={{ backgroundImage: `url("${NOISE_SVG}")` }}
      />
    </>
  );
}
