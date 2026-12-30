#!/usr/bin/env node
// Records the README's preview clip: Prism at its normal window size
// (1440x880) with four stand-in streams (bench/make-video.sh; no real
// streams), driven by bench/hook.js's "show" script. Makes docs/preview.gif.
//
//   node bench/preview.js [out.gif]
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const server = require('./server');

const W = 1440, H = 880, DISPLAY = ':93';
const appDir = path.join(__dirname, '..');
const out = path.resolve(process.argv[2] || path.join(appDir, 'docs', 'preview.gif'));
const electron = require(require.resolve('electron', { paths: [appDir] }));

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-preview-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', path.join(tmp, 'k.pem'), '-out', path.join(tmp, 'c.pem'), '-days', '2', '-subj', '/CN=bench'], { stdio: 'ignore' });
  const channels = (process.env.BENCH_CHANNELS || 'aurora,fractal,petri,lattice').split(',');
  const srv = await server.start({ chat: true, media: process.env.BENCH_MEDIA || path.join(__dirname, 'media-preview'), channels, key: fs.readFileSync(path.join(tmp, 'k.pem')), cert: fs.readFileSync(path.join(tmp, 'c.pem')) });
  const xvfb = spawn('Xvfb', [DISPLAY, '-screen', '0', `${W}x${H}x24`, '-nolisten', 'tcp'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));

  const launch = path.join(tmp, 'launch');
  fs.mkdirSync(launch);
  const pkg = require(path.join(appDir, 'package.json'));
  fs.writeFileSync(path.join(launch, 'package.json'), JSON.stringify({ name: pkg.name, productName: pkg.productName, version: pkg.version, main: 'boot.js' }));
  fs.writeFileSync(path.join(launch, 'boot.js'), `require(${JSON.stringify(path.join(__dirname, 'hook.js'))});\nrequire(${JSON.stringify(path.join(appDir, 'src', 'main', 'main.js'))});\n`);
  const env = { ...process.env, DISPLAY, BENCH_MODE: 'show', BENCH_APP: appDir, BENCH_DATA: path.join(tmp, 'data'), BENCH_PORT: String(srv.port), BENCH_W: String(W), BENCH_H: String(H),
    BENCH_LABELS: process.env.BENCH_LABELS || 'Aurora,Fractal,Petri,Lattice', BENCH_CHAT: '1' };
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy', 'ALL_PROXY', 'all_proxy', 'NO_PROXY', 'no_proxy']) delete env[k];
  const p = spawn(electron, ['--no-sandbox', launch], { env });
  const raw = path.join(tmp, 'raw.mp4');
  let rec = null;
  let log = '';
  const onData = (d) => {
    log += d;
    if (!rec && log.includes('NOTE playing')) {
      rec = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'x11grab', '-video_size', `${W}x${H}`, '-framerate', '30', '-draw_mouse', '1', '-i', DISPLAY,
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-pix_fmt', 'yuv444p', raw], { stdio: ['pipe', 'inherit', 'inherit'] });
    }
    if (rec && log.includes('NOTE done') && !rec.stopping) { rec.stopping = true; rec.stdin.write('q'); }
  };
  p.stdout.on('data', onData);
  p.stderr.on('data', onData);
  await new Promise((r) => p.on('exit', r));
  if (rec) await new Promise((r) => (rec.exitCode !== null ? r() : rec.on('exit', r)));
  xvfb.kill();
  srv.server.close();
  if (!rec) { console.error(log.slice(-3000)); process.exit(1); }
  fs.copyFileSync(raw, path.join(os.tmpdir(), 'prism-preview-raw.mp4'));
  // GIF at the window's own size: 10 frames a second, one shared palette.
  fs.mkdirSync(path.dirname(out), { recursive: true });
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-ss', '1.2', '-t', '11', '-i', raw, '-vf',
    `fps=10,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`, out]);
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(out, Math.round(fs.statSync(out).size / 1024) + ' KB');
})();
