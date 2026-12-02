/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', '"Noto Sans SC"', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        studio: {
          bg: '#070b14',
          surface: '#0f172a',
          elevated: '#162033',
          border: '#1e293b',
        },
        muscle: {
          primary: '#EF4444',
          synergist: '#F59E0B',
          stabilizer: '#06B6D4',
          inactive: '#94A3B8',
        },
      },
    },
  },
  plugins: [],
};
