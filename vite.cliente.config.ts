import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Portal de cobranca do cliente (cliente.html) em React - mesmo molde do
// vite.acompanhamento.config.ts (emptyOutDir:false para nao apagar os outros
// pacotes de react/).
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
      entry: "src/cliente/entry.tsx",
      name: "GestorReactCliente",
      formats: ["iife"],
      fileName: () => "cliente.js"
    },
    rollupOptions: {
      output: {
        assetFileNames: "cliente.[ext]"
      }
    }
  }
}));
