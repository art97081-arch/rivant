import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./lib/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        ink: "#e8f1ff",
        muted: "#8ea2bd",
        line: "rgba(148, 163, 184, 0.18)",
        surface: "#0b1220",
        panel: "#101a2b",
        panel2: "#142033",
        brand: {
          50: "#e8fbff",
          100: "#c6f6ff",
          400: "#32d5ff",
          500: "#00b8d9",
          600: "#0095b8",
          700: "#087a96",
        },
        electric: "#4f8cff",
      },
      boxShadow: {
        soft: "0 18px 55px rgba(0, 0, 0, 0.3)",
        glow: "0 0 0 1px rgba(50, 213, 255, 0.12), 0 24px 70px rgba(0, 184, 217, 0.12)",
      },
    },
  },
  plugins: [],
};

export default config;
