import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src"), "server-only": path.resolve(__dirname, "tests/setup/empty.ts") } },
  oxc: { jsx: { runtime: "automatic" } }, // tsconfig keeps jsx "preserve" for Next; components rendered in tests need it compiled
  test: { environment: "node", include: ["tests/unit/**/*.test.ts"] },
});
