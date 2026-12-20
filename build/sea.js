'use strict';
// Turns dist/scealta.cjs into a standalone program for THIS computer's system (no Node install needed to run it).
// For all platforms at once, see .github/workflows/release.yml.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');
const plat = { win32: 'windows', darwin: 'macos', linux: 'linux' }[process.platform] || process.platform;
const name = `scealta-${plat}-${process.arch}${process.platform === 'win32' ? '.exe' : ''}`;
const config = path.join(dist, 'sea-config.json');
fs.writeFileSync(config, JSON.stringify({
  main: path.join(dist, 'scealta.cjs'),
  output: path.join(dist, name),
  disableExperimentalSEAWarning: true,
  useCodeCache: false,
  useSnapshot: false,
}, null, 2));
execFileSync(process.execPath, ['--build-sea', config], { stdio: 'inherit' });
if (process.platform === 'darwin') {
  try { execFileSync('codesign', ['--sign', '-', '--force', path.join(dist, name)], { stdio: 'inherit' }); } catch { console.warn('codesign failed; run: codesign --sign - dist/' + name); }
}
console.log(`Built dist/${name}`);
