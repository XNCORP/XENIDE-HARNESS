/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        app: 'var(--bg-app)',
        sidebar: 'var(--bg-sidebar)',
        main: 'var(--bg-main)',
        elevated: 'var(--bg-elevated)',
        input: 'var(--bg-input)',
        hover: 'var(--bg-hover)',
        active: 'var(--bg-active)',
        overlay: 'var(--bg-overlay)',
        divider: 'var(--divider)',
        'border-strong': 'var(--border-strong)',
        'border-focus': 'var(--border-focus)',
        primary: 'var(--text-primary)',
        secondary: 'var(--text-secondary)',
        muted: 'var(--text-muted)',
        accent: {
          DEFAULT: 'rgb(var(--accent-rgb, 217 119 87) / <alpha-value>)',
          hover: 'var(--accent-hover)',
          soft: 'var(--accent-soft)',
        },
        success: 'var(--success)',
        'success-soft': 'var(--success-soft)',
        warning: 'var(--warning)',
        'warning-soft': 'var(--warning-soft)',
        danger: 'var(--danger)',
        'danger-soft': 'var(--danger-soft)',
        'danger-hover': 'var(--danger-hover)',
        // Legacy mapping smoothly pointing to new design tokens
        claude: {
          bg: 'var(--bg-main)',
          card: 'var(--bg-elevated)',
          sidebar: 'var(--bg-sidebar)',
          border: 'var(--divider)',
          hover: 'var(--bg-hover)',
          accent: 'var(--accent)',
          accentHover: 'var(--accent-hover)',
          text: 'var(--text-primary)',
          muted: 'var(--text-secondary)',
          subtext: 'var(--text-muted)',
          input: 'var(--bg-input)',
        }
      },
      fontSize: {
        'fs-xs': ['var(--fs-xs)', { lineHeight: '1.4' }],
        'fs-sm': ['var(--fs-sm)', { lineHeight: '1.4' }],
        'fs-base': ['var(--fs-base)', { lineHeight: '1.5' }],
        'fs-md': ['var(--fs-md)', { lineHeight: '1.5' }],
        'fs-lg': ['var(--fs-lg)', { lineHeight: '1.3' }],
        'fs-xl': ['var(--fs-xl)', { lineHeight: '1.3' }],
        'fs-display': ['var(--fs-display)', { lineHeight: '1.2' }],
      },
      boxShadow: {
        'sm': 'var(--shadow-sm)',
        'md': 'var(--shadow-md)',
        'modal': 'var(--shadow-modal)',
      },
      borderRadius: {
        'control': '6px',
        'btn': '8px',
        'card': '12px',
        'input': '16px',
      },
      transitionDuration: {
        'fast': '120ms',
        'base': '150ms',
      },
      transitionTimingFunction: {
        'smooth': 'cubic-bezier(.2,0,0,1)',
      },
      fontFamily: {
        sans: [
          'Inter',
          'Geist',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          'sans-serif',
        ],
        mono: [
          '"JetBrains Mono"',
          'Consolas',
          'Monaco',
          'monospace',
        ],
      },
    },
  },
  plugins: [],
}
