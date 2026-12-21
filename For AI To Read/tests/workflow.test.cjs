'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { agents, defaults, root, configPath, readConfig, parseConfig, plan } = require('../lib/config.cjs');
const { parseNode, render } = require('../lib/clash.cjs');
const { tailnetSummary, providers, clash, matchesInstance } = require('../lib/inspect.cjs');
const { newInstances } = require('../lib/t3.cjs');

const cli = path.join(__dirname, '..', 'workflow.cjs');
// Keep the switch matrix and documentation checks independent of users' local edits.
const cfg = { ...Object.fromEntries(Object.keys(agents).map(key => [key, false])), ...defaults,
  multiple_devices: true, link_agent_environments: true, use_peer_relay: true, use_us_static_residential_isp_proxy: true };
const demo = { secret: 'socks5://192.0.2.31:1080' };
const inline = [
  { name: '剩余流量', type: 'socks5' }, { name: 'JP 01', type: 'socks5' },
  { name: '美国 01', type: 'socks5' }, { name: 'Bypass', type: 'direct' },
];
const apply = (c = cfg, network = { proxies: inline }, input = demo) => {
  const script = render(c, input);
  const output = vm.runInNewContext(script + '\nmain(profile,"fixture");',
    { profile: structuredClone(network) }, { timeout: 1000 });
  return JSON.parse(JSON.stringify(output));
};
const encode = JSON.stringify;

