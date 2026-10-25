/**
 * 品牌名的唯一来源。
 *
 * 所有对外显示品牌的地方（登录页、侧边栏、顶栏、分享页、页面 title）都读这里，
 * 不再各自写死。改品牌只需要改 NEXT_PUBLIC_APP_NAME 并重新 `next build` ——
 * 该前缀的值在打包时被内联进 bundle，重启进程不会生效。
 */
export const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || "恩久AI";
