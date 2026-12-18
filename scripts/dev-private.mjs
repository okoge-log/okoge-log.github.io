#!/usr/bin/env node
/**
 * 手元だけで個人用画像を見ながら開発サーバーを起動する。
 * image-out/private を 127.0.0.1:8788 で配信し、その URL を PUBLIC_R2_PRIVATE_BASE_URL にして astro dev を起動する。
 * 公開ビルドはこの URL を使わない。
 *
 *   npm run dev:private
 *   npm run dev:private -- --images-only
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function envFileValue(key) {
  let text = '';
  try {
    text = fs.readFileSync(path.join(root, '.env.local'), 'utf8');
  } catch {
    return '';
  }
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0 && trimmed.slice(0, eq) === key) return trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
  }
  return '';
}

const outDir = path.resolve(root, process.env.IMAGE_OUT_DIR || envFileValue('IMAGE_OUT_DIR') || 'image-out');
const imageRoot = path.join(outDir, 'private');
const publicRoot = path.join(outDir, 'public');
const host = '127.0.0.1';
const port = Number(process.env.PRIVATE_IMAGE_PORT || 8788);
const publicPort = Number(process.env.PUBLIC_IMAGE_PORT || 8787);
const base = `http://${host}:${port}`;
const publicBase = `http://${host}:${publicPort}`;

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

function createImageServer(dir, origin) {
  return http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end();
      return;
    }
    const file = privateFilePath(dir, new URL(req.url || '/', origin).pathname);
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

function startAstro(stopImageServer) {
  console.log(`公開用画像: ${publicBase}`);
  console.log(`個人用画像: ${base}`);
  console.log('開発サーバーを起動します。表示された Local の URL で開いてください。');
  const child = spawn('npx', ['astro', 'dev', '--host', host, '--port', '4322'], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, PUBLIC_R2_BASE_URL: publicBase, PUBLIC_R2_PRIVATE_BASE_URL: base },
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
function listenImageServer(server, listenPort, origin) {
  return new Promise((resolve, reject) => {
    server.on('error', async (error) => {
      if (error.code === 'EADDRINUSE') {
        try {
          const res = await fetch(origin, { signal: AbortSignal.timeout(800) });
          if (res.status < 500) {
            console.log(`${origin} は既に画像を配信しています。`);
            resolve(null);
            return;
          }
        } catch {
          /* 別用途 */
        }
        reject(new Error(`${origin} は別の用途で使用中です。`));
        return;
      }
      reject(error);
    });
    server.listen(listenPort, host, () => {
      console.log(`画像: ${origin}`);
      resolve(server);
    });
  });
}

if (invokedDirectly) {
  const imagesOnly = process.argv.includes('--images-only');
  const servers = [];
  try {
    const priv = await listenImageServer(createImageServer(imageRoot, base), port, base);
    if (priv) servers.push(priv);
    if (fs.existsSync(publicRoot)) {
      const pub = await listenImageServer(createImageServer(publicRoot, publicBase), publicPort, publicBase);
      if (pub) servers.push(pub);
    }
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
  if (!imagesOnly) startAstro(() => {
    for (const server of servers) server.close();
  });
}
