/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        // Palette Equidia : fond clair, bandeaux vert foncé, accents or.
        page: '#eef1f5',
        ink: '#16202e',
        muted: '#5b6878',
        line: '#e3e8ef',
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
