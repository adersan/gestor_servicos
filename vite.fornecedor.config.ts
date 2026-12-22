import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Espelha vite.acompanhamento.config.ts - segundo portal publico migrado
// pro padrao React+Tailwind+Vite.
export default defineConfig(({ command }) => ({
  plugins: [react()],
  root: ".",
  define: {
    "process.env.NODE_ENV": JSON.stringify(command === "build" ? "production" : "development")
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src")
    }
  },
  build: {
    outDir: "react",
    emptyOutDir: false,
    cssCodeSplit: false,
    lib: {
      entry: "src/fornecedor/entry.tsx",
      name: "GestorReactFornecedor",
      formats: ["iife"],
      fileName: () => "fornecedor.js"
    },
    rollupOptions: {
      output: {
        assetFileNames: "fornecedor.[ext]"
      }
    }
  }
}));
