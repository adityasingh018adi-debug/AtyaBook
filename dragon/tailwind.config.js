/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/**/*.{ts,tsx,html}'],
  theme: {
    extend: {
      colors: {
        navy: { 950: '#070d1c', 900: '#0b1428', 850: '#0f1a33', 800: '#13213f', 700: '#1a2c52', 600: '#24396a' },
        ocean: { 500: '#1f7bff', 400: '#3b8dff', 600: '#0f63e6' },
        cyanx: '#38d6e8',
      },
      fontFamily: { sans: ['"Segoe UI"', 'Nunito', 'system-ui', 'sans-serif'] },
      boxShadow: { glow: '0 0 0 1px rgba(56,214,232,.25), 0 10px 40px rgba(0,0,0,.55)' },
    },
  },
  plugins: [],
};
