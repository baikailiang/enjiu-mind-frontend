/**
 * 整屏柔和的彩色网格渐变（mesh gradient）背景。
 *
 * 背景由若干重叠的大半径色团构成，各自加重模糊后融成一片，
 * 雾蓝 -> 青绿 -> 淡紫 -> 暖沙 的色相沿对角线过渡。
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
        {/* 左上：雾蓝，主色在背景里的淡影 */}
        <div
          className={`absolute -left-[10%] -top-[15%] h-[55vw] w-[55vw] rounded-full bg-[#d8e6f5] blur-[100px] dark:bg-[#1c2b3f] ${
            muted ? "opacity-50" : "opacity-70"
          }`}
        />
        {/* 左中偏下：青绿，对应「成长/知识」的辅助色 */}
        <div
          className={`absolute -left-[5%] top-[35%] h-[45vw] w-[45vw] rounded-full bg-[#cfe5dd] blur-[100px] dark:bg-[#1b332e] ${
            muted ? "opacity-40" : "opacity-60"
          }`}
        />
        {/* 中部：淡紫，衔接冷色与暖沙 */}
        <div
          className={`absolute left-[28%] top-[10%] h-[50vw] w-[50vw] rounded-full bg-[#e3ddf2] blur-[100px] dark:bg-[#2a2940] ${
            muted ? "opacity-35" : "opacity-55"
          }`}
        />
        {/* 右上：晴空蓝 */}
        <div
          className={`absolute -right-[8%] -top-[10%] h-[48vw] w-[48vw] rounded-full bg-[#d3e3f4] blur-[100px] dark:bg-[#1c324b] ${
            muted ? "opacity-45" : "opacity-65"
          }`}
        />
        {/* 右下：暖沙，给整屏留一点纸张的暖意 */}
        <div
          className={`absolute -bottom-[20%] right-[5%] h-[50vw] w-[50vw] rounded-full bg-[#f1e3d2] blur-[100px] dark:bg-[#382f26] ${
            muted ? "opacity-40" : "opacity-60"
          }`}
        />
        {/* 左下：象牙白，把左下角提亮，避免蓝色压得太沉 */}
        <div
          className={`absolute -bottom-[15%] -left-[10%] h-[40vw] w-[40vw] rounded-full bg-[#faf7ef] blur-[100px] dark:bg-[#26231d] ${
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