function fixture(t, env = {}) {
  const tmp = fs.realpathSync.native(os.tmpdir());
  const tmpRoot = fs.mkdtempSync(path.join(tmp, 'ai-workflow-test-'));
  const base = fs.realpathSync.native(tmpRoot);
  t.after(() => {
    const actual = fs.realpathSync.native(tmpRoot);
    if (actual !== base || path.dirname(actual) !== tmp || !/^ai-workflow-test-\w{6}$/.test(path.basename(actual))) {
      throw new Error('Unexpected test cleanup path');
    }
    fs.rmSync(actual, { recursive: true });
  });
  const dir = path.join(base, '本机 data');
  fs.mkdirSync(dir);
  const config = path.join(dir, 'configuration.json');
  fs.writeFileSync(config, encode(cfg));
  const run = (args, input) => spawnSync(process.execPath, [cli, ...args], {
    cwd: dir, input, encoding: 'utf8', timeout: 15000, windowsHide: true,
    env: { ...process.env, HOME: dir, USERPROFILE: dir, LOCALAPPDATA: dir, APPDATA: dir, T3CODE_HOME: path.join(dir, 't3'), ...env },
  });
  const ok = (...args) => {
    const r = run(args);
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  return { dir, run, ok, config };
}

test('configuration accepts optional BOM and CRLF and preserves explicit switches and ports', () => {
  assert.equal(configPath, path.join(root, 'configuration.json'));
  const custom = { ...cfg, t3_port: 8123, kimi_code: true, other_cli: false };
  const pretty = encode(custom, null, 2).replace(/\n/g, '\r\n');
  assert.deepEqual({ ...parseConfig('\uFEFF\r\n' + pretty + '\r\n') }, custom);
});

test('omitted switches stay off and omitted ports have usable defaults throughout the workflow', () => {
  const empty = parseConfig('{}');
  const p = plan(empty);
  assert.deepEqual(p.stages, [1, 2]);
  assert.deepEqual(p.selected, []);
  assert.equal(p.holdNewClaudeLogin, false);
  assert.deepEqual(p.t3, { preferredPort: 7800, background: false });
  assert.equal(p.network.mixedPort, 7897);
  assert.equal(p.network.dedicatedPort, null);
  assert.equal(p.remote, null);
  assert.equal(p.relay, null);
  assert.deepEqual(providers(empty, {}), {});
  assert.deepEqual(newInstances(empty, {}).review, {});
  assert.ok(!apply(empty, { proxies: [inline[1]] }, {}).listeners);
  const remote = plan(parseConfig('{"multiple_devices":true,"use_peer_relay":true,"use_us_static_residential_isp_proxy":true}'));
  assert.deepEqual(remote.stages, [1, 2, 3, 4]);
  assert.deepEqual(remote.selected, []);
  assert.equal(remote.network.dedicatedPort, 7898);
  assert.deepEqual(remote.remote, { httpsPort: 443, linkAgents: false });
  assert.equal(remote.relay.udpPort, 40000);
  assert.throws(() => parseConfig('{"t3_port":7897}'), /distinct/);
});

test('DeepSeek Harness is an optional independent switch with a local ACP launch plan', () => {
  const off = cfg;
  const on = { ...off, deepseek_harness: true };
  assert.deepEqual(plan(parseConfig(encode(on))).selected, [
    { key: 'deepseek_harness', name: 'DeepSeek Harness', driver: 'acpRegistry', cli: 'dsh', args: ['--profile', 'acp'] },
  ]);
  assert.deepEqual(plan(off).selected, []);
  assert.deepEqual(plan(on).network, plan(off).network);
  assert.deepEqual(plan(parseConfig(encode({ ...off, deepseek_harness: undefined }))).selected, []);
  assert.throws(() => parseConfig(encode({ ...off, deepseek_harness: 'true' })), /deepseek_harness must be true or false/);
  assert.throws(() => parseConfig(encode(on).slice(0, -1) + ', "deepseek_harness":false}'), /duplicate deepseek_harness/);
});

test('custom agents follow the same selection order and never supply executable or provider settings', () => {
  const c = parseConfig('{"kimi_code":true,"pi":true,"qwen_code":false,"future_agent":true,"新助手":true,"codex":true}');
  const p = plan(c);
  assert.deepEqual(p.selected.map(x => x.key), ['kimi_code', 'pi', 'future_agent', '新助手', 'codex']);
  assert.deepEqual(p.selected[0], { key: 'kimi_code', name: 'Kimi Code', setup: 'discover' });
  assert.deepEqual(p.selected[2], { key: 'future_agent', name: 'Future Agent', setup: 'discover' });
  assert.deepEqual(p.network, plan(parseConfig('{}')).network);
  const draft = newInstances(c, {}, name => {
    assert.equal(name, 'codex');
    return '/path/to/codex';
  });
  assert.deepEqual(Object.keys(draft.addUnderProviderInstances), ['codex']);
  assert.deepEqual(draft.review, { kimi_code: 'discover-and-connect', pi: 'set-up-in-t3',
    future_agent: 'discover-and-connect', 新助手: 'discover-and-connect' });
  assert.deepEqual(plan(parseConfig('{"kimi_code":false}')).selected, []);
});

test('every preset and feature switch combination follows the four stage gates', () => {
  const keys = Object.keys(cfg).filter(k => typeof cfg[k] === 'boolean');
  for (let mask = 0; mask < 2 ** keys.length; mask++) {
    const c = { ...cfg };
    keys.forEach((k, i) => { c[k] = Boolean(mask & (1 << i)); });
    const p = plan(parseConfig(encode(c)));
    assert.deepEqual(p.stages, !c.multiple_devices ? [1, 2] : c.use_peer_relay ? [1, 2, 3, 4] : [1, 2, 3]);
    assert.deepEqual(p.selected.map(x => x.key), Object.keys(agents).filter(k => c[k]));
    assert.equal(p.remote?.linkAgents, c.multiple_devices ? c.link_agent_environments : undefined);
    assert.equal(p.relay?.udpPort, c.multiple_devices && c.use_peer_relay ? c.peer_relay_port : undefined);
    assert.equal(p.holdNewClaudeLogin, c.claude_code && !c.use_us_static_residential_isp_proxy);
    assert.equal(p.t3.background, c.t3_background_service);
    assert.equal(p.network.dedicatedPort, c.use_us_static_residential_isp_proxy ? c.clash_ai_port : null);
  }
});

test('malformed JSON, non-objects and mistyped preset values are rejected without echoing private input', () => {
  const valid = encode(cfg);
  const hidden = 'never-echo-input';
  for (const raw of [
    '', 'null', 'true', '[' + valid + ']', 'codex=true', valid.slice(0, -1) + ',}',
    '//' + hidden + '\n' + valid, valid + ' ' + hidden, '{"codex":' + hidden + '}',
    encode({ ...cfg, codex: hidden }), encode({ ...cfg, t3_port: hidden }),
    encode({ ...cfg, codex: [] }), encode({ ...cfg, codex: { value: true } }),
  ]) {
    assert.throws(() => parseConfig(raw), e => !e.message.includes(hidden));
  }
});

test('extra fields are non-blocking and nested, unsafe or non-boolean inputs cannot request setup', () => {
  const raw = [
    '{', '"kimi_code": true,', '"other_agent": "true",',
    '"never-echo-input": [{"codex":true,"multiple_devices":true,"t3_port":0,"text":"}"}],',
    '"__proto__": true,', '"constructor": true,', '"../private":true,', '"bad;run":true', '}',
  ].join('\n');
  const c = parseConfig(raw);
  const p = plan(c);
  assert.deepEqual(p.selected.map(x => x.key), ['kimi_code']);
  assert.deepEqual(p.stages, [1, 2]);
  assert.deepEqual(p.notes.map(note => note.split(' ')[1]), ['3', '4', '5', '6', '7', '8']);
  assert.doesNotMatch(encode([c, p, providers(c, {}), newInstances(c, {})]), /never-echo|__proto__|constructor|private|bad;run/);
  assert.equal(Object.getPrototypeOf(c), null);
});

test('duplicate keys including escaped equivalents, wrong types and port conflicts stop safely', () => {
  const valid = encode(cfg);
  for (const key of ['pi', 'p\\u0069']) {
    assert.throws(() => parseConfig(valid.slice(0, -1) + ', "' + key + '":true}'), /duplicate pi/);
  }
  assert.throws(() => parseConfig('{"kimi_code":true,"k\\u0069mi_code":false}'),
    e => /duplicate/.test(e.message) && !e.message.includes('kimi_code'));
  for (const v of [1, 'true', 'false', null]) {
    assert.throws(() => parseConfig(encode({ ...cfg, multiple_devices: v })), /true or false/);
  }
  for (const p of [65536, 0, -1, 80.5, '80', '0x50', '080', true, null]) {
    assert.throws(() => parseConfig(encode({ ...cfg, peer_relay_port: p })), /65535/);
  }
  assert.throws(() => parseConfig(encode({ ...cfg, t3_port: cfg.clash_mixed_port })), /distinct/);
  assert.doesNotThrow(() => parseConfig(encode({ ...cfg, use_us_static_residential_isp_proxy: false, t3_port: cfg.clash_ai_port })));
});

test('residential path is chained only through valid first-hop nodes', () => {
  const out = apply();
  const [first, other] = out['proxy-groups'];
  assert.equal(first.type, 'fallback');
  assert.equal(first['empty-fallback'], 'REJECT');
  assert.equal(other['empty-fallback'], 'REJECT');
  assert.equal(out['geo-update-interval'], 24);
  assert.deepEqual(first.proxies, ['美国 01']);
  assert.deepEqual(other.proxies, [first.name, 'JP 01', '美国 01']);
  const hop = out.proxies.find(p => p.name === 'US-HOME');
  assert.equal(hop['dialer-proxy'], first.name);
  assert.equal(hop.udp, false);
  assert.equal(out.listeners[0].listen, '127.0.0.1');
  assert.equal(out.listeners[0].port, 7898);
  assert.equal(out.listeners[0].proxy, hop.name);
  for (const tag of ['openai', 'anthropic', 'xai', 'google-gemini']) {
    assert.ok(out.rules.includes('GEOSITE,' + tag + ',US-HOME'));
  }
  for (const p of ['claude', 'codex.exe', 'grok-native', 'agy.exe']) {
    assert.ok(out.rules.includes('PROCESS-NAME,' + p + ',US-HOME'));
  }
  assert.ok(!out.rules.some(s => s.startsWith('PROCESS-NAME,node,')));
  assert.equal(out.rules.at(-1), 'MATCH,' + other.name);
  assert.ok(out.rules.indexOf('GEOSITE,openai,US-HOME') < out.rules.indexOf('GEOSITE,cn,DIRECT'));
  assert.ok(out.rules.indexOf('DOMAIN-SUFFIX,ts.net,DIRECT') < out.rules.findIndex(r => r.includes('NETWORK,UDP')));
});

test('proxy providers, existing LAN, DNS, listener and TUN exceptions survive', () => {
  const out = apply(cfg, {
    'proxy-providers': { subscription: { type: 'file' } },
    dns: { 'fake-ip-filter': ['*.internal'], 'nameserver-policy': { '+.internal': 'system' } },
    tun: { 'route-exclude-address': ['198.51.100.1/32'] },
    listeners: [{ name: 'old', port: 9191 }], 'proxy-groups': [{ name: 'custom' }],
  });
  assert.deepEqual(out['proxy-groups'][0].use, ['subscription']);
  assert.deepEqual(out['proxy-groups'][1].use, ['subscription']);
  assert.equal(out['proxy-groups'][2].name, 'custom');
  assert.equal(out.listeners[0].name, 'old');
  assert.equal(out.dns['nameserver-policy']['+.ts.net'], '100.100.100.100');
  assert.equal(out.dns['nameserver-policy']['+.internal'], 'system');
  for (const entry of ['*.internal', '+.ts.net']) assert.ok(out.dns['fake-ip-filter'].includes(entry));
  for (const entry of ['100.64.0.0/10', 'fd7a:115c:a1e0::/48', '198.51.100.1/32']) {
    assert.ok(out.tun['route-exclude-address'].includes(entry));
  }
});

test('a separate guest fake-IP pool and its TUN route survive subscription refresh', () => {
  for (const residential of [false, true]) {
    const c = { ...cfg, use_us_static_residential_isp_proxy: residential };
    const input = residential ? demo : {};
    assert.equal(apply(c, { proxies: inline }, input).dns['fake-ip-range'], '198.18.0.1/16');
    const profile = {
      proxies: inline, dns: { 'fake-ip-range': '198.19.0.1/16' },
      tun: { 'route-address': ['198.19.0.0/16'] },
    };
    const out = apply(c, profile, input);
    assert.equal(out.dns['fake-ip-range'], profile.dns['fake-ip-range']);
    assert.deepEqual(out.tun['route-address'], profile.tun['route-address']);
  }
});

test('a remote fake-IP pool cannot claim Tailnet, LAN or public addresses', () => {
  for (const pool of ['100.64.0.1/10', '10.0.0.1/8', '8.8.8.8/16', '198.18.0.1/14',
    '198.19.256.1/16', '198.19.0.01/16', '198.19.0.1/32', true, '']) {
    assert.throws(() => apply(cfg, { proxies: inline, dns: { 'fake-ip-range': pool } }), /fake-IP pool/);
  }
  const dns = { 'fake-ip-range': '198.19.128.1/17' };
  assert.equal(apply(cfg, { proxies: inline, dns }).dns['fake-ip-range'], dns['fake-ip-range']);
});

test('off never reads a node and routes AI traffic through the subscription', () => {
  const off = { ...cfg, use_us_static_residential_isp_proxy: false, multiple_devices: false };
  const out = apply(off, { proxies: [inline[1]] }, {});
  assert.equal(out.listeners, undefined);
  assert.equal(out.proxies.length, 1);
  assert.deepEqual(out['proxy-groups'][0].proxies, ['JP 01']);
  assert.ok(out.rules.includes('GEOSITE,anthropic,前置节点'));
  assert.ok(!out.rules.some(r => r.includes('US-HOME')));
  assert.equal(out.dns['nameserver-policy']['+.ts.net'], undefined);
  assert.throws(() => render(off, demo));
  const stale = { name: 'agents-us-home', port: 7898, proxy: 'US-HOME' };
  assert.throws(() => apply(off, { proxies: inline, listeners: [stale] }, {}), /listener still targets/);
  const unrelated = { name: 'other', port: 7898, proxy: 'JP 01' };
  assert.deepEqual(apply(off, { proxies: inline, listeners: [unrelated] }, {}).listeners, [unrelated]);
});

test('domestic destinations take priority over agent process fallback and unrelated QUIC stays routable', () => {
  for (const residential of [false, true]) {
    const c = { ...cfg, use_us_static_residential_isp_proxy: residential };
    const out = apply(c, { proxies: inline }, residential ? demo : {});
    const target = residential ? 'US-HOME' : '前置节点';
    const cn = out.rules.indexOf('GEOSITE,cn,DIRECT');
    const fallback = out.rules.indexOf('PROCESS-NAME,codex.exe,' + target);
    assert.ok(cn >= 0 && cn < fallback);
    assert.ok(out.rules.some((r, i) => i < fallback && r.startsWith('GEOIP,CN,DIRECT')));
    assert.ok(!out.rules.includes('AND,((NETWORK,UDP),(DST-PORT,443)),REJECT'));
    if (residential) {
      assert.ok(out.sniffer.sniff.QUIC.ports.includes(443));
      const blocked = part => out.rules.findIndex(r => r.includes('NETWORK,UDP') && r.includes(part) && r.endsWith(',REJECT'));
      assert.ok(blocked('GEOSITE,openai') >= 0 && blocked('GEOSITE,openai') < out.rules.indexOf('GEOSITE,openai,US-HOME'));
      assert.ok(blocked('PROCESS-NAME,codex.exe') > cn && blocked('PROCESS-NAME,codex.exe') < fallback);
    }
  }
});

test('trusted node mode requires exactly one local node, never silently degrades', () => {
  const node = { name: 'US-HOME', type: 'socks5', server: '192.0.2.30', port: 3128 };
  const fromProfile = { fromProfile: true };
  const out = apply(cfg, { proxies: inline.concat(node) }, fromProfile);
  assert.equal(out.proxies.filter(p => p.name === 'US-HOME').length, 1);
  const insecure = { ...node, tls: true, 'skip-cert-verify': true, password: 'never-echo' };
  assert.throws(() => apply(cfg, { proxies: inline.concat(insecure) }, fromProfile),
    e => /certificate verification/.test(e.message) && !e.message.includes(insecure.password));
  assert.throws(() => apply(cfg, { proxies: inline }, fromProfile), /trusted/);
  assert.throws(() => apply(cfg, { proxies: inline.concat(node, node) }, fromProfile), /trusted/);
  assert.throws(() => apply(cfg, { proxies: inline.concat(node) }), /trusted/);
  assert.throws(() => render(cfg), /one private/);
  assert.throws(() => apply(cfg, { proxies: [node, inline[0], inline[3]] }, fromProfile), /No usable/);
  assert.throws(() => apply(cfg, { proxies: inline, listeners: [{ port: cfg.clash_ai_port }] }), /in use/);
  assert.throws(() => apply(cfg, { proxies: inline, 'proxy-groups': [{ name: '前置节点' }] }), /reserved/);
  assert.throws(() => apply(cfg, { proxies: inline, dns: { 'fake-ip-filter-mode': 'whitelist' } }), /whitelist/);
});

test('private URI and JSON parsing preserves encoded data and rejects unsafe options', () => {
  const sensitive = 'socks5://test%40tag:p%3Aa%40%24%26%22%5C@192.0.2.31:1080#local';
  const out = apply(cfg, { proxies: inline }, { secret: sensitive });
  assert.equal(out.proxies.at(-1).username, 'test@tag');
  assert.equal(out.proxies.at(-1).password, 'p:a@$&"\\');
  assert.equal(parseNode('https://proxy.example').tls, true);
  assert.equal(parseNode('http://proxy.example').port, 80);
  assert.equal(parseNode('socks5://[2001:db8::1]:1080').server, '2001:db8::1');
  assert.equal(parseNode('{"type":"socks5","server":"proxy.example","port":9000}').port, 9000);
  for (const raw of ['malformed', 'https://proxy.example/api?key=invalid', 'ftp://a.invalid:1',
    'socks5://proxy.example', 'socks5://user:pass%0A@proxy.example:200', '{"type":"http","server":"x","port":1,"skip-cert-verify":true}']) {
    assert.throws(() => parseNode(raw), e => !e.message.includes(raw));
  }
});

test('SOCKS share links accept one encoded endpoint without exposing the payload', () => {
  const share = (value, format = 'base64') => 'socks://' + Buffer.from(value).toString(format);
  const auth = 'lab:p%23#?:你好';
  const input = share(auth + '@192.0.2.22:1080');
  const expected = { type: 'socks5', username: 'lab', password: 'p%23#?:你好', server: '192.0.2.22', port: 1080 };
  assert.deepEqual(parseNode(input + '#local'), expected);
  assert.deepEqual(parseNode(share(auth + '@192.0.2.22:1080', 'base64url')), expected);
  assert.equal(parseNode(share(auth + '@[2001:db8::1]:1080')).server, '2001:db8::1');
  assert.equal(apply(cfg, { proxies: inline }, { secret: input }).proxies.at(-1).password, expected.password);
  for (const raw of [input + '=', input + '?unsafe=1', share('user:secret@proxy.test:0'),
    share('user:secret@proxy.test:65536'), share('user:secret@bad@proxy.test:1080'),
    share('user:secret\n@proxy.test:1080'), share('user:secret@proxy.test:1080/extra'),
    share('user:secret@[proxy.test]:1080'), share('user:secret@bad host:1080'),
    share('user:secret@proxy.test/path:1080'), share('missing-endpoint')]) {
    assert.throws(() => parseNode(raw), e => /Invalid residential node/.test(e.message) &&
      !e.message.includes(raw.slice(8)) && !e.message.includes('secret'));
  }
});

test('configuration inspection distinguishes the local ACP driver and redacts names and addresses', () => {
  const sample = { providerInstances: { wrong: { enabled: true, driver: 'cursor', displayName: 'Grok Build' } } };
  assert.equal(providers({ grok_build: true }, sample).grok_build.instance, 'not-explicit');
  sample.providerInstances.acp = { driver: 'acpRegistry', enabled: true, config: { commandPath: '/private/bin/grok',
    commandArgs: ['agent', 'stdio'], source: 'local' }, environment: [{ name: 'HTTPS_PROXY', value: 'http://127.0.0.1:1234' }] };
  const rows = providers({ grok_build: true }, sample);
  assert.equal(rows.grok_build.instance, 'enabled');
  assert.deepEqual(rows.grok_build.localProxyPorts, [1234]);
  assert.ok(!JSON.stringify(rows).includes('private'));
  const status = { Self: { DNSName: 'host.private.ts.net.', Online: true }, CurrentTailnet: { MagicDNSEnabled: true },
    Peer: { device: { HostName: 'private', Online: true } }, BackendState: 'Running' };
  const serve = { Web: { 'host.private.ts.net:8443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:7800' } } } },
    TCP: { 8443: { HTTPS: true } } };
  const summary = tailnetSummary(status, serve, 7800);
  assert.deepEqual(summary.httpsToT3, [8443]);
  assert.deepEqual(tailnetSummary(status, serve, 7801).httpsToT3, []);
  assert.equal(summary.onlinePeers, 1);
  assert.ok(!JSON.stringify(summary).includes('private'));
  assert.equal(tailnetSummary(null, null, 7800).statusAvailable, false);
});

