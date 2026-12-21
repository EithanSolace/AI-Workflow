#!/usr/bin/env node
'use strict';

const { readConfig, plan } = require('./lib/config.cjs');
const { stageClash } = require('./lib/clash.cjs');
const { inspect } = require('./lib/inspect.cjs');
const { t3Draft } = require('./lib/t3.cjs');
const { backup, seal, restore } = require('./lib/private.cjs');

const usage = [
  'node "For AI To Read/workflow.cjs" [--config <file.json>] <command>',
  '  Default configuration: configuration.json (workflow root)',
  '  plan                              validate the configuration and list selected stages (default)',
  '  inspect [--clash-dir <folder>]     read local configuration hints and selected Tailscale status',
  '  t3-draft                          preview missing T3 provider entries, never edit T3',
  '  clash [--node-file <file> | --node-stdin | --from-profile]  stage a private profile script only',
  '  backup <file> ...                 save existing absolute config paths privately',
  '  seal <backup-directory>           record the versions after one change',
  '  restore <backup-directory>        restore only if no intervening edits are found',
  'Read For AI To Read/AGENTS.md before setup. Never pass credentials on a command line.',
].join('\n');

function run(args) {
  let file;
  if (args[0] === '--config') {
    args.shift();
    file = args.shift();
    if (!file) throw new Error(usage);
  }
  const command = args.shift() || 'plan';
  if (!file) {
    if (command === 'backup' && args.length) return backup(args);
    if (command === 'seal' && args.length === 1) return seal(args[0]);
    if (command === 'restore' && args.length === 1) return restore(args[0]);
  }
  if (command === 'plan' && !args.length) return plan(readConfig(file));
  if (command === 't3-draft' && !args.length) return t3Draft(readConfig(file));
  if (command === 'inspect' && (!args.length || (args.length === 2 && args[0] === '--clash-dir'))) {
    return inspect(readConfig(file), args[1]);
  }
  if (command === 'clash') return stageClash(readConfig(file), args);
  if (command === '--help' || command === 'help') return usage;
  throw new Error(usage);
}

if (require.main === module) {
  try {
    const result = run(process.argv.slice(2));
    console.log(typeof result === 'string' ? result : JSON.stringify(result, null, 2));
  } catch (err) {
    // Avoid disclosing paths, inputs or raw parser output on stderr.
    if (err.code) console.error('Operation failed (' + err.code + '). Check the private path and permissions.');
    else if (err instanceof SyntaxError) console.error('Invalid local JSON. Inspect the file privately.');
    else console.error(err.message);
    process.exitCode = 1;
  }
}

module.exports = { run };
