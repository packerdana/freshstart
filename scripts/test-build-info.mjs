import assert from 'node:assert';
import { deriveEnvironment, buildStamp, formatBuildTime } from '../src/utils/buildInfo.js';

// Vercel env wins.
assert.equal(deriveEnvironment({ vercelEnv: 'preview', ref: 'per-route-model-test', hostname: 'x.vercel.app' }), 'Test');
assert.equal(deriveEnvironment({ vercelEnv: 'production', ref: 'main', hostname: 'freshstart-packerdanas-projects.vercel.app' }), 'Main');
assert.equal(deriveEnvironment({ vercelEnv: 'development' }), 'Local');

// No system env vars exposed: hostname still tells Test from Main.
assert.equal(deriveEnvironment({ hostname: 'freshstart-git-per-route-model-test-packerdanas-projects.vercel.app' }), 'Test');
assert.equal(deriveEnvironment({ hostname: 'freshstart-packerdanas-projects.vercel.app' }), 'Main');
assert.equal(deriveEnvironment({ ref: 'per-route-model-test', hostname: 'localhost' }), 'Local');
assert.equal(deriveEnvironment({}), 'Local');

const t = '2026-12-18T22:42:00.000Z';
const stamp = buildStamp({ vercelEnv: 'preview', ref: 'per-route-model-test', buildTime: t, sha: 'b5918df' });
assert.ok(stamp.startsWith('RouteWise Test · '), stamp);
assert.ok(stamp.endsWith(' · b5918df'), stamp);
assert.ok(stamp.includes('2026'), stamp);
// No SHA / dev: stamp still readable, no fake version.
assert.ok(!buildStamp({ vercelEnv: 'production', buildTime: t, sha: 'dev' }).includes('dev'));
assert.equal(formatBuildTime(''), 'build time unknown');
assert.equal(formatBuildTime('nope'), 'build time unknown');

console.log('build-info ok:', stamp);
