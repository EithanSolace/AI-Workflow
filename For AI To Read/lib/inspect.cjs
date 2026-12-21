'use strict';

// Read a few non-secret signals. Never stringify raw YAML, T3 settings or Tailscale output.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { agents, selectedAgents } = require('./config.cjs');
const { matchesLocalAcp } = require('./acp.cjs');
const home = os.homedir();
const win = process.platform === 'win32';

function readText(file) {
  try {
    const stat = fs.statSync(file);
    if (stat.isFile() && stat.size <= 32 * 1024 * 1024) {
      return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
    }
  } catch {}
  return null;
}
function json(s) { try { return JSON.parse(s); } catch { return null; } }
function asPort(x) {
  const n = Number(x);
  return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : null;
}
function bool(s) { return typeof s === 'boolean' ? s : null; }

function findProgram(name) {
  const extra = [path.join(home, '.local', 'bin'), path.join(home, '.gemini', 'bin'),
    path.join(home, '.grok', 'bin'), path.join(home, '.pi', 'agent', 'bin')];
  if (win) {
    extra.push(path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Tailscale'));
    if (process.env.LOCALAPPDATA) extra.push(path.join(process.env.LOCALAPPDATA, 'agy', 'bin'));
  } else extra.push('/usr/local/bin', '/opt/homebrew/bin', '/usr/bin');
  // Desktop bundles dsh even if the user hasn't registered it on PATH.
  if (name === 'dsh') {
    if (win) {
      const roots = [process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs'), process.env.ProgramFiles];
      for (const dir of roots.filter(Boolean)) {
        extra.push(path.join(dir, 'DeepSeek Harness', 'resources', 'runtime', 'cli', 'bin'));
      }
      if (process.env.APPDATA) extra.push(path.join(process.env.APPDATA, 'npm'));
    } else if (process.platform === 'darwin') {
      extra.push('/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin');
    }
  }
  const dirs = (process.env.PATH || '').split(path.delimiter).concat(extra);
  for (const dir of dirs) {
    if (!path.isAbsolute(dir)) continue;
    for (const ext of win ? ['.exe', '.cmd', '.ps1', '.bat'] : ['']) {
      const candidate = path.join(dir, name + ext);
      try {
        if (fs.statSync(candidate).isFile()) {
          fs.accessSync(candidate, fs.constants.X_OK);
          return candidate;
        }
      } catch {}
    }
  }
  return null;
}

function proxyPort(env) {
  const entry = Array.isArray(env) && env.find(e => e?.name === 'HTTPS_PROXY');
  return asPort(/^http:\/\/(?:127\.0\.0\.1|localhost):([0-9]+)\/?$/.exec(entry?.value || '')?.[1]);
}

function matchesInstance(key, p) {
  if (!Object.hasOwn(agents, key)) return false;
  const agent = agents[key];
  if (p?.driver !== agent.driver) return false;
  return agent.driver !== 'acpRegistry' || matchesLocalAcp(agent, p);
}

// A similar label is a lead for the setup agent, never proof of a working provider.
function hasProviderCandidate(key, instances) {
  const normalize = value => typeof value === 'string' && value.toLowerCase().replace(/[-_. ]/g, '');
  const target = normalize(key);
  return Object.entries(instances).some(([id, p]) =>
    [id, p?.displayName, p?.driver].some(label => normalize(label) === target));
}

function providers(c, settings) {
  const entries = settings?.providerInstances || {};
  const instances = Object.values(entries);
  const rows = {};
  for (const { key, cli, setup } of selectedAgents(c)) {
    if (setup === 'discover') {
      rows[key] = {
        cliFound: null, instance: hasProviderCandidate(key, entries) ? 'candidate' : 'unknown', localProxyPorts: [],
      };
      continue;
    }
    const matched = instances.filter(p => matchesInstance(key, p));
    const enabled = matched.filter(p => p.enabled === true);
    rows[key] = {
      cliFound: !!findProgram(cli),
      instance: !settings ? 'unknown' : enabled.length ? 'enabled' : matched.length ? 'disabled' : 'not-explicit',
      localProxyPorts: enabled.map(p => proxyPort(p.environment)).filter(Boolean),
    };
  }
  return rows;
}

function clash(c, customDir) {
  const id = 'io.github.clash-verge-rev.clash-verge-rev';
  const dirs = customDir ? [customDir] : [
    process.env.APPDATA && path.join(process.env.APPDATA, id),
    path.join(home, 'Library', 'Application Support', id),
    path.join(process.env.XDG_DATA_HOME || path.join(home, '.local', 'share'), id),
    path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), id),
  ].filter(Boolean);
  const dir = dirs.find(d => fs.existsSync(path.join(d, 'verge.yaml')));
  if (!dir) return { found: false };
  const verge = readText(path.join(dir, 'verge.yaml')) || '';
  const active = readText(path.join(dir, 'clash-verge.yaml')) || '';
  const flag = key => {
    const v = new RegExp('^' + key + ': *(true|false) *$', 'm').exec(verge)?.[1];
    return v === undefined ? null : v === 'true';
  };
  const target = c.use_us_static_residential_isp_proxy ? 'US-HOME' : '前置节点';
  const list = active.split('\n').map(l => l.trim().replace(/^- /, ''));
  return {
    found: true, generatedConfigFound: !!active, tunSwitch: flag('enable_tun_mode'),
    systemProxySwitch: flag('enable_system_proxy'), autoStart: flag('enable_auto_launch'),
    mixedPort: asPort(/^mixed-port: *(\d+)/m.exec(active)?.[1]),
    ruleMode: /^mode: *rule *$/m.test(active), residentialHopHint: list.includes('dialer-proxy: 前置节点'),
    dedicatedListenerHint: list.includes('name: agents-us-home') && list.includes('proxy: US-HOME'),
    expectedGeositeRules: ['openai', 'anthropic', 'xai', 'google-gemini']
      .filter(tag => list.includes('GEOSITE,' + tag + ',' + target)),
    tailnetHints: { ipv4: list.includes('100.64.0.0/10'), ipv6: list.includes('fd7a:115c:a1e0::/48'),
      directDNS: list.includes('+.ts.net: 100.100.100.100'), directDomain: list.includes('DOMAIN-SUFFIX,ts.net,DIRECT') },
  };
}

