// Next's route tracing includes do not cover the separately emitted Node proxy.
// Register its trusted CA in the trace before Vercel packages the function.
const assert = require('node:assert/strict');
const { readFileSync, writeFileSync, existsSync } = require('node:fs');
const { resolve, dirname, relative, sep } = require('node:path');
const trace = resolve('.next/server/middleware.js.nft.json');
const certificate = resolve('certificates/mysql-ca.crt');
assert(existsSync(trace), 'Admin proxy production trace is missing.');
assert(existsSync(certificate), 'Trusted database CA source is missing.');
assert.match(readFileSync(certificate, 'utf8'), /-----BEGIN CERTIFICATE-----/);
const manifest = JSON.parse(readFileSync(trace, 'utf8'));
const asset = relative(dirname(trace), certificate).split(sep).join('/');
if (!manifest.files.includes(asset)) {
  manifest.files.push(asset);
  writeFileSync(trace, JSON.stringify(manifest));
}
assert(existsSync(resolve(dirname(trace), asset)), 'Trusted database CA cannot be packaged.');
assert(manifest.files.some(file => file.includes('/.prisma/client/') && file.endsWith('.node')), 'Native Prisma engine is missing from the admin proxy bundle.');
console.log('Admin proxy packaging verified: trusted database CA and native Prisma engine included.');
