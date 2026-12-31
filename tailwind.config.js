import colors from 'tailwindcss/colors'

const HUES = ['blue', 'red', 'green', 'amber']

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'media',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        background: 'hsl(var(--background) / <alpha-value>)',
        border: 'hsl(var(--border) / <alpha-value>)',
        // 半透明填充、浮层与分隔线，深浅色由 src/index.css 中的变量切换
        fill: {
          DEFAULT: 'var(--fill)',
          subtle: 'var(--fill-subtle)',
          hover: 'var(--fill-hover)',
        },
        surface: 'var(--surface)',
        popover: 'var(--popover)',
        card: 'var(--card)',
        sunken: 'var(--sunken)',
        backdrop: 'var(--backdrop)',
        chrome: 'rgb(var(--chrome) / <alpha-value>)',
        edge: 'var(--edge)',
        line: 'var(--line)',
        'focus-line': 'var(--focus-line)',
        'danger-hover': 'var(--danger-hover)',
        // 灰阶文字：fg 用于标题和强调，其余依次减弱
        fg: {
          DEFAULT: 'rgb(var(--fg) / <alpha-value>)',
          body: 'rgb(var(--fg-body) / <alpha-value>)',
          secondary: 'rgb(var(--fg-secondary) / <alpha-value>)',
          muted: 'rgb(var(--fg-muted) / <alpha-value>)',
          faint: 'rgb(var(--fg-faint) / <alpha-value>)',
        },
        // 状态色浅底与状态文字色
        tint: {
          ...Object.fromEntries(HUES.map((hue) => [hue, `var(--tint-${hue})`])),
          'blue-strong': 'var(--tint-blue-strong)',
        },
        tone: Object.fromEntries(HUES.map((hue) => [hue, `rgb(var(--tone-${hue}) / <alpha-value>)`])),
        gray: colors.zinc,
        foreground: 'hsl(var(--foreground) / <alpha-value>)',
        input: 'hsl(var(--input) / <alpha-value>)',
        muted: {
          DEFAULT: 'hsl(var(--muted) / <alpha-value>)',
          foreground: 'hsl(var(--muted-foreground) / <alpha-value>)',
        },
        primary: {
          DEFAULT: 'hsl(var(--primary) / <alpha-value>)',
          foreground: 'hsl(var(--primary-foreground) / <alpha-value>)',
        },
        sidebar: {
          DEFAULT: 'hsl(var(--sidebar) / <alpha-value>)',
          foreground: 'hsl(var(--sidebar-foreground) / <alpha-value>)',
        },
      },
      boxShadow: {
        float: 'var(--shadow-float)',
        modal: 'var(--shadow-modal)',
      },
      fontFamily: {
        sans: ['var(--font-ui-sans)'],
        mono: ['var(--font-mono)'],
      },
    },
  },
  plugins: [],
}
