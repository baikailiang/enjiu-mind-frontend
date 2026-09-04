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
  		colors: {
  			// 品牌色阶：从登录页那套暖陶土色推出来的。
  			// 600 是主按钮，700 是它的 hover，800 用在标题，50/100 用作浅底。
  			brand: {
  				'50': '#fdf6f2',
  				'100': '#fae9e0',
  				'200': '#f4d3c4',
  				'300': '#eab29b',
  				'400': '#df8f71',
  				'500': '#d4744f',
  				'600': '#c4674a',
  				'700': '#b25a3f',
  				'800': '#8a4a33',
  				'900': '#6d3a28'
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
  		// 阴影带一点暖色，纯黑投影压在米色背景上会发灰
  		boxShadow: {
  			warm: '0 8px 30px -12px rgba(120, 80, 60, 0.18)',
  			'warm-lg': '0 20px 60px -15px rgba(120, 80, 60, 0.25)'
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
  			// 2. 起止都取画外的位置，配合 bg-no-repeat，间歇期字面是纯品牌棕，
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
