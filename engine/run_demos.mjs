import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ENGINE_DIR = import.meta.dirname;
const REPO_ROOT = path.resolve(ENGINE_DIR, '..');
const PYTHON = process.env.PYTHON_BIN || (process.platform === 'win32' ? 'python' : 'python3');

const DEMOS = [
  {
    id: '01_2d_modern',
    label: '2D Modern (Bean-Head + 3D Sobel Ink & DOF)',
    web: path.join(ENGINE_DIR, 'styles', '01_2d_modern'),
    mood: 'playful',
    text: 'เคยสงสัยไหมครับ ทำไมเครื่องบินต้องเปิดม่านหน้าต่างตอนลงจอด | ไม่ใช่เพราะอยากให้ชมวิว แต่เพราะสายตาคุณต้องปรับแสงไว้ | เผื่อต้องอพยพฉุกเฉินภายในเก้าสิบวินาทีครับ',
    sfx: [
      { t: 0.15, type: 'pop' },
      { t: 3.15, type: 'whoosh' },
      { t: 6.95, type: 'boom' },
      { t: 7.45, type: 'ding' },
    ],
  },
  {
    id: '02_3d_zackd',
    label: '3D Science Cutaway Explainer',
    web: path.join(ENGINE_DIR, 'styles', '02_3d_zackd'),
    mood: 'science',
    text: 'ทำไมกินน้ำแข็งเร็วๆ แล้วปวดจี๊ดขึ้นสมอง | ความเย็นไม่ได้โดนสมอง แต่มันแช่แข็งเส้นเลือดบนเพดานปากจนหดตัว | แล้วหลอกเส้นประสาทว่าหัวคุณกำลังจะระเบิด',
    sfx: [
      { t: 0.2, type: 'whoosh' },
      { t: 3.2, type: 'sparkle' },
      { t: 7.0, type: 'boom' },
      { t: 7.5, type: 'tick' },
      { t: 8.1, type: 'tick' },
    ],
  },
  {
    id: '03_3d_fern_netflix',
    label: '3D Atmospheric Documentary / Mystery',
    web: path.join(ENGINE_DIR, 'styles', '03_3d_fern_netflix'),
    mood: 'mystery',
    text: 'ตีสองสิบห้านาที ไฟทั้งโรงเรียนดับสนิท แต่เสียงกริ่งกลับดังขึ้นเองสามครั้ง | กล้องวงจรปิดจับภาพเงาดำยืนอยู่หน้าห้องสมุด | ทั้งที่ประตูถูกล็อกจากด้านใน',
    sfx: [
      { t: 1.6, type: 'ding', gain: 0.7 },
      { t: 2.1, type: 'ding', gain: 0.7 },
      { t: 2.6, type: 'ding', gain: 0.7 },
      { t: 3.6, type: 'boom', gain: 0.85 },
      { t: 7.4, type: 'boom', gain: 0.9 },
    ],
  },
  {
    id: '04_3d_voxel_roblox',
    label: '3D Voxel / Blocky Storytelling',
    web: path.join(ENGINE_DIR, 'styles', '04_3d_voxel_roblox'),
    mood: 'playful',
    text: 'เกิดอะไรขึ้นถ้าไฟฟ้าดับพร้อมกันทั้งเมืองบล็อก | วินาทีแรกสัญญาณไฟจราจรพังหมดทุกคนแตกตื่น | เหลือแค่คนถือไฟฉายอันเดียวที่กลายเป็นราชาของเมืองนี้',
    sfx: [
      { t: 0.2, type: 'pop' },
      { t: 3.15, type: 'boom' },
      { t: 4.35, type: 'sparkle' },
      { t: 7.15, type: 'ding' },
    ],
  },
  {
    id: '05_2d_whiteboard',
    label: '2D Cream-Paper Whiteboard Stickman',
    web: path.join(ENGINE_DIR, 'styles', '05_2d_whiteboard'),
    mood: 'whiteboard',
    text: 'กฎสามวินาทีที่ทำให้คนไม่กล้าปฏิเสธคุณ | ก่อนขอความช่วยเหลือให้เรียกชื่อเขาแล้วเว้นจังหวะสามวิ | สมองอีกฝ่ายจะเปิดโหมดรับฟังอัตโนมัติทันทีครับ',
    sfx: [
      { t: 0.35, type: 'pop' },
      { t: 3.4, type: 'whoosh' },
      { t: 4.1, type: 'tick' },
      { t: 4.8, type: 'tick' },
      { t: 5.5, type: 'tick' },
      { t: 7.1, type: 'ding' },
    ],
  },
  {
    id: '06_2d_thai_spooky_comedy',
    label: '2D Atmospheric Night Comedy',
    web: path.join(ENGINE_DIR, 'styles', '06_2d_thai_spooky_comedy'),
    mood: 'spooky_comedy',
    text: 'ผีต้นไทรพยายามใบ้เลขเด็ดให้ชาวบ้าน | อุส่าห์ชูสามนิ้วชัดๆ แต่ชาวบ้านดันวิ่งหนีป่าราบ | แล้วเอาเลขทะเบียนมอเตอร์ไซค์ไปซื้อแทนซะงั้น',
    sfx: [
      { t: 0.25, type: 'sparkle' },
      { t: 3.45, type: 'boing' },
      { t: 4.0, type: 'whoosh' },
      { t: 7.2, type: 'pop' },
    ],
  },
];

