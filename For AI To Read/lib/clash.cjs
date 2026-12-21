'use strict';

const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { privateFile, privateDir, writeNew } = require('./private.cjs');

const marker = '/*AI_WORKFLOW_OPTIONS*/ null';
const template = path.join(__dirname, '..', 'templates', 'clash-verge.js');

// Some SOCKS share links encode the whole user:password@host:port as one field.
// Decode only this unambiguous shape. Keep credentials literal, including '%' and '#'.
function decodeSocksShare(payload) {
  const bytes = Buffer.from(payload, 'base64url');
  const canonical = bytes.toString('base64');
  const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
  if (normalized !== canonical && normalized !== canonical.replace(/=+$/, '')) throw new Error();
  const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const match = /^([^:@]+):([^@]+)@(?:\[([^\]]+)\]|([^:\[\]]+)):(\d{1,5})$/.exec(decoded);
  if (!match || (match[3] && !net.isIPv6(match[3]))) throw new Error();
  return { type: 'socks5', username: match[1], password: match[2],
    server: match[3] || match[4], port: Number(match[5]) };
}

function parseNode(input) {
  // Never bubble up a parser exception. URL and JSON errors can contain credentials.
  try {
    const text = input.trim();
    if (!text || text.length > 16384) throw new Error();
    let obj;
    const share = /^socks5?:\/\/([a-z0-9+/_-]+={0,2})(?:#[^\r\n]*)?$/i.exec(text);
    if (share) {
      obj = decodeSocksShare(share[1]);
    } else if (text.startsWith('{')) {
      obj = JSON.parse(text);
      const fields = ['type', 'server', 'port', 'username', 'password', 'tls', 'sni', 'name'];
      if (Object.keys(obj).some(k => !fields.includes(k))) throw new Error();
    } else {
      if (/[\r\n\t\\]/.test(text)) throw new Error();
      const u = new URL(text);
      const protocol = u.protocol.toLowerCase();
      if (!['http:', 'https:', 'socks5:', 'socks:'].includes(protocol) ||
          u.search || !['', '/'].includes(u.pathname)) throw new Error();
      const tls = protocol === 'https:';
      obj = {
        type: protocol.startsWith('socks') ? 'socks5' : 'http',
        server: u.hostname.replace(/^\[|\]$/g, ''),
        port: Number(u.port || (tls ? 443 : protocol === 'http:' ? 80 : 0)),
        username: decodeURIComponent(u.username), password: decodeURIComponent(u.password), tls,
      };
    }
    const safeHost = s => typeof s === 'string' && s.length <= 253 &&
      (net.isIP(s) !== 0 || s.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)));
    if (!['socks5', 'http'].includes(obj.type) || !safeHost(obj.server) ||
        !Number.isInteger(obj.port) || obj.port < 1 || obj.port > 65535 ||
        (obj.tls !== undefined && typeof obj.tls !== 'boolean') ||
        (obj.sni !== undefined && (!obj.tls || !safeHost(obj.sni)))) throw new Error();
    const node = { type: obj.type, server: obj.server, port: obj.port };
    for (const name of ['username', 'password']) {
      if (obj[name] !== undefined && (typeof obj[name] !== 'string' || /[\x00-\x1f\x7f]/.test(obj[name]))) {
        throw new Error();
      }
      if (obj[name]) node[name] = obj[name];
    }
    if (node.password && !node.username) throw new Error();
    if (obj.tls) node.tls = true;
    if (obj.sni) node.sni = obj.sni;
    return node;
  } catch {
    throw new Error('Invalid residential node. Supply a SOCKS5, HTTP(S) URL or the documented private JSON object.');
  }
}

function render(cfg, input = {}) {
  const residential = cfg.use_us_static_residential_isp_proxy;
  const useLocalNode = input.fromProfile === true;
  const supplied = input.secret !== undefined;
  if (Number(useLocalNode) + Number(supplied) !== Number(residential)) {
    throw new Error('Choose one private node source when enabled and none when disabled.');
  }
  const options = { residential, useLocalNode, aiPort: cfg.clash_ai_port, tailnet: cfg.multiple_devices };
  if (supplied) options.node = parseNode(input.secret);
  const json = JSON.stringify(options).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const source = fs.readFileSync(template, 'utf8');
  if (source.split(marker).length !== 2) throw new Error('Unexpected Clash template.');
  return source.replace(marker, () => json);
}

// The real script is deliberately not printed and never written into AI Workflow.
function stageClash(cfg, args) {
  let input = {};
  if (cfg.use_us_static_residential_isp_proxy) {
    if (args.length === 1 && args[0] === '--from-profile') {
      input = { fromProfile: true };
    } else if (args.length === 2 && args[0] === '--node-file') {
      const file = privateFile(args[1]);
      if (fs.statSync(file).size > 16384) throw new Error('Expected one small private node file.');
      input = { secret: fs.readFileSync(file, 'utf8') };
    } else if (args.length === 1 && args[0] === '--node-stdin' && !process.stdin.isTTY) {
      input = { secret: fs.readFileSync(0, 'utf8') };
    } else {
      throw new Error('Use --from-profile, --node-file <absolute path>, or --node-stdin via a private pipe.');
    }
  } else if (args.length) {
    throw new Error('Residential proxy disabled. Omit all node arguments.');
  }
  const code = render(cfg, input);
  const file = path.join(privateDir('clash'), 'profile.js');
  writeNew(file, code);
  return { privateScript: file, installed: false, containsNode: input.secret !== undefined };
}

module.exports = { parseNode, render, stageClash };
