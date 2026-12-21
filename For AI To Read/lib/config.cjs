'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const configPath = path.join(root, 'configuration.json');
// These presets provide shortcuts. The configuration determines which agents to try.
const agents = {
  codex:            { name: 'Codex',            driver: 'codex',       cli: 'codex' },
  claude_code:      { name: 'Claude Code',      driver: 'claudeAgent', cli: 'claude' },
  antigravity:      { name: 'Antigravity',      driver: 'antigravity', cli: 'agy' },
  muse_code:        { name: 'Muse Code',        driver: 'muse',        cli: 'muse' },
  grok_build:       { name: 'Grok Build',       driver: 'acpRegistry', cli: 'grok', args: ['agent', 'stdio'] },
  opencode:         { name: 'OpenCode',         driver: 'opencode',    cli: 'opencode' },
  pi:               { name: 'Pi',               driver: 'pi',          cli: 'pi' },
  fx:               { name: 'fx',               driver: 'fx',          cli: 'fx' },
  kiro:             { name: 'Kiro',             driver: 'kiro',        cli: 'kiro-cli' },
  deepseek_harness: { name: 'DeepSeek Harness', driver: 'acpRegistry', cli: 'dsh', args: ['--profile', 'acp'] },
};
const defaults = Object.freeze({
  use_us_static_residential_isp_proxy: false,
  multiple_devices: false,
  link_agent_environments: false,
  use_peer_relay: false,
  t3_background_service: false,
  clash_mixed_port: 7897,
  clash_ai_port: 7898,
  t3_port: 7800,
  tailscale_https_port: 443,
  peer_relay_port: 40000,
});
const ignoredLines = Symbol('ignored configuration lines');

function isAgentKey(key) {
  return !Object.hasOwn(defaults, key) && !Object.hasOwn(Object.prototype, key) &&
    /^[\p{L}\p{N}][\p{L}\p{M}\p{N}_.-]*$/u.test(key);
}

function selectedAgents(c) {
  const selected = [];
  for (const [key, enabled] of Object.entries(c)) {
    if (enabled !== true || !isAgentKey(key)) continue;
    if (Object.hasOwn(agents, key)) {
      selected.push({ key, ...agents[key] });
    } else {
      // A search label only. Never derive an executable, package or driver from a key.
      const name = key.replace(/[_-]+/g, ' ').replace(/(^| )\p{L}/gu, s => s.toUpperCase());
      selected.push({ key, name, setup: 'discover' });
    }
  }
  return selected;
}

function parseConfig(text) {
  const json = text.replace(/^\uFEFF/, '');
  let data;
  try {
    data = JSON.parse(json);
  } catch (err) {
    // Some Node versions include a fragment of the input in SyntaxError.message.
    const location = /\(line \d+ column \d+\)$/.exec(err.message);
    throw new Error('Invalid JSON in configuration' + (location ? ' ' + location[0] : ''));
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Configuration must be a JSON object');
  }

  const cfg = Object.assign(Object.create(null), defaults);
  const seen = new Set();
  const errors = [];
  const ignored = [];
  // JSON.parse keeps the last occurrence. Count only top-level keys, including
  // escaped equivalents, even when an unrelated extension contains nested data.
  let depth = 0;
  for (const token of json.matchAll(/[{}]|("(?:[^"\\]|\\.)*")(\s*:)?/g)) {
    if (token[0] === '{') { depth++; continue; }
    if (token[0] === '}') { depth--; continue; }
    if (depth !== 1 || !token[2]) continue;
    const key = JSON.parse(token[1]);
    const line = () => json.slice(0, token.index).split(/\r\n?|\n/).length;
    const known = Object.hasOwn(defaults, key) || Object.hasOwn(agents, key);
    if (seen.has(key)) {
      errors.push('Line ' + line() + ' duplicate ' + (known ? key : 'configuration key'));
      continue;
    }
    seen.add(key);
    const value = data[key];
    if (!known && (!isAgentKey(key) || typeof value !== 'boolean')) {
      ignored.push(line());
      continue;
    }
    if (typeof defaults[key] === 'number') {
      if (!Number.isInteger(value) || value < 1 || value > 65535) {
        errors.push('Line ' + line() + ' ' + key + ' must be an integer from 1 to 65535');
      }
    } else if (typeof value !== 'boolean') {
      errors.push('Line ' + line() + ' ' + key + ' must be true or false');
    }
    cfg[key] = value;
  }
  if (errors.length) throw new Error(errors.join('\n'));
  if (ignored.length) Object.defineProperty(cfg, ignoredLines, { value: Object.freeze(ignored) });
  const local = ['clash_mixed_port', 't3_port'];
  if (cfg.use_us_static_residential_isp_proxy) local.push('clash_ai_port');
  if (new Set(local.map(k => cfg[k])).size !== local.length) {
    throw new Error('Local TCP ports must be distinct (' + local.join(', ') + ')');
  }
  return Object.freeze(cfg);
}

function readConfig(file = configPath) {
  return parseConfig(fs.readFileSync(file, 'utf8'));
}

function plan(input) {
  const c = { ...defaults, ...input };
  const residential = c.use_us_static_residential_isp_proxy;
  const selected = selectedAgents(c);
  const remote = c.multiple_devices;
  const relay = remote && c.use_peer_relay;
  const notes = (input[ignoredLines] || []).map(line =>
    'Line ' + line + ' skipped. Use an agent identifier and a boolean switch to request setup.');
  if (!remote && (c.use_peer_relay || c.link_agent_environments)) {
    notes.push('Local only. The link and relay switches are inactive.');
  }
  if (!selected.length) notes.push('No new agents requested. Keep T3 Code and report existing availability separately.');
  if (c.claude_code && !residential) {
    notes.push('Claude selected without the residential route required by this workflow. Hold new Claude sign-in. Continue independent items.');
  }
  const proxy = 'http://127.0.0.1:' + c.clash_mixed_port;
  return {
    stages: [1, 2, ...(remote ? [3] : []), ...(relay ? [4] : [])],
    selected,
    holdNewClaudeLogin: c.claude_code === true && !residential,
    network: {
      aiRoute: residential ? ['subscription', 'US-HOME'] : ['subscription'],
      mixedPort: c.clash_mixed_port, dedicatedPort: residential ? c.clash_ai_port : null,
      codexAndGrokEnvironment: {
        HTTP_PROXY: proxy, HTTPS_PROXY: proxy,
        NO_PROXY: 'localhost,127.0.0.1,::1,.ts.net,.local,100.64.0.0/10,192.168.0.0/16,10.0.0.0/8,172.16.0.0/12',
      },
    },
    t3: { preferredPort: c.t3_port, background: c.t3_background_service },
    remote: remote ? { httpsPort: c.tailscale_https_port, linkAgents: c.link_agent_environments } : null,
    relay: relay ? { udpPort: c.peer_relay_port, requiresCompletedStage: 3 } : null,
    notes,
  };
}

module.exports = { root, configPath, agents, defaults, selectedAgents, parseConfig, readConfig, plan };
