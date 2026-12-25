#!/usr/bin/env node
/**
 * 手元だけで個人用画像を見ながら開発サーバーを起動する。
 * image-out/private を 127.0.0.1:8788 で配信し、その URL を PUBLIC_R2_PRIVATE_BASE_URL にして astro dev を起動する。
 * 公開ビルドと npm run deploy:work はこれを使わない。
 *
 *   npm run dev:private
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const imageRoot = path.resolve(root, process.env.IMAGE_OUT_DIR || 'image-out', 'private');
const host = '127.0.0.1';
const port = Number(process.env.PRIVATE_IMAGE_PORT || 8788);
const base = `http://${host}:${port}`;

export function privateFilePath(rootDir, pathname) {
  let rel = String(pathname || '/');
  try {
    rel = decodeURIComponent(rel);
  } catch {
    return null;
  }
  rel = rel.replace(/^\/+/, '');
  if (!rel || rel.includes('\0')) return null;
  const baseDir = path.resolve(rootDir);
  const file = path.resolve(baseDir, rel);
  if (file !== baseDir && !file.startsWith(baseDir + path.sep)) return null;
  return file;
}

function contentType(file) {
  if (file.endsWith('.webp')) return 'image/webp';
  if (file.endsWith('.png')) return 'image/png';
  if (file.endsWith('.jpg') || file.endsWith('.jpeg')) return 'image/jpeg';
  if (file.endsWith('.gif')) return 'image/gif';
  if (file.endsWith('.json')) return 'application/json; charset=utf-8';
  return 'application/octet-stream';
}

function createImageServer() {
  return http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end();
      return;
    }
    const file = privateFilePath(imageRoot, new URL(req.url || '/', base).pathname);
    if (!file) {
      res.writeHead(403).end();
      return;
    }
    fs.stat(file, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, {
        'content-type': contentType(file),
        'cache-control': 'private, max-age=60',
        'content-length': stat.size,
      });
      if (req.method === 'HEAD') res.end();
      else fs.createReadStream(file).pipe(res);
    });
  });
}

async function imageServerAlreadyServes() {
  try {
    const res = await fetch(base, { signal: AbortSignal.timeout(800) });
    return res.status < 500;
  } catch {
    return false;
  }
}

function startAstro(stopImageServer) {
  console.log(`個人用画像: ${base}`);
  console.log('開発サーバーを起動します。表示された Local の URL で /cards/ を開いてください。');
  const child = spawn('npx', ['astro', 'dev', '--host', host], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, PUBLIC_R2_PRIVATE_BASE_URL: base },
  });
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    child.kill('SIGINT');
    stopImageServer();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  child.on('exit', (code) => {
    stopImageServer();
    process.exit(code ?? 0);
  });
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly && !fs.existsSync(imageRoot)) {
  console.error(`${imageRoot} がありません。個人用画像を書き出してから実行してください。`);
  process.exit(1);
}
if (invokedDirectly) {

const server = createImageServer();
server.on('error', async (error) => {
  if (error.code === 'EADDRINUSE' && (await imageServerAlreadyServes())) {
    console.log(`${base} は既に個人用画像を配信しています。そのまま開発サーバーを起動します。`);
    startAstro(() => {});
    return;
  }
  console.error(error.code === 'EADDRINUSE' ? `${base} は別の用途で使用中です。` : error.message);
  process.exit(1);
});
server.listen(port, host, () => startAstro(() => server.close()));
}