test('Serve inspection separates persistent, temporary and public T3 routes without exposing host or session names', () => {
  const self = 'host.private.ts.net';
  const status = { Self: { DNSName: self + '.' } };
  const route = port => ({
    Web: { [self + ':' + port]: { Handlers: { '/': { Proxy: 'http://127.0.0.1:7800/' } } } },
    TCP: { [port]: { HTTPS: true } },
  });
  const serve = { ...route(443), Foreground: {
    'session-one': route(9443),
    'session-two': { ...route(8443), AllowFunnel: { [self + ':8443']: true } },
  } };
  const report = tailnetSummary(status, serve, 7800);
  assert.equal(report.anyFunnel, true);
  assert.deepEqual(report.httpsToT3, [443]);
  assert.deepEqual(report.foregroundHttpsToT3, [9443]);
  assert.deepEqual(report.funnelToT3, [8443]);
  assert.doesNotMatch(encode(report), /private|session-/);
  const exposed = tailnetSummary(status, { ...route(443), AllowFunnel: { [self + ':443']: true } }, 7800);
  assert.deepEqual(exposed.httpsToT3, []);
  assert.deepEqual(exposed.funnelToT3, [443]);
  assert.equal(tailnetSummary(status, null, 7800).anyFunnel, null);
});

test('local ACP matches the executable and arguments, independently of display name and instance ID', () => {
  const acp = (commandPath, commandArgs, source = 'local') => ({
    driver: 'acpRegistry', enabled: true, displayName: 'DeepSeek Harness', config: { source, commandPath, commandArgs },
  });
  const grok = acp('C:\\tools\\grok.exe', ['agent', 'stdio']);
  const selected = { deepseek_harness: true, grok_build: true };
  const settings = { providerInstances: { other: grok } };
  assert.equal(providers(selected, settings).deepseek_harness.instance, 'not-explicit');
  const mislabeled = newInstances(selected, settings, cli => '/bin/' + cli);
  assert.equal(mislabeled.review.grok_build, 'reuse-and-verify');
  assert.equal(mislabeled.review.deepseek_harness, 'check-existing-driver-or-id');
  assert.deepEqual(mislabeled.addUnderProviderInstances, {});
  grok.displayName = 'Grok Build';
  const draft = newInstances(selected, settings, cli => '/bin/' + cli);
  assert.equal(draft.review.grok_build, 'reuse-and-verify');
  assert.deepEqual(Object.keys(draft.addUnderProviderInstances), ['deepseek-harness']);

  const dsh = acp('C:\\Program Files\\Harness\\DSH.CMD', ['--profile', 'acp']);
  dsh.displayName = 'Personal';
  dsh.enabled = false;
  settings.providerInstances.custom = dsh;
  const rows = providers(selected, settings);
  assert.equal(rows.grok_build.instance, 'enabled');
  assert.equal(rows.deepseek_harness.instance, 'disabled');
  assert.equal(newInstances(selected, settings).review.deepseek_harness, 'enable-existing-in-t3');
  assert.deepEqual(newInstances({ deepseek_harness: false }, settings).review, {});
  const conflict = newInstances(selected, { providerInstances: { 'deepseek-harness': grok } });
  assert.equal(conflict.review.deepseek_harness, 'check-existing-driver-or-id');
  assert.deepEqual(conflict.addUnderProviderInstances, {});

  assert.ok(matchesInstance('deepseek_harness', acp('/bin/dsh', ['acp'])));
  assert.ok(!matchesInstance('grok_build', dsh));
  for (const other of [
    grok, acp('kimi', ['acp']), acp('not-dsh.exe', ['--profile', 'acp']), acp('dsh', ['acp'], 'registry'),
    acp('dsh', ['--profile', 'web']), acp('dsh', ['--profile', 'acp', '--help']), acp('dsh', ['acp', '--patch']),
    acp('dsh', '--profile acp'), acp(null, ['acp']), acp('dsh', ['acp', '--patch', 1]),
  ]) assert.equal(matchesInstance('deepseek_harness', other), false);
});

