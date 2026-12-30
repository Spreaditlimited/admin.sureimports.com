// The Node proxy deploys separately from route handlers. Its native Prisma
// engine and trusted MySQL CA must both be in the traced production bundle.
const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const { resolve, dirname } = require('node:path');
const trace = resolve('.next/server/middleware.js.nft.json');
assert(existsSync(trace), 'Admin proxy production trace is missing.');
const files = JSON.parse(readFileSync(trace, 'utf8')).files;
const ca = files.find(file => file.endsWith('/certificates/mysql-ca.crt'));
assert(ca && existsSync(resolve(dirname(trace), ca)), 'Trusted database CA is missing from the admin proxy bundle.');
assert(files.some(file => file.includes('/.prisma/client/') && file.endsWith('.node')), 'Native Prisma engine is missing from the admin proxy bundle.');
console.log('Admin proxy bundle verified: trusted database CA and native Prisma engine included.');
