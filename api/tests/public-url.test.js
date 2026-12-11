import test from 'node:test';
import assert from 'node:assert/strict';
import { publicApiBase, rewriteInternalFileUrls } from '../lib/publicUrl.js';

const request = headers => ({ protocol: 'http', get: name => headers[name.toLowerCase()] });

test('internal file URLs are rewritten to the public API behind the proxy', () => {
  delete process.env.PUBLIC_API_URL;
  const req = request({ host: 'localhost:3001', 'x-forwarded-proto': 'https', 'x-forwarded-host': 'portal.kolab.top' });
  assert.equal(publicApiBase(req), 'https://portal.kolab.top/api');
  let sent;
  const res = { json: body => { sent = body; } };
  rewriteInternalFileUrls(req, res, () => {});
  res.json({ avatar: 'http://localhost:3001/api/files/abc', other: 'https://i.pravatar.cc/150', n: 1 });
  assert.deepEqual(sent, { avatar: 'https://portal.kolab.top/api/files/abc', other: 'https://i.pravatar.cc/150', n: 1 });
  process.env.PUBLIC_API_URL = 'https://portal.kolab.top/api/';
  assert.equal(publicApiBase(req), 'https://portal.kolab.top/api');
  delete process.env.PUBLIC_API_URL;
});
