/** 智能体默认形象：没有上传自定义图片时使用。

颜色取自品牌学院蓝（#2853A2 / #5498E0），与主题默认色一致。
多个 SVG 实例共用一个渐变 id 不会冲突——定义完全相同，浏览器取第一个即可。
*/

export function AgentLogoMark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="agent-logo-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6FA6E6" />
          <stop offset="1" stopColor="#2853A2" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill="url(#agent-logo-grad)" />
      <path d="M16 4v5" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="16" cy="3.4" r="1.7" fill="#fff" />
      <rect
        x="8.5"
        y="9.5"
        width="15"
        height="12.5"
        rx="5.8"
        fill="#fff"
        stroke="#D7E5F7"
        strokeWidth="0.8"
      />
      <circle cx="12.7" cy="14.6" r="1.85" fill="#1F3F7A" />
      <circle cx="12.1" cy="14" r="0.6" fill="#fff" />
      <circle cx="19.3" cy="14.6" r="1.85" fill="#1F3F7A" />
      <circle cx="18.7" cy="14" r="0.6" fill="#fff" />
      <path
        d="M12.6 18.4q3.4 2.6 6.8 0"
        stroke="#1F3F7A"
        strokeWidth="1.4"
        strokeLinecap="round"
        fill="none"
      />
      <circle cx="10.2" cy="17.4" r="1.05" fill="#BCD5EF" />
      <circle cx="21.8" cy="17.4" r="1.05" fill="#BCD5EF" />
    </svg>
  );
}

export function AgentAvatarMark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="agent-avatar-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#6FA6E6" />
          <stop offset="1" stopColor="#2853A2" />
        </linearGradient>
      </defs>
      <circle cx="16" cy="16" r="16" fill="url(#agent-avatar-grad)" />
      <path d="M16 2.5v5" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="16" cy="2" r="1.5" fill="#fff" />
      <rect
        x="7.5"
        y="9.5"
        width="17"
        height="14"
        rx="6.4"
        fill="#fff"
        stroke="#D7E5F7"
        strokeWidth="0.9"
      />
      <circle cx="12.4" cy="15.2" r="2.1" fill="#1F3F7A" />
      <circle cx="11.7" cy="14.5" r="0.7" fill="#fff" />
      <circle cx="19.6" cy="15.2" r="2.1" fill="#1F3F7A" />
      <circle cx="18.9" cy="14.5" r="0.7" fill="#fff" />
      <path
        d="M12.4 19.6q3.6 2.9 7.2 0"
        stroke="#1F3F7A"
        strokeWidth="1.5"
        strokeLinecap="round"
        fill="none"
      />
      <circle cx="9.6" cy="18.4" r="1.15" fill="#BCD5EF" />
      <circle cx="22.4" cy="18.4" r="1.15" fill="#BCD5EF" />
    </svg>
  );
}

export function UserAvatarMark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <circle cx="16" cy="16" r="16" fill="#E2EAF5" />
      <circle cx="16" cy="12.5" r="5" fill="#7E97BC" />
      <path d="M6.5 27c1.2-5.4 5-8 9.5-8s8.3 2.6 9.5 8z" fill="#7E97BC" />
    </svg>
  );
}

/** 白色线条机器人：画在带底色的圆形按钮 / 浮窗图标里。 */
export function AgentBotGlyph({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="7.5" y="11.5" width="17" height="12.5" rx="6" />
      <path d="M16 5v6.5" />
      <circle cx="16" cy="4" r="1.4" fill="currentColor" stroke="none" />
      <path d="M12.8 17.2h.01M19.2 17.2h.01" />
      <path d="M13.5 20.6h5" />
    </svg>
  );
}
