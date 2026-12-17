import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const keyPath = path.join(root, 'certs/dev.key');
const certPath = path.join(root, 'certs/dev.crt');

// 存在 certs/dev.crt + dev.key 时启用 HTTPS（node scripts/gen-cert.mjs 生成）
const https =
  fs.existsSync(keyPath) && fs.existsSync(certPath)
    ? { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) }
    : undefined;

export default defineConfig({
  base: './',
  server: { host: true, ...(https ? { https } : {}) },
  preview: { host: true, ...(https ? { https } : {}) },
});
