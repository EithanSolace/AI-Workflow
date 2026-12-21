'use strict';

// All material with personal data lives outside the portable folder.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { root } = require('./config.cjs');

function inside(parent, child) {
  const rel = path.relative(parent, child);
  return rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}

function privateFile(file) {
  if (!path.isAbsolute(file) || (process.platform === 'win32' && file.startsWith('\\\\'))) {
    throw new Error('Use an absolute path on local storage.');
  }
  const st = fs.lstatSync(file);
  if (!st.isFile() || st.nlink !== 1 || st.size > 32 * 1024 * 1024) {
    throw new Error('Expected a regular local config file (no links, at most 32 MiB).');
  }
  const full = fs.realpathSync.native(file);
  if (inside(fs.realpathSync.native(root), full)) throw new Error('Choose a file outside AI Workflow.');
  return full;
}

function storePath() {
  const base = (process.platform === 'win32' && process.env.LOCALAPPDATA) || os.homedir();
  return path.join(fs.realpathSync.native(base), '.ai-workflow');
}

function protect(dir) {
  if (process.platform !== 'win32') {
    fs.chmodSync(dir, 0o700);
    return;
  }
  const run = (name, args) => execFileSync(path.join(process.env.SystemRoot, 'System32', name), args,
    { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], timeout: 10000 });
  const sid = run('whoami.exe', ['/user', '/fo', 'csv', '/nh']).match(/S-1-\d+(?:-\d+)+/i);
  if (!sid) throw new Error('Cannot identify the current Windows account.');
  run('icacls.exe', [dir, '/inheritance:r', '/grant:r', '*' + sid[0] + ':(OI)(CI)F']);
}

function privateDir(prefix) {
  const base = storePath();
  if (inside(fs.realpathSync.native(root), base)) throw new Error('Unsafe private data path.');
  if (!fs.existsSync(base)) fs.mkdirSync(base, { mode: 0o700 });
  const st = fs.lstatSync(base);
  if (!st.isDirectory() || st.isSymbolicLink() || (process.getuid && st.uid !== process.getuid())) {
    throw new Error('Invalid private directory owner or type.');
  }
  protect(base);
  const dir = fs.mkdtempSync(path.join(base, prefix + '-'));
  if (process.platform !== 'win32') protect(dir);
  return dir;
}

function writeNew(file, data) {
  fs.writeFileSync(file, data, { mode: 0o600, flag: 'wx' });
}
const hash = data => createHash('sha256').update(data).digest('hex');

function backup(paths) {
  const files = paths.map(privateFile);
  if (!files.length || new Set(files).size !== files.length) throw new Error('Supply distinct existing files.');
  if (files.some(file => inside(storePath(), file))) throw new Error('Cannot back up the workflow private store itself.');
  const dir = privateDir('backup');
  const items = files.map((file, i) => {
    const data = fs.readFileSync(file);
    writeNew(path.join(dir, i + '.original'), data);
    return { file, before: hash(data) };
  });
  writeNew(path.join(dir, 'manifest.json'), JSON.stringify(items, null, 2));
  return { backup: dir, files: items.length };
}

function openBackup(input) {
  const dir = fs.realpathSync.native(input);
  if (path.dirname(dir) !== storePath() || !/^backup-[a-zA-Z0-9]{6}$/.test(path.basename(dir))) {
    throw new Error('Expected a backup made on this machine.');
  }
  const items = JSON.parse(fs.readFileSync(privateFile(path.join(dir, 'manifest.json')), 'utf8'));
  if (!Array.isArray(items) || !items.length) throw new Error('Invalid backup inventory.');
  const records = items.map((item, i) => {
    const file = privateFile(item.file);
    const original = fs.readFileSync(privateFile(path.join(dir, i + '.original')));
    if (hash(original) !== item.before || file !== item.file || inside(storePath(), file)) {
      throw new Error('Backup or destination changed. Check privately before restoring.');
    }
    return { file, original, current: fs.readFileSync(file) };
  });
  return { records, stamp: path.join(dir, 'after.json') };
}

// Record the resulting version once. Later user edits must survive a rollback.
function seal(dir) {
  const { records, stamp } = openBackup(dir);
  writeNew(stamp, JSON.stringify(records.map(r => hash(r.current))));
  return { sealed: records.length };
}

function restore(dir) {
  const { records, stamp } = openBackup(dir);
  const after = JSON.parse(fs.readFileSync(privateFile(stamp), 'utf8'));
  const changed = records.filter(({ current, original }, i) => {
    if (current.equals(original)) return false;
    if (hash(current) !== after[i]) throw new Error('Later edits detected. No files restored. Merge privately.');
    return true;
  });
  if (!changed.length) return { restored: 0 };
  // Retain the previous version as well. Write in place to preserve the target file's ACL.
  const previous = backup(changed.map(r => r.file));
  for (const { file, current, original } of changed) {
    if (privateFile(file) !== file || !fs.readFileSync(file).equals(current)) {
      throw new Error('Destination changed during restore. Inspect the backup directory.');
    }
    fs.writeFileSync(file, original, { flag: 'r+' });
    fs.truncateSync(file, original.length);
  }
  seal(previous.backup);
  return { restored: changed.length, undo: previous.backup };
}

module.exports = { privateDir, privateFile, writeNew, backup, seal, restore };