const results = [];
const outDir = path.join(REPO_ROOT, 'out');
fs.mkdirSync(outDir, { recursive: true });

for (const d of DEMOS) {
  console.log(`\n========== [${d.id}] ${d.label} ==========`);
  const workDir = path.join(REPO_ROOT, 'demos', d.id);
  const stillsDir = path.join(workDir, 'stills');
  fs.mkdirSync(workDir, { recursive: true });

  const voiceMp3 = path.join(workDir, 'voice.mp3');
  const wordsJson = path.join(workDir, 'words.json');
  const mixWav = path.join(workDir, 'mix.wav');
  const subsAss = path.join(workDir, 'captions.ass');
  const outMp4 = path.join(outDir, `${d.id}.mp4`);
  const sheetJpg = path.join(outDir, `sheet_${d.id}.jpg`);

  execFileSync(PYTHON, [
    path.join(ENGINE_DIR, 'core', 'tts_and_sync.py'),
    '--text', d.text,
    '--out-audio', voiceMp3,
    '--out-words', wordsJson,
    '--tempo', '1.16',
  ], { cwd: REPO_ROOT, stdio: 'inherit' });

  const meta = JSON.parse(fs.readFileSync(wordsJson, 'utf8'));

  execFileSync(PYTHON, [
    path.join(ENGINE_DIR, 'core', 'audio_mixer.py'),
    '--voice', voiceMp3,
    '--out', mixWav,
    '--mood', d.mood,
    '--sfx-json', JSON.stringify(d.sfx),
  ], { cwd: REPO_ROOT, stdio: 'inherit' });

  execFileSync(PYTHON, [
    path.join(ENGINE_DIR, 'core', 'captions.py'),
    wordsJson,
    subsAss,
  ], { cwd: REPO_ROOT, stdio: 'inherit' });

  const renderOut = execFileSync('node', [
    path.join(ENGINE_DIR, 'core', 'render_fast.mjs'),
    '--web', d.web,
    '--frames', String(meta.frames),
    '--audio', mixWav,
    '--subs', subsAss,
    '--out', outMp4,
    '--stillsDir', stillsDir,
  ], { cwd: REPO_ROOT, encoding: 'utf8' });

  const stat = JSON.parse(renderOut.trim().split('\n').pop());
  console.log('RENDER BENCHMARK:', stat);

  execFileSync(PYTHON, [
    path.join(ENGINE_DIR, 'core', 'sheet.py'),
    stillsDir,
    sheetJpg,
    '6',
  ], { cwd: REPO_ROOT, stdio: 'inherit' });

  results.push({ id: d.id, label: d.label, durationSec: meta.duration, provider: meta.provider, ...stat });
}

fs.writeFileSync(path.join(outDir, 'benchmarks.json'), JSON.stringify(results, null, 2), 'utf8');
console.log('\nAll 6 procedural demos rendered. Benchmarks written to out/benchmarks.json');
