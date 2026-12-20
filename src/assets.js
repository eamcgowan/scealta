'use strict';
// In development, files come from /public. In the single-file build they are baked in (assets.generated.js).
const fs = require('node:fs');
const path = require('node:path');

let embedded = null;
try { embedded = require('./assets.generated'); } catch { embedded = null; }

const publicDir = path.join(__dirname, '..', 'public');

function get(name) {
  if (name.includes('..') || name.includes('\0')) return null;
  if (embedded) {
    const b64 = embedded[name];
    return b64 ? Buffer.from(b64, 'base64') : null;
  }
  const file = path.join(publicDir, name);
  if (!file.startsWith(publicDir)) return null;
  try { return fs.statSync(file).isFile() ? fs.readFileSync(file) : null; } catch { return null; }
}

module.exports = { get };
