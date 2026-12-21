'use strict';

// Optional integration test. Only dummy nodes and loopback listeners. No TUN or live profile.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const net = require('node:net');
const dgram = require('node:dgram');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const { render } = require('../lib/clash.cjs');

const bin = process.env.AIW_MIHOMO;
const geo = process.env.AIW_GEO_DIR;
const loopback = '127.0.0.1';

async function listen(server) {
  server.listen(0, loopback);
  await once(server, 'listening');
  return server.address().port;
}
function serveMarker(socket, text) {
  socket.once('data', () => socket.end(
    'HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Length: ' + text.length + '\r\n\r\n' + text));
}

// This mock only answers the no-auth greeting and one CONNECT, then serves a literal marker.
// It has no code to open a connection to a destination supplied by a client.
function fakeHome(socket) {
  let greeting = true;
  let data = Buffer.alloc(0);
  socket.on('data', function consume(chunk) {
    data = Buffer.concat([data, chunk]);
    if (greeting) {
      if (data.length < 2 || data.length < 2 + data[1]) return;
      if (data[0] !== 5) return socket.destroy();
      data = data.subarray(2 + data[1]);
      greeting = false;
      socket.write(Buffer.from([5, 0]));
    }
    if (data.length < 5) return;
    const address = data[3] === 1 ? 4 : data[3] === 4 ? 16 : 1 + data[4];
    if (data.length < address + 6) return;
    if (data[0] !== 5 || data[1] !== 1) return socket.destroy();
    socket.off('data', consume);
    serveMarker(socket, 'residential');
    socket.write(Buffer.from([5, 0, 0, 1, 127, 0, 0, 1, 0, 80]));
  });
}

function through(port, host, target) {
  return new Promise((resolve, reject) => {
    const request = http.get({
      host: loopback, port, path: 'http://' + host + ':' + target + '/test',
      headers: { Host: host + ':' + target, Connection: 'close' }, agent: false,
    }, response => {
      let data = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { data += chunk; });
      response.on('end', () => resolve(response.statusCode === 200 ? data : 'refused'));
      response.on('error', reject);
    });
    request.setTimeout(3500, () => request.destroy(new Error('timed out')));
    request.on('error', reject);
  });
}
// Resolve the two direct test origins locally, after rule selection. No system resolver.
async function localDNS(t) {
  const server = dgram.createSocket('udp4');
  server.on('message', (msg, from) => {
    if (msg.length < 17 || msg.readUInt16BE(4) !== 1) return;
    let pos = 12;
    while (pos < msg.length && msg[pos] > 0) pos += msg[pos] + 1;
    if (pos + 5 > msg.length) return;
    const reply = Buffer.from(msg.subarray(0, pos + 5));
    const ipv4 = msg.readUInt16BE(pos + 1) === 1;
    reply.writeUInt16BE(0x8180, 2);
    reply.writeUInt16BE(ipv4 ? 1 : 0, 6);
    reply.fill(0, 8, 12);
    const payload = ipv4 ? Buffer.concat([reply, Buffer.from('c00c000100010000003c00047f000001', 'hex')]) : reply;
    server.send(payload, from.port, from.address);
  });
  server.bind(0, loopback);
  await once(server, 'listening');
  t.after(() => server.close());
  return 'udp://127.0.0.1:' + server.address().port;
}

