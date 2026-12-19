import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import {transformUatCsp} from './src/lib/workforce/uatCsp.mjs'
import { fileURLToPath } from "node:url"

// MAG2-SEC-15: strip console/debugger statements from production bundles so payloads and PII
// are never written to shared or kiosk browser consoles. Development builds keep them.
// Magnemite V2 production release (2026-12-18). Production builds serve the V2 workforce
// app; the server only enables it when its release gate matches this release id.
const V2_PRODUCTION_RELEASE = { VITE_APP_ENV: "production-operational", VITE_RELEASE_SHA: "0406767a898487f0d0d7c6018a2af5fdb8eebb46" }

export default defineConfig(({ mode }) => {
  if (mode === "production") for (const [k, v] of Object.entries(V2_PRODUCTION_RELEASE)) process.env[k] ??= v
  return ({
  plugins: [react(), {name:'production-uat-csp', transformIndexHtml(html){return transformUatCsp(html,{...loadEnv(mode,process.cwd(),'VITE_'),...process.env})}}],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  oxc: mode === "production" ? { compress: { dropConsole: true, dropDebugger: true } } : undefined,
  build: {
    rolldownOptions: mode === "production"
      ? { output: { minify: { compress: { dropConsole: true, dropDebugger: true } } } }
      : undefined,
  },
})
})
