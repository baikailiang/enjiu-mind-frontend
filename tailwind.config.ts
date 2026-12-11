import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
  	container: {
  		center: true,
  		padding: '1rem',
  		screens: {
  			'2xl': '1400px'
  		}
  	},
  	extend: {
  		// 界面字体栈。Inter（自托管，见 globals.css 里的 @font-face）管拉丁字母与数字，
  		// 中文接在它后面：优先 Noto Sans SC / PingFang SC / HarmonyOS Sans / MiSans
  		// 这类笔画圆润的现代无衬线，系统里装了哪个就用哪个。
  		//
  		// 顺序有个要点：这些中文字体必须排在 ui-sans-serif / system-ui **前面**。
  		// 否则中文会先落到各平台默认（Windows 上是微软雅黑），那正是「生硬」的来源；
  		// 排在后面，装了现代中文字体的机器就直接用上，没装的再按原样退回默认。
  		fontFamily: {
  			sans: [
  				'"Inter Variable"',
  				'"Noto Sans SC"',
  				'"PingFang SC"',
  				'"HarmonyOS Sans SC"',
  				'"MiSans"',
  				'"Source Han Sans SC"',
  				'ui-sans-serif',
  				'system-ui',
  				'-apple-system',
  				'"Segoe UI"',
  				'Roboto',
  				'"Microsoft YaHei"',
  				'sans-serif'
  			],
  			// 学校管理端：与原型同一字体栈。中文与数字都走微软雅黑 UI（有 hinting，
  			// 小字号锐利），不经过 Inter / Noto Sans SC 这类没有 hinting 的可变字体
  			admin: [
  				'"Microsoft YaHei UI"',
  				'"PingFang SC"',
  				'"Microsoft YaHei"',
  				'system-ui',
  				'sans-serif'
  			]
  		},
  		// 设计规范里的语义字号：页面/区块/卡片标题与正文各一档，
  		// 避免各个页面随手写 text-lg / text-2xl 导致层级漂移。
  		fontSize: {
  			'display': ['3.5rem', { lineHeight: '1.1', letterSpacing: '-0.0625rem' }],
  			'page-title': ['1.75rem', { lineHeight: '1.25', letterSpacing: '-0.01em' }],
  			'section-title': ['1.375rem', { lineHeight: '1.3' }],
  			'card-title': ['1.125rem', { lineHeight: '1.4' }],
  			'body': ['1rem', { lineHeight: '1.55' }],
  			'body-sm': ['0.875rem', { lineHeight: '1.5' }],
  			'caption': ['0.8125rem', { lineHeight: '1.4' }],
  			'micro': ['0.75rem', { lineHeight: '1.4' }]
  		},
  		colors: {
  			// 品牌色阶：学院蓝，取自 logo 的 #2853A2 / #5498E0。
  			// 600 是主按钮，700 是它的 hover，800 用在标题，50/100 用作浅底。
  			brand: {
  				'50': '#eef4fb',
  				'100': '#dce9f8',
  				'200': '#bdd5ef',
  				'300': '#91b8e2',
  				'400': '#5e93d1',
  				'500': '#3b74be',
  				'600': '#2853a2',
  				'700': '#214589',
  				'800': '#1c3a70',
  				'900': '#17305c'
  			},
  			border: 'hsl(var(--border))',
  			input: 'hsl(var(--input))',
  			ring: 'hsl(var(--ring))',
  			background: 'hsl(var(--background))',
  			foreground: 'hsl(var(--foreground))',
  			primary: {
  				DEFAULT: 'hsl(var(--primary))',
  				foreground: 'hsl(var(--primary-foreground))'
  			},
  			secondary: {
  				DEFAULT: 'hsl(var(--secondary))',
  				foreground: 'hsl(var(--secondary-foreground))'
  			},
  			destructive: {
  				DEFAULT: 'hsl(var(--destructive))',
  				foreground: 'hsl(var(--destructive-foreground))'
  			},
  			muted: {
  				DEFAULT: 'hsl(var(--muted))',
  				foreground: 'hsl(var(--muted-foreground))'
  			},
  			accent: {
  				DEFAULT: 'hsl(var(--accent))',
  				foreground: 'hsl(var(--accent-foreground))'
  			},
  			card: {
  				DEFAULT: 'hsl(var(--card))',
  				foreground: 'hsl(var(--card-foreground))'
  			},
  			popover: {
  				DEFAULT: 'hsl(var(--popover))',
  				foreground: 'hsl(var(--popover-foreground))'
  			}
  		},
  		borderRadius: {
  			lg: 'var(--radius)',
  			md: 'calc(var(--radius) - 2px)',
  			sm: 'calc(var(--radius) - 4px)'
  		},
  		// 阴影用墨蓝而不是纯黑：压在纸张色背景上更干净，也不会发灰
  		boxShadow: {
  			warm: '0 8px 30px -12px rgba(31, 45, 70, 0.16)',
  			'warm-lg': '0 20px 60px -15px rgba(31, 45, 70, 0.22)'
  		},
  		keyframes: {
  			'fade-in': {
  				from: {
  					opacity: '0',
  					transform: 'translateY(8px)'
  				},
  				to: {
  					opacity: '1',
  					transform: 'translateY(0)'
  				}
  			},
  			'pulse-glow': {
  				'0%, 100%': {
  					opacity: '0.4'
  				},
  				'50%': {
  					opacity: '0.8'
  				}
  			},
  			// 高光从右往左扫过字面，扫完停在画外等下一轮。
  			// 两个要点：
  			// 1. 匀速（动画整体用 linear）。用 ease-in-out 的话高光会在行程末尾
  			//    急剧减速，看着像「扫到一半卡住了」再继续。
  			// 2. 起止都取画外的位置，配合 bg-no-repeat，间歇期字面是纯品牌深蓝，
  			//    不会有一道高光停在字中间。
  			'text-shine': {
  				'0%': {
  					backgroundPosition: '-100% 50%'
  				},
  				'28.5%, 100%': {
  					backgroundPosition: '200% 50%'
  				}
  			},
  			'accordion-down': {
  				from: {
  					height: '0'
  				},
  				to: {
  					height: 'var(--radix-accordion-content-height)'
  				}
  			},
  			'accordion-up': {
  				from: {
  					height: 'var(--radix-accordion-content-height)'
  				},
  				to: {
  					height: '0'
  				}
  			}
  		},
  		animation: {
  			'fade-in': 'fade-in 0.5s ease-out forwards',
  			'pulse-glow': 'pulse-glow 6s ease-in-out infinite',
  			// 7s 一轮：扫过占 28.5%（2s），之后静止 5s 再来下一趟。
  			// 想改「多久闪一次」就调这里的静止时长——总时长 = 2s + 间隔，
  			// 同时把关键帧的百分比改成 2 / 总时长，才能保住 2s 的扫过速度。
  			'text-shine': 'text-shine 7s linear infinite',
  			'accordion-down': 'accordion-down 0.2s ease-out',
  			'accordion-up': 'accordion-up 0.2s ease-out'
  		}
  	}
  },
  plugins: [require("tailwindcss-animate")],
};

export default config;
