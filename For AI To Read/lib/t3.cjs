'use strict';

// A patch preview for selected providers in T3 0.1.16.
// It deliberately omits ALL existing instance values, account data and other T3 settings.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { plan } = require('./config.cjs');
const { findProgram, matchesInstance, hasProviderCandidate } = require('./inspect.cjs');
const { localAcpDraft } = require('./acp.cjs');

const ids = {
  codex: 'codex', claude_code: 'claudeAgent', grok_build: 'grok',
  antigravity: 'antigravity', opencode: 'opencode', deepseek_harness: 'deepseek-harness',
};

function newInstances(c, settings, locate = findProgram) {
  const p = plan(c);
  const { providerInstances: instances = {} } = settings ?? {};
  if (!settings || Array.isArray(settings) || typeof settings !== 'object' ||
      !instances || Array.isArray(instances) || typeof instances !== 'object') {
    throw new Error('Unexpected T3 settings format. Use Providers in T3.');
  }
  const existing = Object.values(instances);
  const drafts = {}, review = {};
  for (const { key, name, driver, cli, args, setup } of p.selected) {
    if (setup === 'discover') {
      review[key] = hasProviderCandidate(key, instances) ? 'verify-candidate' : 'discover-and-connect';
      continue;
    }
    const id = ids[key];
    const matches = existing.filter(x => matchesInstance(key, x));
    if (matches.length) {
      review[key] = matches.some(x => x.enabled === true) ? 'reuse-and-verify' : 'enable-existing-in-t3';
      continue;
    }
    if (!id) {
      review[key] = 'set-up-in-t3';
      continue;
    }
    // A familiar label with a different launcher needs review before adding a second entry.
    if (Object.hasOwn(instances, id) || hasProviderCandidate(key, instances) ||
        (key === 'grok_build' && existing.some(x => x?.driver === 'cursor' && x.enabled))) {
      review[key] = 'check-existing-driver-or-id';
      continue;
    }
    if (key === 'claude_code' && p.holdNewClaudeLogin) {
      review[key] = 'check-residential-setting';
      continue;
    }
    const binary = locate(cli);
    if (!binary && key !== 'antigravity') {
      review[key] = 'install-cli-first';
      continue;
    }
    const instance = { driver, enabled: true, displayName: name };
    if (key === 'codex') instance.config = { setupMode: 'existing' };
    if (driver === 'acpRegistry') {
      const launch = localAcpDraft(binary, args, locate);
      if (!launch) {
        review[key] = 'check-acp-launcher';
        continue;
      }
      Object.assign(instance, launch);
    }
    if (key === 'codex' || key === 'grok_build') {
      const env = { ...p.network.codexAndGrokEnvironment };
      if (key === 'grok_build') env.GROK_TELEMETRY_ENABLED = 'false';
      instance.environment = Object.entries(env).map(([name, value]) => ({ name, value, sensitive: false }));
    }
    drafts[id] = instance;
  }
  return { referenceVersion: '0.1.16', addUnderProviderInstances: drafts, review };
}

function t3Draft(c) {
  const base = process.env.T3CODE_HOME || path.join(os.homedir(), '.t3');
  const file = path.join(base, 'userdata', 'settings.json');
  let settings = {};
  try {
    settings = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return newInstances(c, settings);
}

module.exports = { newInstances, t3Draft };
