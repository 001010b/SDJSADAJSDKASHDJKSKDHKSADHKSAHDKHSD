// AI Solver build — no dependencies, needs Node 18+.
//
//   node tools/build.mjs                         → dist/ (full userscript + extension zip)
//   node tools/build.mjs https://you.github.io/ai-solver/   → also the small loader userscript
//
// On GitHub, the workflow in .github/workflows/pages.yml runs this automatically
// with the right site address. When ../private/keys.txt exists (only on your own
// computer), it also makes personal copies with your keys in ../private/out/.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PRIVATE = path.resolve(ROOT, '..', 'private');
const EXT = path.join(ROOT, 'extension');
const DIST = path.join(ROOT, 'dist');
const read = (file) => fs.readFileSync(file, 'utf8');
const manifest = JSON.parse(read(path.join(EXT, 'manifest.json')));
const VERSION = manifest.version;

function normalizeSite(value) {
  if (!value) return '';
  try {
    const url = new URL(String(value).trim());
    if (url.protocol !== 'https:') return '';
    return `${url.origin}${url.pathname.replace(/\/?$/, '/')}`;
  } catch {
    return '';
  }
}

function readPrivate() {
  const file = path.join(PRIVATE, 'keys.txt');
  if (process.env.CI || !fs.existsSync(file)) return null;
  const keys = [];
  let site = '';
  for (const rawLine of read(file).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const siteMatch = /^site\s*[:=]\s*(\S+)/i.exec(line);
    if (siteMatch) { site = normalizeSite(siteMatch[1]); continue; }
    for (const part of line.split(/[\s,;]+/)) if (/^[A-Za-z0-9][A-Za-z0-9._-]{29,250}$/.test(part) && !keys.includes(part)) keys.push(part);
  }
  return { keys, site };
}

const privateConfig = readPrivate();
const SITE = normalizeSite(process.argv[2] || process.env.SITE_URL || '') ||
  (process.env.GITHUB_REPOSITORY ? (() => {
    const [owner, repo] = process.env.GITHUB_REPOSITORY.split('/');
    return repo.toLowerCase() === `${owner.toLowerCase()}.github.io` ? `https://${repo}/` : `https://${owner}.github.io/${repo}/`;
  })() : '') ||
  privateConfig?.site || '';

const CORE = ['core/ai.js', 'core/page.js', 'core/engine.js'];

function header({ loader }) {
  const lines = [
    '// ==UserScript==',
    `// @name         AI Solver${loader ? '' : ' (full)'}`,
    '// @namespace    ai-solver',
    `// @version      ${VERSION}`,
    '// @description  يقرأ الصفحة ويحل الأسئلة ويعبّي الخانات بـ Gemini — مع وضع مدرستي.',
    '// @match        *://*/*',
    '// @run-at       document-idle',
    '// @inject-into  content',
    '// @grant        GM.getValue',
    '// @grant        GM.setValue',
    '// @grant        GM.xmlHttpRequest',
    '// @grant        GM_getValue',
    '// @grant        GM_setValue',
    '// @grant        GM_xmlhttpRequest',
    '// @connect      generativelanguage.googleapis.com',
    '// @connect      *'
  ];
  if (loader) {
    for (const file of CORE) lines.push(`// @require      ${SITE}extension/${file}?v=${VERSION}`);
    lines.push(`// @updateURL    ${SITE}dist/ai-solver-loader.user.js`, `// @downloadURL  ${SITE}dist/ai-solver-loader.user.js`);
  } else if (SITE) {
    lines.push(`// @updateURL    ${SITE}dist/ai-solver.user.js`, `// @downloadURL  ${SITE}dist/ai-solver.user.js`);
  }
  lines.push('// ==/UserScript==', '');
  return lines.join('\n');
}

function adapter({ keys = [], site = SITE } = {}) {
  return read(path.join(ROOT, 'userscript', 'adapter.js'))
    .replace('__AI_SOLVER_VERSION__', () => VERSION)
    .replace('__AI_SOLVER_SITE__', () => site || '')
    .replace('/*BAKED_KEYS*/[]/*END_BAKED_KEYS*/', () => JSON.stringify(keys));
}