async function startCore(t, dir, file, port, target) {
  const proc = spawn(bin, ['-d', dir, '-f', file], {
    cwd: dir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  for (const stream of [proc.stdout, proc.stderr]) stream.on('data', chunk => { log = (log + chunk).slice(-5000); });
  const ended = once(proc, 'close');
  t.after(async () => {
    if (proc.exitCode === null && proc.signalCode === null) proc.kill();
    await ended;
  });
  if (process.env.AIW_TEST_LOG === '1') t.after(() => t.diagnostic(log));
  for (let i = 0; i < 70; i++) {
    if (proc.exitCode !== null) break;
    await delay(60);
    if (await through(port, loopback, target).catch(() => null) === 'direct') return () => log;
  }
  throw new Error('Isolated test core did not start. ' + log);
}

for (const residential of [true, false]) {
  test('Mihomo · isolated configuration and loopback routes · residential=' + residential, {
    skip: !bin || !geo ? 'Set AIW_MIHOMO and AIW_GEO_DIR to run the native test' : false, timeout: 35000,
  }, async t => {
    assert.ok(path.isAbsolute(bin) && path.isAbsolute(geo));
    const tmp = fs.realpathSync.native(os.tmpdir());
    const dir = fs.mkdtempSync(path.join(tmp, 'aiw-core-'));
    const servers = [], sockets = new Set();
    async function fixture(server) {
      server.on('connection', s => {
        sockets.add(s);
        s.on('error', () => s.destroy());
        s.on('close', () => sockets.delete(s));
        s.setTimeout(5000, () => s.destroy());
      });
      servers.push(server);
      return listen(server);
    }
    // Node runs t.after hooks in registration order. Clean up after stopping the isolated core.
    try {
      for (const name of ['geosite.dat', 'geoip.dat', 'Country.mmdb', 'ASN.mmdb']) {
        const src = path.join(geo, name);
        if (fs.existsSync(src)) fs.copyFileSync(src, path.join(dir, name));
      }
      for (const name of ['geosite.dat', 'Country.mmdb']) assert.ok(fs.existsSync(path.join(dir, name)), 'Missing ' + name);
      const target = await fixture(http.createServer((req, res) => res.end('direct')));
      let unavailable = false, homeDials = 0, bypass = 0;
      // A connection reaching this trap instead of the mock first hop indicates a broken chain.
      const home = await fixture(net.createServer(s => { bypass++; s.destroy(); }));
      const first = http.createServer((req, res) => res.end('airport'));
      first.on('connect', (req, socket) => {
        const isHome = req.url === loopback + ':' + home;
        if (isHome) homeDials++;
        if (isHome && unavailable) return socket.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
        if (isHome) fakeHome(socket);
        else serveMarker(socket, 'airport');
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      });
      const airport = await fixture(first);
      const mixedReservation = net.createServer(), dedicatedReservation = net.createServer();
      const mixed = await fixture(mixedReservation), dedicated = await fixture(dedicatedReservation);
      const config = { use_us_static_residential_isp_proxy: residential, multiple_devices: true, clash_ai_port: dedicated };
      const js = render(config, residential ? { secret: 'socks5://127.0.0.1:' + home } : {});
      const nodes = [{ name: 'US 01', type: 'http', server: loopback, port: airport }];
      const profile = residential ? { proxies: nodes }
        : { 'proxy-providers': { fixture: { type: 'inline', payload: nodes } } };
      const active = vm.runInNewContext(js + '\nmain(profile);', { profile }, { timeout: 1000 });
      const file = path.join(dir, 'fixture.json');
      fs.writeFileSync(file, JSON.stringify(active));
      const syntax = spawnSync(bin, ['-t', '-d', dir, '-f', file], { cwd: dir, timeout: 12000,
        encoding: 'utf8', windowsHide: true });
      assert.equal(syntax.status, 0, (syntax.stdout + syntax.stderr).slice(-1600));

      // The second pass exercises real routing, without the template's public resolvers or health URL.
      const resolver = await localDNS(t);
      Object.assign(active, {
        'mixed-port': mixed, 'allow-lan': false, 'bind-address': loopback,
        'geo-auto-update': false, 'log-level': 'info', ipv6: false, tun: { enable: false },
        dns: { enable: true, 'use-system-hosts': false, 'default-nameserver': [loopback], nameserver: [resolver],
          'proxy-server-nameserver': [resolver], 'nameserver-policy': { '+.ts.net': resolver } },
      });
      active['proxy-groups'][0].url = 'http://127.0.0.1:' + target + '/health';
      fs.writeFileSync(file, JSON.stringify(active));
      await Promise.all([mixedReservation, dedicatedReservation].map(s => new Promise(r => s.close(r))));
      const log = await startCore(t, dir, file, mixed, target);
      const checks = [
        [loopback, 'direct'], ['machine.example.ts.net', 'direct'], ['www.baidu.com', 'direct'],
        ['github.com', 'airport'], ...['api.openai.com', 'api.anthropic.com', 'grok.com', 'antigravity.google']
          .map(domain => [domain, residential ? 'residential' : 'airport']),
      ];
      for (const [domain, expected] of checks) {
        assert.equal(await through(mixed, domain, target), expected, domain);
      }
      assert.match(log(), /www\.baidu\.com:\d+ match GeoSite\(cn\) using DIRECT/i);
      assert.match(log(), /machine\.example\.ts\.net:\d+ match DomainSuffix\(ts\.net\) using DIRECT/i);
      if (residential) {
        assert.equal(await through(dedicated, 'github.com', target), 'residential');
        const before = homeDials;
        unavailable = true;
        const response = await through(mixed, 'api.openai.com', target).catch(() => 'refused');
        assert.ok(homeDials > before);
        assert.equal(response, 'refused', 'No fallback to direct or ordinary airport on residential failure');
        assert.equal(await through(mixed, 'github.com', target), 'airport');
      } else assert.equal(homeDials, 0);
      assert.equal(bypass, 0);
    } finally {
      t.after(() => {
        for (const socket of sockets) socket.destroy();
        for (const server of servers) if (server.listening) server.close();
        const actual = fs.realpathSync.native(dir);
        if (actual !== dir || path.dirname(actual) !== tmp || !/^aiw-core-\w{6}$/.test(path.basename(actual))) {
          throw new Error('Unexpected test cleanup path');
        }
        fs.rmSync(actual, { recursive: true });
      });
    }
  });
}