test('T3 drafts flag unrecognized same-name launchers and reject malformed instance maps', () => {
  const c = { deepseek_harness: true, grok_build: true };
  const settings = { providerInstances: {
    work: { driver: 'acpRegistry', displayName: 'DeepSeek Harness', enabled: true,
      config: { source: 'local', commandPath: '/private/run-dsh', commandArgs: ['acp'] } },
    old: { driver: 'cursor', displayName: 'Grok Build', enabled: false },
  } };
  const draft = newInstances(c, settings, cli => '/bin/' + cli);
  assert.deepEqual(draft.review, {
    deepseek_harness: 'check-existing-driver-or-id', grok_build: 'check-existing-driver-or-id',
  });
  assert.deepEqual(draft.addUnderProviderInstances, {});
  assert.ok(!encode(draft).includes('private'));
  for (const providerInstances of [null, [], false, 'unexpected']) {
    assert.throws(() => newInstances(c, { providerInstances }), /Unexpected T3 settings format/);
  }
});

test('Windows desktop Harness reuses the configured ACP launcher and keeps patch paths private', () => {
  const desktop = {
    driver: 'acpRegistry', enabled: true, environment: [{ name: 'ELECTRON_RUN_AS_NODE', value: '1' }],
    config: {
      source: 'local', commandPath: 'C:\\private\\DeepSeek Harness.exe',
      commandArgs: ['--expose-internals', 'C:\\private\\app.asar\\dsh\\node_modules\\@deepseek-ai\\dsh-desktop-host\\lib\\cli.js',
        '--profile', 'acp', '--patch', 'C:\\private\\account.yml'],
    },
  };
  const selected = { deepseek_harness: true, grok_build: true };
  const settings = { providerInstances: { personal: desktop } };
  const rows = providers(selected, settings);
  const draft = newInstances(selected, settings, () => null);
  assert.equal(rows.deepseek_harness.instance, 'enabled');
  assert.equal(rows.grok_build.instance, 'not-explicit');
  assert.equal(draft.review.deepseek_harness, 'reuse-and-verify');
  assert.equal(draft.review.grok_build, 'install-cli-first');
  assert.deepEqual(draft.addUnderProviderInstances, {});
  assert.ok(!encode({ rows, draft }).includes('private'));
  assert.equal(matchesInstance('deepseek_harness', { ...desktop, environment: [] }), false);
  desktop.config.commandArgs[1] = 'C:\\private\\another\\cli.js';
  assert.equal(matchesInstance('deepseek_harness', desktop), false);
});

