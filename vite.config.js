import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        aiProfile: resolve(__dirname, "ai-profile.html"),
        shop: resolve(__dirname, "shop.html"),
        tools: resolve(__dirname, "tools/index.html"),
        donsejamIntro: resolve(__dirname, "apps/donsejam/index.html"),
        visionQc: resolve(__dirname, "tools/visionqc/index.html"),
        legacyBboxQcCurrent: resolve(__dirname, "tools/bboxqc/index.html"),
        legacyToolsApp: resolve(__dirname, "tools/app.html"),
        legacyBboxQc: resolve(__dirname, "tools/bbox-qc/index.html"),
        legacyBboxQcApp: resolve(__dirname, "tools/bbox-qc/app.html"),
        donsejam: resolve(__dirname, "donsejam/index.html"),
        donsejamPrivacy: resolve(__dirname, "donsejam/privacy.html"),
        donsejamTerms: resolve(__dirname, "donsejam/terms.html")
      }
    }
  }
});
