import { spawn, execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoPath = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * @param {{ pid: number, ppid: number, command: string }[]} processes
 * @param {{ pid: number, ports: number[] }[]} listeners
 * @param {string} repo
 */
export function findRunningAdmin(processes, listeners, repo) {
  const astro = processes.filter(
    (proc) =>
      proc.command.includes(repo) &&
      proc.command.includes(`${join('node_modules', '.bin', 'astro')} dev`),
  );
  if (astro.length === 0) return null;
  const tinacms = processes.find(
    (proc) => proc.command.includes(repo) && proc.command.includes(`${join('node_modules', '.bin', 'tinacms')} dev`),
  );
  const chosen = tinacms && astro.find((proc) => proc.ppid === tinacms.pid);
  if (!chosen) return null;
  const listener = listeners.find((item) => item.pid === chosen.pid && item.ports.length > 0);
  const port = listener?.ports.find((value) => value !== 9000 && value !== 4001);
  if (!port) return null;
  return { port, url: `http://localhost:${port}/admin/index.html` };
}

/** @param {string} text */
export function parsePs(text) {
  return text
    .split('\n')
    .map((line) => {
      const match = line.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/);
      if (!match) return null;
      return { pid: Number(match[1]), ppid: Number(match[2]), command: match[3] };
    })
    .filter(Boolean);
}

/** @param {string} text */
export function parseLsof(text) {
  /** @type {{ pid: number, ports: number[] }[]} */
  const records = [];
  /** @type {{ pid: number, ports: number[] } | null} */
  let current = null;
  for (const line of text.split('\n')) {
    if (!line) continue;
    const tag = line[0];
    const value = line.slice(1);
    if (tag === 'p') {
      current = { pid: Number(value), ports: [] };
      records.push(current);
    } else if (tag === 'n' && current) {
      const match = value.match(/:(\d+)$/);
      if (match) current.ports.push(Number(match[1]));
    }
  }
  return records;
}

function readSystem() {
  const ps = execFileSync('ps', ['-ax', '-o', 'pid=,ppid=,command='], { encoding: 'utf8' });
  const lsof = execFileSync('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fpn'], { encoding: 'utf8' });
  return findRunningAdmin(parsePs(ps), parseLsof(lsof), repoPath);
}

function openAdmin(url) {
  if (process.env.TINA_OPEN === '0' || !process.stdout.isTTY) return;
  spawn('open', [url], { stdio: 'ignore', detached: true }).unref();
}

function startTina() {
  const bin = join(repoPath, 'node_modules', '.bin', 'tinacms');
  const child = spawn(bin, ['dev', '-c', 'astro dev'], { cwd: repoPath, stdio: ['inherit', 'pipe', 'pipe'] });
  let pending = '';
  let opened = false;
  const watch = (chunk, dest) => {
    dest.write(chunk);
    pending = `${pending}${chunk}`.slice(-400);
    const match = pending.match(/Local\s+(https?:\/\/localhost:\d+)/);
    if (!match || opened) return;
    opened = true;
    const url = `${match[1]}/admin/index.html`;
    process.stdout.write(`\n管理画面: ${url}\n`);
    openAdmin(url);
  };
  child.stdout.on('data', (chunk) => watch(chunk, process.stdout));
  child.stderr.on('data', (chunk) => watch(chunk, process.stderr));
  child.on('exit', (code) => process.exit(code ?? 1));
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => child.kill(signal));
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const running = readSystem();
  if (running) {
    process.stdout.write(`起動済みです。管理画面: ${running.url}\n`);
    openAdmin(running.url);
  } else {
    startTina();
  }
}