function fullUserscript(options = {}) {
  const parts = [header({ loader: false })];
  for (const file of CORE) parts.push(`// ---- ${file}\n${read(path.join(EXT, file))}`);
  parts.push(`// ---- adapter\n${adapter(options)}`);
  return parts.join('\n');
}

// ---------------------------------------------------------------- zip
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function listFiles(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full, base));
    else out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out.sort();
}

function makeZip(files) {
  const chunks = [];
  const central = [];
  let offset = 0;
  const time = 0;
  const date = ((2026 - 1980) << 9) | (1 << 5) | 1;
  for (const { name, data } of files) {
    const nameBuffer = Buffer.from(name, 'utf8');
    const compressed = zlib.deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, nameBuffer, compressed);
    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50, 0);
    record.writeUInt16LE(20, 4);
    record.writeUInt16LE(20, 6);
    record.writeUInt16LE(0x0800, 8);
    record.writeUInt16LE(8, 10);
    record.writeUInt16LE(time, 12);
    record.writeUInt16LE(date, 14);
    record.writeUInt32LE(crc, 16);
    record.writeUInt32LE(compressed.length, 20);
    record.writeUInt32LE(data.length, 24);
    record.writeUInt16LE(nameBuffer.length, 28);
    record.writeUInt32LE(0, 30);
    record.writeUInt32LE(0, 34);
    record.writeUInt32LE(0, 38);
    record.writeUInt32LE(offset, 42);
    central.push(record, nameBuffer);
    offset += local.length + nameBuffer.length + compressed.length;
  }
  const centralBuffer = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBuffer.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, centralBuffer, end]);
}

function extensionFiles(folderName, keysFile) {
  return listFiles(EXT).map((name) => ({
    name: `${folderName}/${name}`,
    data: name === 'keys.local.js' && keysFile ? Buffer.from(keysFile, 'utf8') : fs.readFileSync(path.join(EXT, name))
  }));
}

function keysFile(keys, site) {
  return `// Personal copy — contains your Gemini keys. Never upload this folder.\nself.AI_SOLVER_KEYS = ${JSON.stringify(keys)};\nself.AI_SOLVER_SITE = ${JSON.stringify(site || '')};\n`;
}

// ---------------------------------------------------------------- build
fs.mkdirSync(DIST, { recursive: true });
const publicKeys = read(path.join(EXT, 'keys.local.js'));
if (/AIza[0-9A-Za-z_-]{20,}|AQ\.[0-9A-Za-z._-]{20,}/.test(publicKeys)) {
  console.error('✖ extension/keys.local.js has a key in it. Empty it before building the public copy (put keys in private/keys.txt instead).');
  process.exit(1);
}

fs.writeFileSync(path.join(DIST, 'ai-solver.user.js'), fullUserscript());
if (SITE) {
  fs.writeFileSync(path.join(DIST, 'ai-solver-loader.user.js'), `${header({ loader: true })}\n${adapter()}`);
} else if (fs.existsSync(path.join(DIST, 'ai-solver-loader.user.js'))) {
  fs.rmSync(path.join(DIST, 'ai-solver-loader.user.js'));
}
fs.writeFileSync(path.join(DIST, 'ai-solver-extension.zip'), makeZip(extensionFiles('AI-Solver-extension')));
fs.writeFileSync(path.join(DIST, 'version.json'), `${JSON.stringify({ version: VERSION, site: SITE, loader: Boolean(SITE) }, null, 2)}\n`);
console.log(`✔ AI Solver ${VERSION} → dist/ ${SITE ? `(site ${SITE})` : '(no site address: loader skipped)'}`);

if (privateConfig && !privateConfig.keys.length) {
  console.log('ℹ private/keys.txt has no keys yet: personal copies skipped.');
}
if (privateConfig?.keys.length) {
  const out = path.join(PRIVATE, 'out');
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const site = privateConfig.site || SITE;
  fs.writeFileSync(path.join(out, 'AI-Solver-personal.user.js'), fullUserscript({ keys: privateConfig.keys, site }));
  const files = extensionFiles('AI-Solver-personal-extension', keysFile(privateConfig.keys, site));
  for (const file of files) {
    const target = path.join(out, ...file.name.split('/'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.data);
  }
  console.log(`✔ personal copies with ${privateConfig.keys.length} key(s) → private/out/ (never upload these)`);
}
