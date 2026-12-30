// Native database work belongs in the normal API bundle, never in the proxy.
const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const { resolve, dirname } = require('node:path');
const proxyTrace = resolve('.next/server/middleware.js.nft.json');
const routeTrace = resolve('.next/server/app/api/auth/access-boundary/route.js.nft.json');
const proxyFiles = JSON.parse(readFileSync(proxyTrace, 'utf8')).files;
assert(!proxyFiles.some(file => file.includes('/.prisma/')), 'Do not bundle the native database client into the proxy.');
const routeFiles = JSON.parse(readFileSync(routeTrace, 'utf8')).files;
const ca = routeFiles.find(file => file.endsWith('/certificates/mysql-ca.crt'));
assert(ca && existsSync(resolve(dirname(routeTrace), ca)), 'Trusted CA is missing from the access-check API bundle.');
assert(routeFiles.some(file => file.includes('/.prisma/client/') && file.endsWith('.node')), 'Native database engine is missing from the access-check API bundle.');
console.log('Admin access packaging verified: lightweight proxy; trusted CA and native engine in the protected API route.');
