#!/usr/bin/env node
// Prism bench: start-up, memory and CPU with four Twitch tiles playing
// stand-in video (bench/make-video.sh makes it; no real streams are used).
//
//   node bench/run.js [--app <prism folder>] [--runs 3] [--json out.json]
//
// --app defaults to this checkout; point it at another copy (a git worktree
// of an older version) to compare. Runs Electron in a virtual screen (xvfb).
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
const appDir = path.resolve(opt('app', path.join(__dirname, '..')));
const runs = Number(opt('runs', 3));
const out = opt('json', null);
const extraEnv = {};
const { execFileSync } = require('child_process');
const server = require('./server');
const electron = require(require.resolve('electron', { paths: [appDir, path.join(__dirname, '..')] }));

let port = 0;
function once(i) {
  return new Promise((resolve) => {
    const data = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-bench-'));
    // A launcher folder: same name and version as the app, its main loads the
    // bench hook and then Prism's own main process.
    const launch = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-launch-'));
    const pkg = require(path.join(appDir, 'package.json'));
    fs.writeFileSync(path.join(launch, 'package.json'), JSON.stringify({ name: pkg.name, productName: pkg.productName, version: pkg.version, main: 'boot.js' }));
    fs.writeFileSync(path.join(launch, 'boot.js'), `require(${JSON.stringify(path.join(__dirname, 'hook.js'))});\nrequire(${JSON.stringify(path.join(appDir, 'src', 'main', 'main.js'))});\n`);
    const env = { ...process.env, ...extraEnv, BENCH_APP: appDir, BENCH_DATA: data, BENCH_PORT: String(port), BENCH_T0: String(Date.now()) };
    for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy', 'ALL_PROXY', 'all_proxy', 'NO_PROXY', 'no_proxy']) delete env[k];
    const p = spawn('xvfb-run', ['-a', '-s', '-screen 0 2600x1500x24', electron, '--no-sandbox', launch], { env });
    let buf = '';
    p.stdout.on('data', (d) => (buf += d));
    p.stderr.on('data', (d) => (buf += d));
    const kill = setTimeout(() => p.kill('SIGKILL'), 150000);
    p.on('exit', () => {
      clearTimeout(kill);
      fs.rmSync(data, { recursive: true, force: true });
      fs.rmSync(launch, { recursive: true, force: true });
      for (const l of buf.split('\n')) if (l.startsWith('NOTE ')) console.error(l);
      const line = buf.split('\n').find((l) => l.startsWith('BENCH '));
      if (!line) { console.error(`run ${i}: no result\n` + buf.slice(-3000)); return resolve(null); }
      const r = JSON.parse(line.slice(6));
      console.error(`run ${i}: ` + JSON.stringify({ ...r, muted: r.muted && { ...r.muted, procs: undefined }, oneWithSound: r.oneWithSound && { ...r.oneWithSound, procs: undefined } }));
      resolve(r);
    });
  });
}

(async () => {
  // The stand-in Twitch, with a certificate of its own made for this run.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-cert-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', path.join(tmp, 'k.pem'), '-out', path.join(tmp, 'c.pem'), '-days', '2', '-subj', '/CN=bench'], { stdio: 'ignore' });
  const media = process.env.BENCH_MEDIA || path.join(__dirname, 'media');
  const channels = (process.env.BENCH_CHANNELS || 'aurora,fractal,petri,lattice').split(',');
  const key = fs.readFileSync(path.join(tmp, 'k.pem')), cert = fs.readFileSync(path.join(tmp, 'c.pem'));
  fs.rmSync(tmp, { recursive: true, force: true });
  const results = [];
  for (let i = 1; i <= runs; i++) {
    // A fresh server each run: its live clock starts at the beginning of the
    // 150 s stand-in video.
    const srv = await server.start({ media, channels, key, cert });
    port = srv.port;
    const r = await once(i);
    srv.server.close();
    if (r && !r.error) results.push(r);
  }
  if (!results.length) process.exit(1);
  const avg = (f) => { const v = results.map(f).filter((x) => typeof x === 'number'); return v.length ? +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(2) : null; };
  const summary = {
    version: results[0].version, runs: results.length, window: results[0].window,
    shown: avg((r) => r.shown), firstTile: avg((r) => r.firstTile), allTiles: avg((r) => r.allTiles),
    mutedMB: avg((r) => r.muted.memMB), mutedCPU: avg((r) => r.muted.cpuPct),
    soundMB: avg((r) => r.oneWithSound.memMB), soundCPU: avg((r) => r.oneWithSound.cpuPct),
    playing: results.map((r) => r.oneWithSound.playing),
    stalls: results.map((r) => [r.muted.startupStalls, r.muted.stalls, r.oneWithSound.stalls]), fps: results.map((r) => r.muted.framesPerSec), segmentMB: avg((r) => r.muted.segmentMB)
  };
  console.log(JSON.stringify(summary, null, 1));
  if (out) fs.writeFileSync(out, JSON.stringify({ summary, results }, null, 1));
})();
