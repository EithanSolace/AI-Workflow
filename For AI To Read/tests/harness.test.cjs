'use strict';

// Opt in with a trusted dsh location. No T3 server, existing Harness home or model prompt.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { findProgram, matchesInstance } = require('../lib/inspect.cjs');
const { newInstances } = require('../lib/t3.cjs');

const launcher = process.env.AIW_DSH;
test('DeepSeek Harness · local ACP handshake and session lifecycle without inference', {
  skip: !launcher && 'Set AIW_DSH to the absolute path of a trusted dsh launcher', timeout: 30000,
}, async t => {
  assert.ok(path.isAbsolute(launcher) && fs.statSync(launcher).isFile());
  const draft = newInstances({ deepseek_harness: true }, {}, name => name === 'dsh' ? launcher : findProgram(name));
  const provider = draft.addUnderProviderInstances['deepseek-harness'];
  assert.ok(provider, draft.review.deepseek_harness);
  assert.ok(matchesInstance('deepseek_harness', provider));

  const temp = fs.realpathSync.native(os.tmpdir());
  const dir = fs.mkdtempSync(path.join(temp, 'aiw-harness-'));
  t.after(() => {
    const actual = fs.realpathSync.native(dir);
    if (actual !== dir || path.dirname(actual) !== temp || !/^aiw-harness-\w{6}$/.test(path.basename(actual))) {
      throw new Error('Unexpected Harness test cleanup path');
    }
    fs.rmSync(actual, { recursive: true, maxRetries: 4 });
  });
  const env = {
    HOME: dir, USERPROFILE: dir, LOCALAPPDATA: dir, APPDATA: dir, TMPDIR: dir, TEMP: dir, TMP: dir,
    DSH_HOME: path.join(dir, '.dsh'), PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
    HTTP_PROXY: 'http://127.0.0.1:9', HTTPS_PROXY: 'http://127.0.0.1:9', NO_PROXY: '127.0.0.1,localhost',
  };
  for (const { name, value } of provider.environment || []) env[name] = value;
  const { commandPath, commandArgs } = provider.config;
  const proc = spawn(commandPath, commandArgs, { env, cwd: dir, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  const closed = new Promise(resolve => {
    proc.once('error', error => resolve(error.code));
    proc.once('close', resolve);
  });
  const timer = setTimeout(() => proc.kill(), 20000);
  const lines = createInterface({ input: proc.stdout });
  const send = (id, method, params) => proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  proc.stdin.on('error', () => {}); // An early exit is checked below.
  try {
    send(1, 'initialize', { protocolVersion: 1, clientCapabilities: {} });
    let expected = 1;
    for await (const line of lines) {
      let msg;
      try { msg = JSON.parse(line); } catch { assert.fail('Unexpected non-JSON output from ACP'); }
      if (msg.id === undefined) continue;
      assert.equal(msg.id, expected++);
      assert.equal(msg.error?.code, undefined, 'ACP request failed at step ' + msg.id);
      if (msg.id === 1) {
        assert.equal(msg.result.protocolVersion, 1);
        send(2, 'session/new', { cwd: dir, mcpServers: [] });
      } else if (msg.id === 2) {
        assert.ok(msg.result.sessionId);
        send(3, 'session/close', { sessionId: msg.result.sessionId });
      } else if (msg.id === 3) {
        proc.stdin.end();
      }
    }
    assert.equal(await closed, 0, 'Harness did not exit cleanly');
    assert.equal(expected, 4, 'Incomplete ACP exchange');
  } finally {
    clearTimeout(timer);
    if (proc.exitCode === null && proc.signalCode === null) proc.kill();
    await closed;
  }
});
