/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#eef6ff",
          100: "#dceeff",
          200: "#b8dbff",
          300: "#7cc0ff",
          400: "#409cff",
          500: "#007aff",
          600: "#0062cc",
          700: "#004ea8",
          800: "#003c85",
          900: "#002b61",
          950: "#050b18"
        },
        milk: {
          morning: "#f59e0b",
          evening: "#5856d6"
        }
      },
      borderRadius: {
        card: "20px"
      },
      boxShadow: {
        card: "0 12px 32px -12px rgba(0, 122, 255, 0.14), 0 2px 6px rgba(15, 23, 42, 0.04)"
      },
      minHeight: {
        touch: "48px",
        cell: "44px"
      }
    }
  },
  plugins: []
};
