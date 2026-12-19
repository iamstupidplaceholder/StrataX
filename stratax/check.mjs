// Exercise the public HTTPS path without loading a model or writing any settings.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:https';

const config = process.env.STRATAX_CONFIG || join(homedir(), '.config/stratax');
const read = file => readFileSync(join(config, file), 'utf8').trim();
const name = read('host');
const port = Number(process.env.STRATAX_PORT || (existsSync(join(config, 'port')) && read('port')) || 8791);
assert.ok(Number.isInteger(port) && port > 0 && port <= 65535, 'Invalid StrataX port');
// Browsers omit the default HTTPS port in both Host and Origin.
const host = port === 443 ? name : name + ':' + port;
const ca = read('cert.pem');
const auth = existsSync(join(config, 'passwordless-lan')) ? null : 'strata:' + read('password');
const origin = 'https://' + host;

function call(path, credentials = auth, headers = {}, method = 'GET') {
    return new Promise((resolve, reject) => {
        const req = request({
            host: '127.0.0.1', port, path, method,
            servername: name, ca, auth: credentials, headers: { host, ...headers },
            signal: AbortSignal.timeout(45000)
        }, res => {
            let body = '';
            res.setEncoding('utf8');
            res.on('data', chunk => body += chunk);
            res.on('end', () => resolve({ status: res.statusCode, body }));
        });
        req.on('error', reject);
        req.end();
    });
}

if (auth) {
  for (const path of ['/', '/api/health', '/api/native', '/v1/models']) {
    assert.equal((await call(path, null)).status, 401, path);
  }
  assert.equal((await call('/', 'strata:wrong')).status, 401);
}
const html = await call('/');
assert.equal(html.status, 200);
const token = html.body.match(/<meta name="strata-token" content="([^"]+)"/)?.[1];
assert.ok(token, 'The browser must receive the host request token');
assert.equal((await call('/api/health', auth, {origin: 'https://other.invalid'})).status, 403);
assert.equal((await call('/api/health', auth, {origin}, 'POST')).status, 403);
assert.equal((await call('/api/health', auth, {origin, 'x-strata-token': token}, 'POST')).status, 200);
for (const path of ['/api/health', '/api/control/status', '/api/native', '/api/monitor']) {
    const response = await call(path);
    assert.equal(response.status, 200, path);
    const data = JSON.parse(response.body);
    if (path === '/api/health') assert.equal(data.ok, true);
    if (path === '/api/control/status') assert.ok(data.control, 'Strata Control was not found');
    if (path === '/api/native') {
        assert.ok(!data.error, 'Control reported a problem');
        assert.ok(Array.isArray(data.instances), 'Missing model state');
        console.log('Installed profiles:', data.installed?.models?.length ?? 0);
    }
}
console.log('HTTPS, panel access, browser guard and app APIs passed');
