import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const BUNDLE_PATH = path.join(ROOT, "dist", "index.js");
const MAX_BYTES = 1_835_008; // 1.75 MB (1.75 * 1024 * 1024)

if (!fs.existsSync(BUNDLE_PATH)) {
  console.error(`ERROR: Bundle not found at ${BUNDLE_PATH}. Run "pnpm run build" first.`);
  process.exit(1);
}

const sizeBytes = fs.statSync(BUNDLE_PATH).size;
const sizeKb = (sizeBytes / 1024).toFixed(2);
const sizeMb = (sizeBytes / (1024 * 1024)).toFixed(3);
const maxMb = (MAX_BYTES / (1024 * 1024)).toFixed(2);

if (sizeBytes > MAX_BYTES) {
  console.error(
    `Bundle budget FAILED: dist/index.js is ${sizeBytes} bytes (${sizeKb} KB / ${sizeMb} MB), exceeding limit of ${MAX_BYTES} bytes (${maxMb} MB).`,
  );
  process.exit(1);
}

console.log(
  `Bundle budget PASSED: dist/index.js is ${sizeBytes} bytes (${sizeKb} KB / ${sizeMb} MB) <= ${MAX_BYTES} bytes (${maxMb} MB).`,
);
