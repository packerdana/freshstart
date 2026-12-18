import assert from 'node:assert';
import { RELEASES, currentRelease, hasSeen, markSeen, shouldShowWhatsNew, seenKey } from '../src/whatsNew.js';

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const s = mem();
// Established, unseen: show once. Seen: never again for that release.
assert.equal(shouldShowWhatsNew({ userId: 'u1', seen: hasSeen(s, 'u1', currentRelease.id), hasRoutes: true }), true);
markSeen(s, 'u1', currentRelease.id);
assert.equal(shouldShowWhatsNew({ userId: 'u1', seen: hasSeen(s, 'u1', currentRelease.id), hasRoutes: true }), false);
// Per user and per release.
assert.equal(hasSeen(s, 'u2', currentRelease.id), false);
assert.equal(hasSeen(s, 'u1', '2099.01.1'), false);
assert.ok(seenKey('u1', 'x').includes('u1'));
// Brand new / failed check / no user: never show, never block.
assert.equal(shouldShowWhatsNew({ userId: 'u2', seen: false, hasRoutes: false }), false);
assert.equal(shouldShowWhatsNew({ userId: 'u2', seen: false, hasRoutes: true, checkFailed: true }), false);
assert.equal(shouldShowWhatsNew({ seen: false, hasRoutes: true }), false);
assert.equal(hasSeen(null, 'u1', 'x'), true);
// Release shape: 3-5 bullets, unique ids.
for (const r of RELEASES) { assert.ok(r.id && r.date); assert.ok(r.bullets.length >= 3 && r.bullets.length <= 5); }
assert.equal(new Set(RELEASES.map((r) => r.id)).size, RELEASES.length);
console.log('whats-new ok:', currentRelease.id, currentRelease.bullets.length, 'bullets');
