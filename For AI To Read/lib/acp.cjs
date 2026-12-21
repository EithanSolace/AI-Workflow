'use strict';

const fs = require('node:fs');
const path = require('node:path');

const desktopEntry = 'dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js';
const npmEntry = 'node_modules/@deepseek-ai/dsh/lib/bin.js';
const normalized = file => file.replace(/\\/g, '/').toLowerCase();

function matchesHarness(command, args, environment) {
  // T3 on Windows can store the executable behind dsh.cmd instead of the shim.
  if (command === 'deepseek harness.exe') {
    if (args[0] !== '--expose-internals' || !normalized(args[1] || '').endsWith('/' + desktopEntry) ||
        !Array.isArray(environment) || !environment.some(e => e?.name === 'ELECTRON_RUN_AS_NODE' && e.value === '1')) {
      return false;
    }
    args = args.slice(2);
  } else if (command === 'node.exe' || command === 'node') {
    if (!normalized(args[0] || '').endsWith('/' + npmEntry)) return false;
    args = args.slice(1);
  } else if (!/^dsh(?:\.(?:exe|cmd|ps1|bat))?$/.test(command)) return false;

  // Both "dsh acp" and "dsh --profile acp" can have private patch overlays.
  const profile = args[0] === '--profile' ? 1 : 0;
  if (args[profile] !== 'acp') return false;
  for (let i = profile + 1; i < args.length; i += 2) {
    if (args[i] !== '--patch' || !args[i + 1]?.trim()) return false;
  }
  return true;
}

function matchesLocalAcp(agent, instance) {
  const { source, commandPath, commandArgs: args } = instance.config || {};
  if (source !== 'local' || typeof commandPath !== 'string' ||
      !Array.isArray(args) || !args.every(arg => typeof arg === 'string')) return false;
  const command = path.win32.basename(commandPath).toLowerCase();
  if (agent.cli === 'dsh') return matchesHarness(command, args, instance.environment);
  return command.replace(/\.(exe|cmd)$/, '') === agent.cli &&
    args.length === agent.args.length && args.every((arg, i) => arg === agent.args[i]);
}

function isFile(file) {
  try { return fs.statSync(file).isFile(); } catch { return false; }
}

function localAcpDraft(binary, args, locate) {
  const config = { source: 'local', commandPath: binary, commandArgs: [...args] };
  if (!/\.(cmd|bat|ps1)$/i.test(binary)) return { config };
  // Local ACP launches without a shell. Resolve known layouts only, never run a wrapper.
  if (!/^dsh\.(cmd|ps1)$/i.test(path.basename(binary))) return null;
  const dir = path.dirname(binary);
  if (normalized(binary).endsWith('/resources/runtime/cli/bin/dsh.cmd')) {
    const resources = path.resolve(dir, '../../..');
    const archive = path.join(resources, 'app.asar');
    config.commandPath = path.join(resources, '..', 'DeepSeek Harness.exe');
    if (!isFile(config.commandPath) || !isFile(archive)) return null;
    config.commandArgs.unshift('--expose-internals', path.join(archive, desktopEntry));
    return { config, environment: [{ name: 'ELECTRON_RUN_AS_NODE', value: '1', sensitive: false }] };
  }
  const script = path.join(dir, npmEntry);
  if (!isFile(script)) return null;
  const sibling = path.join(dir, 'node.exe');
  const node = isFile(sibling) ? sibling : locate('node');
  if (!node || path.basename(node).toLowerCase() !== 'node.exe') return null;
  config.commandPath = node;
  config.commandArgs.unshift(script);
  return { config };
}

module.exports = { matchesLocalAcp, localAcpDraft };
