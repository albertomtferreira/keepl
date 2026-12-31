import { readdirSync, rmSync } from "node:fs";
import path from "node:path";

const publicDir = path.resolve(process.cwd(), "public");
const generatedPatterns = [
  /^sw\.js$/,
  /^workbox-.*\.js$/,
  /^worker-.*\.js$/,
  /^fallback-.*\.js$/,
];

try {
  for (const entry of readdirSync(publicDir)) {
    if (generatedPatterns.some((pattern) => pattern.test(entry))) {
      rmSync(path.join(publicDir, entry), { force: true });
    }
  }
} catch (error) {
  if (!(
    error &&
    typeof error === "object" &&
    "code" in error &&
    error.code === "ENOENT"
  )) {
    throw error;
  }
}
