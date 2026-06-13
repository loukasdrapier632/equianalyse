/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Palette Equidia. Les couleurs structurelles (fond/texte/bordures/surface)
        // passent par des variables CSS pour basculer clair/sombre (cf. index.css).
        page: 'rgb(var(--c-page) / <alpha-value>)',
        ink: 'rgb(var(--c-ink) / <alpha-value>)',
        muted: 'rgb(var(--c-muted) / <alpha-value>)',
        line: 'rgb(var(--c-line) / <alpha-value>)',
        surface: 'rgb(var(--c-surface) / <alpha-value>)',
        green: {
          DEFAULT: '#0f5132',
          deep: '#0c3a2c',
          soft: '#e7f2ec',
          bright: '#19c37d',
        },
        gold: {
          DEFAULT: '#f4c430',
          deep: '#b07d0a',
          soft: '#fdf6e0',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        display: ['Oswald', 'Inter', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 3px rgba(22,32,46,.08), 0 4px 14px rgba(22,32,46,.05)',
      },
    },
  },
  plugins: [],
}
