// Hardware-Accelerated Piped Video Renderer
// Streams WebGL / Canvas2D frames from headless Playwright Chromium directly into FFmpeg image2pipe
// (eliminates intermediate frame disk I/O and achieves 22-53 FPS at 1080x1920 on RTX-class GPUs).
//
// Usage:
//   node engine/core/render_fast.mjs --web engine/styles/01_2d_modern --frames 300 \
//     --audio out/mix.wav --subs out/captions.ass --out out/video.mp4 --stillsDir out/stills
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const k = argv[i].slice(2);
      const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : '1';
      args[k] = v;
    }
  }
  return args;
}

const args = parseArgs(process.argv);
const W = Number(args.w || 1080);
const H = Number(args.h || 1920);
const FPS = Number(args.fps || 30);
const N = Number(args.frames || 300);
const webRoot = path.resolve(args.web);
const coreRoot = import.meta.dirname;
const repoRoot = path.resolve(coreRoot, '../..');
const threeBuildDir = path.join(repoRoot, 'node_modules', 'three', 'build');
const outMp4 = path.resolve(args.out);
const stillsDir = args.stillsDir ? path.resolve(args.stillsDir) : null;
const quality = Number(args.quality || 0.90);

fs.mkdirSync(path.dirname(outMp4), { recursive: true });
if (stillsDir) fs.mkdirSync(stillsDir, { recursive: true });

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

const srv = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(req.url.split('?')[0]);
  let filePath;
  if (urlPath.startsWith('/core/')) {
    const rel = urlPath.slice('/core/'.length);
    const fromThree = path.join(threeBuildDir, rel);
    filePath = rel.startsWith('three') && fs.existsSync(fromThree) ? fromThree : path.join(coreRoot, rel);
  } else {
    filePath = path.join(webRoot, urlPath === '/' ? 'index.html' : urlPath);
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      if (urlPath !== '/favicon.ico') console.error('HTTP 404:', urlPath);
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': mime[path.extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  });
});

await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const port = srv.address().port;

const gpuFlags = process.env.SWIFTSHADER
  ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
  : process.platform === 'win32'
    ? ['--use-gl=angle', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--enable-webgl']
    : ['--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--enable-webgl'];

const browser = await chromium.launch({ args: gpuFlags });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => {
  console.error('PAGEERROR:', e.message);
  process.exit(2);
});
page.on('console', (m) => {
  if (m.type() === 'error') console.error('CONSOLE_ERR:', m.text());
});

const query = args.query ? '?' + args.query : '';
await page.goto(`http://127.0.0.1:${port}/index.html${query}`);
await page.waitForFunction('window.ready === true', null, { timeout: 60000 });

const gpuInfo = await page.evaluate(() => {
  const c = document.querySelector('canvas');
  try {
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (gl) {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      return dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'WebGL';
    }
    return 'Canvas2D';
  } catch {
    return 'Canvas2D';
  }
});

const ffArgs = [
  '-y',
  '-f', 'image2pipe',
  '-vcodec', 'mjpeg',
  '-framerate', String(FPS),
  '-i', 'pipe:0',
];
if (args.audio) ffArgs.push('-i', path.resolve(args.audio));
if (args.subs) {
  const subEsc = path.resolve(args.subs).replace(/\\/g, '/').replace(':', '\\:');
  ffArgs.push('-vf', `subtitles='${subEsc}'`);
}
ffArgs.push('-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-pix_fmt', 'yuv420p');
if (args.audio) ffArgs.push('-c:a', 'aac', '-b:a', '192k', '-shortest');
ffArgs.push(outMp4);

const ff = spawn('ffmpeg', ffArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
let ffErr = '';
ff.stderr.on('data', (d) => { ffErr += d.toString(); });

const qaSet = new Set(Array.from({ length: 6 }, (_, i) => Math.min(N - 1, Math.round((i + 0.5) * (N / 6)))));

const t0 = Date.now();
for (let f = 0; f < N; f++) {
  const b64 = await page.evaluate(({ frame, q }) => {
    window.renderFrame(frame);
    return document.querySelector('canvas').toDataURL('image/jpeg', q).split(',')[1];
  }, { frame: f, q: quality });
  const buf = Buffer.from(b64, 'base64');
  if (stillsDir && qaSet.has(f)) {
    fs.writeFileSync(path.join(stillsDir, `f${String(f).padStart(4, '0')}.jpg`), buf);
  }
  if (!ff.stdin.write(buf)) {
    await new Promise((r) => ff.stdin.once('drain', r));
  }
}
ff.stdin.end();
const exitCode = await new Promise((r) => ff.on('close', r));
const elapsedSec = (Date.now() - t0) / 1000;

await browser.close();
srv.close();

if (exitCode !== 0) {
  console.error('FFmpeg failed:', ffErr.slice(-1200));
  process.exit(1);
}

const stats = fs.statSync(outMp4);
const fpsReal = N / elapsedSec;
console.log(JSON.stringify({
  out: path.relative(repoRoot, outMp4),
  gpu: gpuInfo,
  frames: N,
  elapsedSec: Number(elapsedSec.toFixed(2)),
  renderFps: Number(fpsReal.toFixed(2)),
  est60sMin: Number(((1800 / fpsReal) / 60).toFixed(2)),
  sizeMB: Number((stats.size / 1048576).toFixed(2)),
}));