function tailnetSummary(status, serve, port) {
  if (!status) return { statusAvailable: false };
  const peers = Object.values(status.Peer || {});
  const self = (status.Self?.DNSName || '').replace(/\.$/, '').toLowerCase();
  // Foreground sessions have their own Serve and Funnel settings. Never
  // advertise a temporary or public endpoint as a persistent private route.
  const configs = [serve, ...Object.values(serve?.Foreground || {})];
  const publicHosts = new Set();
  for (const config of configs) {
    for (const [host, allowed] of Object.entries(config?.AllowFunnel || {})) {
      if (allowed) publicHosts.add(host.toLowerCase());
    }
  }
  const persistent = new Set(), temporary = new Set(), exposed = new Set();
  for (const config of configs) {
    for (const [host, web] of Object.entries(config?.Web || {})) {
      const target = web?.Handlers?.['/']?.Proxy;
      if (target !== 'http://127.0.0.1:' + port && target !== 'http://127.0.0.1:' + port + '/') continue;
      const p = asPort(host.split(':').at(-1));
      if (!p || host.toLowerCase() !== self + ':' + p || config.TCP?.[p]?.HTTPS !== true) continue;
      if (publicHosts.has(host.toLowerCase())) exposed.add(p);
      else if (config === serve) persistent.add(p);
      else temporary.add(p);
    }
  }
  return {
    statusAvailable: true, running: status.BackendState === 'Running',
    magicDNS: bool(status.CurrentTailnet?.MagicDNSEnabled),
    selfOnline: bool(status.Self?.Online), peers: peers.length, onlinePeers: peers.filter(p => p.Online).length,
    healthWarnings: Array.isArray(status.Health) ? status.Health.length : null,
    serveStatusAvailable: !!serve, httpsToT3: serve ? [...persistent] : null,
    foregroundHttpsToT3: serve ? [...temporary] : null, funnelToT3: serve ? [...exposed] : null,
    anyFunnel: serve ? publicHosts.size > 0 : null,
  };
}

function readTailnet(port) {
  // Only invoke a known system installation, never a command from the current project.
  const bins = win ? [path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Tailscale', 'tailscale.exe')]
    : ['/usr/bin/tailscale', '/usr/local/bin/tailscale', '/opt/homebrew/bin/tailscale',
      '/Applications/Tailscale.app/Contents/MacOS/Tailscale'];
  const bin = bins.find(f => fs.existsSync(f));
  if (!bin) return { statusAvailable: false };
  function run(args) {
    const r = spawnSync(bin, args, { windowsHide: true, encoding: 'utf8', timeout: 7000,
      maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
    return r.status === 0 ? json(r.stdout) : null;
  }
  return tailnetSummary(run(['status', '--json']), run(['serve', 'status', '--json']), port);
}

function inspect(c, customDir) {
  const base = process.env.T3CODE_HOME || path.join(home, '.t3');
  const settings = json(readText(path.join(base, 'userdata', 'settings.json')));
  const runtime = json(readText(path.join(base, 'userdata', 'server-runtime.json')));
  const env = readText(path.join(base, 'service.env')) || '';
  const runtimePort = asPort(runtime?.port);
  const savedPort = asPort(/^T3CODE_PORT=(\d+)$/m.exec(env)?.[1]);
  const lan = /^T3CODE_LAN=(true|false)$/m.exec(env)?.[1];
  return {
    os: process.platform, arch: process.arch, node: process.versions.node,
    evidence: 'Local hints only. Check effective settings, authorization and actual connectivity separately.',
    clash: clash(c, customDir),
    t3: {
      cliFound: !!findProgram('t3'), runtimePort, savedPort, serviceManaged: bool(runtime?.serviceManaged),
      lanFlag: lan === undefined ? null : lan === 'true', providers: providers(c, settings),
    },
    tailscale: c.multiple_devices ? readTailnet(runtimePort || savedPort || c.t3_port) : 'skipped',
  };
}

module.exports = { inspect, tailnetSummary, providers, clash, findProgram, matchesInstance, hasProviderCandidate };
