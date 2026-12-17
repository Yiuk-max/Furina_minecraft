// 生成本地开发用自签名证书（供 Vite HTTPS 使用）。
// 用法: node scripts/gen-cert.mjs [额外IP...]
// 默认包含 localhost / 127.0.0.1 以及本机检测到的局域网 IPv4。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'certs');
fs.mkdirSync(outDir, { recursive: true });

const ips = new Set();
for (const list of Object.values(os.networkInterfaces())) {
  for (const ni of list || []) {
    if (ni.family === 'IPv4' && !ni.internal) ips.add(ni.address);
  }
}
for (const extra of process.argv.slice(2)) ips.add(extra);

const san = ['DNS:localhost', 'IP:127.0.0.1', ...[...ips].map((ip) => `IP:${ip}`)].join(',');
console.log('SAN =', san);

const keyPath = path.join(outDir, 'dev.key');
const certPath = path.join(outDir, 'dev.crt');

try {
  execFileSync(
    'openssl',
    [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '825',
      '-keyout', keyPath, '-out', certPath,
      '-subj', '/CN=localhost',
      '-addext', `subjectAltName=${san}`,
      '-addext', 'keyUsage=digitalSignature,keyEncipherment',
      '-addext', 'extendedKeyUsage=serverAuth',
    ],
    { stdio: ['ignore', 'ignore', 'inherit'] }
  );
} catch (err) {
  console.error('生成失败：需要系统里有 openssl（Git Bash / msys64 自带）。');
  process.exit(1);
}

console.log('已生成:\n  ' + certPath + '\n  ' + keyPath);
