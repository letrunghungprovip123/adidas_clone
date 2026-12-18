import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const { publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
});
const ephemeralPublicKeyB64 = Buffer.from(publicKey, 'utf8').toString('base64');

const edgeDocsByApp = {
  'storefront-bff': '/api/docs-json',
  'admin-bff': '/admin/api/docs-json',
  'ai-assistant-service': '/ai/api/docs-json'
};

const apps = [
  ['storefront-bff', 4301],
  ['admin-bff', 4302],
  ['ai-assistant-service', 4109],
  ['identity-service', 4101],
  ['customer-service', 4102],
  ['catalog-service', 4103],
  ['inventory-service', 4104],
  ['order-service', 4105],
  ['payment-service', 4106],
  ['promotion-service', 4107],
  ['notification-service', 4108]
];

async function awaitHttp(url, child, getLog) {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (child.exitCode !== null) throw new Error('Process exited: ' + getLog());
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (response.ok) return response;
    } catch { /* still starting */ }
    await sleep(200);
  }
  throw new Error('Timed out waiting for ' + url + '\n' + getLog());
}

async function run() {
  let passed = 0;
  for (const [name, port] of apps) {
    const isEdgeApp = Object.prototype.hasOwnProperty.call(edgeDocsByApp, name);
    const output = [];
    const child = spawn(process.execPath, [resolve(root, 'dist/apps', name, 'src/main.js')], {
      cwd: root,
      env: {
        ...process.env,
        PORT: String(port),
        NODE_ENV: 'production',
        V2_ALLOWED_ORIGINS: 'http://localhost:3001',
        V2_SERVICE_NAME: name,
        ...(isEdgeApp
          ? {
              V2_REDIS_ENABLED: 'false',
              V2_SWAGGER_ENABLED: 'true',
              V2_IDENTITY_JWT_PUBLIC_KEY_B64: ephemeralPublicKeyB64
            }
          : {})
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const store = chunk => {
      output.push(chunk.toString());
      if (output.length > 50) output.shift();
    };
    child.stderr.on('data', store);
    child.stdout.on('data', store);
    const base = 'http://127.0.0.1:' + port;
    try {
      const live = await awaitHttp(base + '/health/live', child, () => output.join(''));
      assert.equal((await live.json()).status, 'ok', name + ' liveness');

      const ready = await fetch(base + '/health/ready');
      assert.equal(ready.status, 200, name + ' foundation readiness');
      assert.equal((await ready.json()).status, 'ok', name + ' readiness status');

      if (isEdgeApp) {
        const cid = ready.headers.get('x-correlation-id');
        assert.match(cid || '', /^[0-9a-f-]{36}$/i, name + ' x-correlation-id');

        const origin = await fetch(base + '/health/live', {
          headers: { Origin: 'https://invalid.example' }
        });
        assert.notEqual(origin.headers.get('access-control-allow-origin'), '*', name + ' CORS wildcard rejected');
        assert.equal(origin.headers.get('access-control-allow-origin'), null, name + ' invalid origin rejected');

        const docsPath = edgeDocsByApp[name];
        const specRes = await fetch(base + docsPath);
        assert.equal(specRes.status, 200, name + ' OpenAPI JSON at ' + docsPath);
        const spec = await specRes.json();
        assert.ok(spec && typeof spec === 'object' && spec.openapi, name + ' OpenAPI version present');
        assert.ok(spec.paths && Object.keys(spec.paths).length > 0, name + ' OpenAPI paths present');
      }
      passed++;
      process.stdout.write('PASS ' + name + ' HTTP live/ready\n');
    } finally {
      child.kill('SIGTERM');
      await Promise.race([
        new Promise(resolveExit => child.once('exit', resolveExit)),
        sleep(1500)
      ]);
      if (child.exitCode === null) child.kill('SIGKILL');
    }
  }
  console.log('PASS ' + passed + '/' + apps.length + ' runtime HTTP smoke checks');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
