/**
 * 预览用：`next/image` 退化成原生 `<img>`。
 *
 * logo 文件已拷到预览目录，路径能直接命中。
 */
export default function Image({
  src,
  alt,
  width,
  height,
  className,
}: {
  src: string;
  alt: string;
  width?: number;
  height?: number;
  className?: string;
}) {
  // eslint-disable-next-line @next/next/no-img-element -- 这个文件本身就是 next/image 的替身
  return <img src={src} alt={alt} width={width} height={height} className={className} />;
}