test('T3 resolves the desktop and npm dsh.cmd layouts without running scripts or opening a shell', t => {
  const { dir } = fixture(t);
  function file(...parts) {
    const name = path.join(dir, ...parts);
    fs.mkdirSync(path.dirname(name), { recursive: true });
    fs.writeFileSync(name, 'fixture only');
    return name;
  }
  const draft = (wrapper, node) => newInstances({ deepseek_harness: true }, {}, cli => cli === 'dsh' ? wrapper : node);
  const desktop = file('DeepSeek Harness', 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd');
  assert.deepEqual(draft(desktop).addUnderProviderInstances, {});
  const binary = file('DeepSeek Harness', 'DeepSeek Harness.exe');
  const archive = file('DeepSeek Harness', 'resources', 'app.asar');
  const packaged = draft(desktop).addUnderProviderInstances['deepseek-harness'];
  assert.equal(packaged.config.commandPath, binary);
  assert.deepEqual(packaged.config.commandArgs, [
    '--expose-internals', path.join(archive, 'dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js'), '--profile', 'acp',
  ]);
  assert.deepEqual(packaged.environment, [{ name: 'ELECTRON_RUN_AS_NODE', value: '1', sensitive: false }]);
  assert.ok(matchesInstance('deepseek_harness', packaged));

  const npm = file('npm', 'dsh.cmd');
  const node = file('node', 'node.exe');
  assert.equal(draft(npm, node).review.deepseek_harness, 'check-acp-launcher');
  const entry = file('npm', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');
  assert.equal(draft(npm).review.deepseek_harness, 'check-acp-launcher');
  const global = draft(npm, node).addUnderProviderInstances['deepseek-harness'];
  assert.deepEqual(global.config, { source: 'local', commandPath: node, commandArgs: [entry, '--profile', 'acp'] });
  assert.equal(global.environment, undefined);
  assert.ok(matchesInstance('deepseek_harness', global));
  global.config.commandArgs[0] = path.join(dir, 'other', 'lib', 'bin.js');
  assert.equal(matchesInstance('deepseek_harness', global), false);
});

test('T3 draft is incremental and limits proxy settings to Codex and Grok', () => {
  const selected = { ...cfg, codex: true, claude_code: true, grok_build: true, antigravity: true,
    opencode: true, pi: true, kiro: false, muse_code: false, fx: false, deepseek_harness: true, clash_mixed_port: 9812 };
  const locate = name => '/fixture/bin/' + name;
  const { addUnderProviderInstances: fresh, review } = newInstances(selected, {}, locate);
  assert.deepEqual(Object.keys(fresh).sort(), ['antigravity', 'claudeAgent', 'codex', 'deepseek-harness', 'grok', 'opencode']);
  assert.deepEqual(fresh['deepseek-harness'], {
    driver: 'acpRegistry', enabled: true, displayName: 'DeepSeek Harness',
    config: { source: 'local', commandPath: '/fixture/bin/dsh', commandArgs: ['--profile', 'acp'] },
  });
  assert.equal(review.pi, 'set-up-in-t3');
  assert.equal(fresh.grok.driver, 'acpRegistry');
  assert.deepEqual(fresh.grok.config, { source: 'local', commandPath: '/fixture/bin/grok', commandArgs: ['agent', 'stdio'] });
  for (const instance of [fresh.grok, fresh.codex]) {
    assert.equal(instance.environment.find(x => x.name === 'HTTPS_PROXY').value, 'http://127.0.0.1:9812');
  }
  const prior = { providerInstances: { ...fresh, unrelated: { driver: 'custom', secret: 'never-echo-input' } } };
  const unchanged = structuredClone(prior);
  const next = newInstances(selected, prior, locate);
  assert.deepEqual(next.addUnderProviderInstances, {});
  assert.equal(next.review.deepseek_harness, 'reuse-and-verify');
  assert.deepEqual(prior, unchanged);
  assert.ok(!JSON.stringify(next).includes('never-echo-input'));
  const skip = newInstances({ ...selected, grok_build: false, use_us_static_residential_isp_proxy: false }, {}, locate);
  assert.equal(skip.addUnderProviderInstances.grok, undefined);
  assert.equal(skip.addUnderProviderInstances.claudeAgent, undefined);
  assert.equal(skip.review.claude_code, 'check-residential-setting');
  const mixed = { providerInstances: { alt: { driver: 'cursor', enabled: true }, other: { driver: 'codex', enabled: false } } };
  const existing = newInstances(selected, mixed, () => null);
  assert.equal(existing.review.grok_build, 'check-existing-driver-or-id');
  assert.equal(existing.review.codex, 'enable-existing-in-t3');
  assert.equal(existing.review.opencode, 'install-cli-first');
  assert.equal(existing.review.deepseek_harness, 'install-cli-first');
});

test('CLI accepts a single custom switch and flags possible providers without trusting or changing them', t => {
  const { config, dir, ok } = fixture(t, { PATH: '' });
  const run = (...args) => ok('--config', config, ...args);
  const home = path.join(dir, 't3', 'userdata');
  const settings = path.join(home, 'settings.json');
  fs.writeFileSync(config, '{"kimi_code":true}');
  const p = run('plan');
  assert.deepEqual(p.selected, [{ key: 'kimi_code', name: 'Kimi Code', setup: 'discover' }]);
  assert.deepEqual(p.stages, [1, 2]);
  const before = run('inspect', '--clash-dir', dir);
  assert.equal(before.tailscale, 'skipped');
  assert.equal(before.t3.providers.kimi_code.instance, 'unknown');
  assert.deepEqual(run('t3-draft').review, { kimi_code: 'discover-and-connect' });
  assert.equal(fs.existsSync(settings), false);
  fs.mkdirSync(home, { recursive: true });
  const other = { enabled: true, displayName: 'Kimi Code', driver: 'acpRegistry',
    config: { source: 'local', commandPath: '/private/bin/grok', commandArgs: ['agent', 'stdio'] },
    environment: [{ name: 'HTTPS_PROXY', value: 'http://127.0.0.1:1234' }] };
  const original = encode({ providerInstances: { personal: other }, secret: 'never-echo-input' });
  fs.writeFileSync(settings, original);
  const rows = run('inspect', '--clash-dir', dir).t3.providers;
  assert.deepEqual(rows, { kimi_code: { cliFound: null, instance: 'candidate', localProxyPorts: [] } });
  const again = run('t3-draft');
  assert.deepEqual(again.addUnderProviderInstances, {});
  assert.deepEqual(again.review, { kimi_code: 'verify-candidate' });
  assert.equal(matchesInstance('kimi_code', other), false);
  assert.doesNotMatch(encode([rows, again]), /private|never-echo-input|1234/);
  fs.writeFileSync(config, '{"kimi_code":false}');
  assert.deepEqual(run('inspect', '--clash-dir', dir).t3.providers, {});
  assert.deepEqual(run('t3-draft').review, {});
  assert.equal(fs.readFileSync(settings, 'utf8'), original);
});

test('CLI finds Harness outside PATH, reuses its T3 entry and skips it when disabled', t => {
  const { config, dir, ok } = fixture(t, { PATH: '' });
  const home = path.join(dir, 't3', 'userdata');
  fs.mkdirSync(home, { recursive: true });
  const settings = path.join(home, 'settings.json');
  const windows = process.platform === 'win32';
  const app = path.join(dir, 'Programs', 'DeepSeek Harness');
  const launcher = windows ? path.join(app, 'resources/runtime/cli/bin/dsh.cmd') : path.join(dir, '.local/bin/dsh');
  fs.mkdirSync(path.dirname(launcher), { recursive: true });
  fs.writeFileSync(launcher, 'fixture only', { mode: 0o755 });
  if (windows) {
    fs.writeFileSync(path.join(app, 'DeepSeek Harness.exe'), 'fixture only');
    fs.writeFileSync(path.join(app, 'resources/app.asar'), 'fixture only');
  }
  const single = { ...cfg, multiple_devices: false };
  for (const key of Object.keys(agents)) single[key] = key === 'deepseek_harness';
  fs.writeFileSync(config, encode(single));
  const run = (...args) => ok('--config', config, ...args);
  const fresh = run('t3-draft').addUnderProviderInstances;
  assert.deepEqual(Object.keys(fresh), ['deepseek-harness']);
  assert.equal(fresh['deepseek-harness'].config.commandPath, windows ? path.join(app, 'DeepSeek Harness.exe') : launcher);
  assert.equal(fs.existsSync(settings), false);
  const original = encode({ providerInstances: fresh, private: 'never-echo-input' });
  fs.writeFileSync(settings, original);
  const rows = run('inspect', '--clash-dir', dir).t3.providers;
  assert.deepEqual(rows.deepseek_harness, { cliFound: true, instance: 'enabled', localProxyPorts: [] });
  const again = run('t3-draft');
  assert.deepEqual(again.addUnderProviderInstances, {});
  assert.deepEqual(again.review, { deepseek_harness: 'reuse-and-verify' });
  assert.ok(!encode(again).includes('never-echo-input'));
  fs.writeFileSync(config, encode({ ...single, deepseek_harness: false }));
  assert.deepEqual(run('inspect', '--clash-dir', dir).t3.providers, {});
  assert.deepEqual(run('t3-draft').review, {});
  assert.equal(fs.readFileSync(settings, 'utf8'), original);
});

test('CLI works outside its cwd and writes secrets only inside a private local directory', t => {
  const { config, dir, ok, run } = fixture(t);
  assert.deepEqual(ok('plan'), plan(readConfig()));
  assert.equal(ok('--config', config, 'plan').relay.udpPort, cfg.peer_relay_port);
  const hidden = 'fixture-only-secret';
  const input = 'socks5://test:' + hidden + '@192.0.2.12:1080';
  const r = run(['--config', config, 'clash', '--node-stdin'], input);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!(r.stdout + r.stderr).includes(hidden));
  const result = JSON.parse(r.stdout);
  assert.equal(result.installed, false);
  assert.ok(result.privateScript.startsWith(dir + path.sep));
  assert.ok(fs.readFileSync(result.privateScript, 'utf8').includes(hidden));
  const bad = run(['--config', config, 'clash', '--node-stdin'], 'bogus-' + hidden);
  assert.notEqual(bad.status, 0);
  assert.ok(!(bad.stdout + bad.stderr).includes(hidden));
  assert.notEqual(run(['--config', config, 'clash', '--node-file', configPath]).status, 0);
  const file = path.join(dir, 'node.txt');
  fs.writeFileSync(file, input);
  assert.equal(ok('--config', config, 'clash', '--node-file', file).containsNode, true);
  assert.equal(ok('--config', config, 'clash', '--from-profile').containsNode, false);
  fs.writeFileSync(config, encode({ ...cfg, use_us_static_residential_isp_proxy: false, multiple_devices: false }));
  assert.equal(ok('--config', config, 'clash').containsNode, false);
  assert.equal(ok('--config', config, 'inspect').tailscale, 'skipped');
  assert.notEqual(run(['--config', config, 'clash', '--node-file', file]).status, 0);
  assert.equal(clash(cfg, dir).found, false);
});

test('backup, post-edit seal, conflict prevention, exact restore and undo', t => {
  const { dir, run, ok } = fixture(t);
  const first = path.join(dir, 'one.conf'), second = path.join(dir, 'two.conf');
  fs.writeFileSync(first, 'first\r\n'); fs.writeFileSync(second, 'a much longer previous value');
  const { backup } = ok('backup', first, second);
  assert.ok(backup.startsWith(dir + path.sep));
  fs.writeFileSync(first, 'updated and longer'); fs.writeFileSync(second, 'b');
  assert.notEqual(run(['restore', backup]).status, 0);
  assert.equal(ok('seal', backup).sealed, 2);
  assert.notEqual(run(['seal', backup]).status, 0);
  fs.writeFileSync(second, 'later user edit');
  assert.notEqual(run(['restore', backup]).status, 0);
  assert.equal(fs.readFileSync(first, 'utf8'), 'updated and longer');
  assert.equal(fs.readFileSync(second, 'utf8'), 'later user edit');
  fs.writeFileSync(second, 'b');
  const { restored, undo } = ok('restore', backup);
  assert.equal(restored, 2);
  assert.equal(fs.readFileSync(first, 'utf8'), 'first\r\n');
  assert.equal(fs.readFileSync(second, 'utf8'), 'a much longer previous value');
  assert.equal(ok('restore', backup).restored, 0);
  assert.equal(ok('restore', undo).restored, 2);
  assert.equal(fs.readFileSync(first, 'utf8'), 'updated and longer');
  assert.equal(fs.readFileSync(second, 'utf8'), 'b');
  assert.notEqual(run(['backup', configPath]).status, 0);
  assert.notEqual(run(['backup', first, first]).status, 0);
});

function kimiExamples(doc) {
  const examples = [];
  for (const [, field] of doc.matchAll(/`("kimi_code"\s*:[^`\r\n]+)`/g)) examples.push('{' + field + '}');
  for (const [, json] of doc.matchAll(/^```json\s*\r?\n([\s\S]*?)^```/gm)) {
    if (json.includes('"kimi_code"')) examples.push(json);
  }
  return examples;
}

test('README examples accept inline fields and fenced JSON without rewriting the value', () => {
  const doc = '`"kimi_code": false`\n```json\r\n{\r\n  "kimi_code": true\r\n}\r\n```';
  assert.deepEqual(kimiExamples(doc).map(s => parseConfig(s).kimi_code), [false, true]);
});

test('both README tables cover the presets and both minimal examples select Kimi Code for discovery', () => {
  const home = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const [intro, ...sections] = home.split(/<a id="(?:zh-hans|english)"><\/a>/);
  assert.equal(sections.length, 2);
  for (const [index, language] of ['zh-hans', 'english'].entries()) {
    assert.ok(intro.includes('](#' + language + ')'));
    const doc = sections[index];
    assert.ok(doc.includes('](configuration.json)'));
    const examples = kimiExamples(doc);
    assert.ok(examples.length, language + ' missing Kimi Code example');
    for (const sample of examples) {
      assert.deepEqual(plan(parseConfig(sample)).selected, [{ key: 'kimi_code', name: 'Kimi Code', setup: 'discover' }]);
    }
    const rows = Array.from(doc.matchAll(/^\|([^|\r\n]+)\|([^|\r\n]+)\|/gm));
    for (const [key, value] of Object.entries(cfg)) {
      const row = rows.find(([, option]) => option.includes('`' + key + '`'));
      assert.ok(row, language + ' missing ' + key);
      if (typeof value === 'number') assert.match(row[2], new RegExp('\\b' + value + '\\b'), language + ' ' + key);
    }
    for (const name of ['DeepSeek Harness', 'MiniMax Code', 'Qwen Code', 'Kimi Code', 'ZCode']) {
      assert.ok(doc.includes(name), language + ' missing ' + name);
    }
  }
  const guide = fs.readFileSync(path.join(root, 'For AI To Read', '02-t3-code.md'), 'utf8');
  for (const status of ['discover-and-connect', 'verify-candidate']) assert.ok(guide.includes(status));
  for (const key of Object.keys(agents)) {
    assert.ok(guide.includes('| `' + key + '` |'), 'Stage two missing ' + key);
  }
});

test('grant is a single limited element and all local documentation links resolve', () => {
  const ai = path.join(root, 'For AI To Read');
  const entry = fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8');
  assert.ok(entry.includes('开始配置') && entry.includes('Start setup'));
  assert.ok(entry.includes('](<For AI To Read/AGENTS.md>)'));
  assert.ok(entry.includes('](configuration.json)'));
  const grant = JSON.parse(fs.readFileSync(path.join(ai, 'templates', 'relay-grant.json'), 'utf8'));
  assert.deepEqual(grant.app, { 'tailscale.com/cap/relay': [] });
  assert.ok(!grant.src.includes('*') && !grant.dst.includes('*') && !grant.grants);
  for (const dir of [root, ai]) {
    for (const file of fs.readdirSync(dir).filter(x => x.endsWith('.md'))) {
      const doc = fs.readFileSync(path.join(dir, file), 'utf8');
      assert.ok(!doc.includes('§'));
      for (const [, script] of doc.matchAll(/\bnode (?:--test )?"([^"]+\.cjs)"/g)) {
        assert.ok(fs.existsSync(path.join(root, script)), file + ' references ' + script);
      }
      for (const link of doc.matchAll(/\]\(([^)]+)\)/g)) {
        const href = link[1].replace(/^<(.+)>$/, '$1');
        if (href.startsWith('https://')) continue;
        const [target, anchor] = href.split('#');
        const resolved = path.resolve(dir, decodeURIComponent(target || file));
        assert.ok(fs.existsSync(resolved), file + ' links ' + target);
        if (anchor) assert.ok(fs.readFileSync(resolved, 'utf8').includes('id="' + anchor + '"'));
      }
    }
  }
});
