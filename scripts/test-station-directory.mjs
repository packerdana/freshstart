#!/usr/bin/env node
// Unit tests for station directory tier 1 + the Hide switch
// (checklist item 54, team proposal
// station-directory-multi-zip-proposal-2026-12-27.md; Dana approved
// Dec 27, 2026).
//
// Tier 1: one office can span several ZIPs (La Crosse: 54601 +
// 54603 + 54650). The curated station_groups table says which ZIPs
// form one office; carriers still enter ONE station ZIP, the side
// they work out of, and the directory and group roster work on the
// whole ZIP set. Inside the office a carrier is listed by default
// (the default flip lives at creation: the database default and
// the setup blank; the profile normalizer still defaults a missing
// field to NOT listed, so a fetched row can never read as listed by
// accident). An ungrouped ZIP behaves exactly as the old single-ZIP
// rule did.
//
// The Hide switch: one boolean, absolute scope. A hidden carrier is
// in no roster, their group memberships end (database trigger),
// and their existing direct threads freeze for BOTH sides (the
// database send policy refuses; the thread view closes the
// composer with a neutral line). App Help never freezes. Contacts
// and history are kept, not deleted; unhiding restores them
// (groups left stay left, the v1 leave rule).
//
// The RLS half (policy ZIP-set membership, the roster policy
// across ZIPs, the trigger, the send freeze) cannot be unit-tested
// in Node; it is pinned here from the migration source and covered
// live after the migration is applied. The pure filter, the
// normalizer, and every carrier-facing string are pinned here.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  filterDirectory,
  isDirectoryEligible,
  normalizeCarrierProfile,
} from '../src/utils/messaging.js';
import { blankSetupProfile } from '../src/utils/setupProfile.js';
import { getDirectPeerHidden } from '../src/services/messagingService.js';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

const ME = 'user-me';
const OFFICE = ['54601', '54603', '54650'];

const PROFILES = [
  { user_id: ME, display_name: 'Dana Olson', station_zip: '54601', directory_visible: true },
  { user_id: 'user-south', display_name: 'South Side', station_zip: '54601', directory_visible: true },
  { user_id: 'user-north', display_name: 'North Side', station_zip: '54603', directory_visible: true },
  { user_id: 'user-onalaska', display_name: 'Ona Laska', station_zip: '54650', directory_visible: true },
  { user_id: 'user-far', display_name: 'Far Away', station_zip: '90210', directory_visible: true },
  { user_id: 'user-hidden', display_name: 'Hidden Hank', station_zip: '54603', directory_visible: true, hidden: true },
  { user_id: 'user-unlisted', display_name: 'Unlisted Uma', station_zip: '54650', directory_visible: false },
  { user_id: 'user-noname', display_name: '', station_zip: '54601', directory_visible: true },
];

/* ---------- Office directory across the ZIP set ---------- */

// Office mates at 54603 and 54650 appear alongside 54601; the
// 90210 carrier does not; the hidden office mate does not; the
// unlisted and nameless do not. Sorted by display name.
const office = filterDirectory(PROFILES, { myUserId: ME, myStationZips: OFFICE });
assert.deepEqual(
  office.map((p) => p.userId),
  ['user-north', 'user-onalaska', 'user-south'],
  'office ZIP set shows every listed, named, not-hidden office mate and nobody else',
);

// Passing my ZIP as well as the set changes nothing.
assert.deepEqual(
  filterDirectory(PROFILES, { myUserId: ME, myStationZip: '54601', myStationZips: OFFICE }).map((p) => p.userId),
  office.map((p) => p.userId),
);

// Blocked in either direction still vanish inside the office set.
assert.deepEqual(
  filterDirectory(PROFILES, { myUserId: ME, myStationZips: OFFICE, blockedIds: new Set(['user-north']) }).map((p) => p.userId),
  ['user-onalaska', 'user-south'],
);
assert.deepEqual(
  filterDirectory(PROFILES, { myUserId: ME, myStationZips: OFFICE, blockedByIds: new Set(['user-onalaska']) }).map((p) => p.userId),
  ['user-north', 'user-south'],
);

/* ---------- Ungrouped equivalence ---------- */

// A set of one ZIP returns exactly what the old single-ZIP call
// returns for the same fixtures: an ungrouped station behaves
// exactly as today.
const singleZip = filterDirectory(PROFILES, { myUserId: ME, myStationZip: '54601' });
assert.deepEqual(
  filterDirectory(PROFILES, { myUserId: ME, myStationZips: ['54601'] }),
  singleZip,
  'set of one ZIP equals the myStationZip call',
);
assert.deepEqual(singleZip.map((p) => p.userId), ['user-south'], 'single ZIP sees only its own side');

// No ZIP at all, no directory.
assert.deepEqual(filterDirectory(PROFILES, { myUserId: ME, myStationZips: [] }), []);
assert.deepEqual(filterDirectory(PROFILES, { myUserId: ME }), []);

/* ---------- Normalizer + eligibility ---------- */

// hidden defaults false from every shape; snake_case reads true.
assert.equal(normalizeCarrierProfile({ user_id: ME }).hidden, false);
assert.equal(normalizeCarrierProfile({ user_id: ME, hidden: true }).hidden, true);
assert.equal(normalizeCarrierProfile({ user_id: ME, is_hidden: true }).hidden, true);
assert.equal(normalizeCarrierProfile({ user_id: ME, hidden: false, is_hidden: true }).hidden, false,
  'the hidden spelling wins over is_hidden when both are present');

// A hidden carrier is never directory-eligible, however listed.
assert.equal(
  isDirectoryEligible(normalizeCarrierProfile({ user_id: ME, display_name: 'Dana', station_zip: '54601', directory_visible: true, hidden: true })),
  false,
);
assert.equal(
  isDirectoryEligible(normalizeCarrierProfile({ user_id: ME, display_name: 'Dana', station_zip: '54601', directory_visible: true })),
  true,
);

// The setup blank carries the new defaults: listed by default,
// never hidden. (Existing saved answers are never rewritten by a
// default; this only greets a brand-new profile.)
const blank = blankSetupProfile();
assert.equal(blank.directoryVisible, true, 'blank setup profile is listed by default (tier 1)');
assert.equal(blank.hidden, false, 'blank setup profile is not hidden');

/* ---------- Peer-hidden check fails safe ---------- */

// No database in Node (and no migration yet in production): the
// check answers false, so no thread ever freezes on an error.
assert.equal(await getDirectPeerHidden(null, 'conv-1'), false);
assert.equal(await getDirectPeerHidden({ id: ME }, ''), false);
assert.equal(await getDirectPeerHidden({ id: ME }, 'conv-1'), false);

/* ---------- Migration source pins ---------- */

const migration = read('../supabase/migrations/20261227010000_add_station_groups_and_hide.sql');
for (const pin of [
  'CREATE TABLE IF NOT EXISTS station_groups',
  "('La Crosse', '54601')",
  "('La Crosse', '54603')",
  "('La Crosse', '54650')",
  'current_station_zips()',
  'ADD COLUMN IF NOT EXISTS hidden boolean NOT NULL DEFAULT false',
  'ALTER COLUMN directory_visible SET DEFAULT true',
  'is_carrier_hidden',
  'conversation_peer_hidden',
  'end_groups_when_hidden',
  'trg_profiles_end_groups_when_hidden',
  "conversations.kind = 'direct'",
  'station_zip IN (SELECT public.current_station_zips())',
]) {
  assert.ok(migration.includes(pin), `migration carries: ${pin}`);
}
// The roster policy and the directory policy both moved to the ZIP
// set (two occurrences of the IN clause: directory + roster), and
// both exclude hidden carriers.
assert.ok((migration.match(/current_station_zips\(\)\)/g) || []).length >= 2, 'both policies use the ZIP set');
assert.ok((migration.match(/hidden = false/g) || []).length >= 2, 'both policies exclude hidden carriers');
// Tier 2 is NOT in this build: no contacts table, no findability.
assert.ok(!migration.includes('carrier_contacts'), 'no tier 2 contacts table');
assert.ok(!migration.includes('zip_findable'), 'no tier 2 findability column');
// The directory default flip greets new rows only: the migration
// never rewrites a saved directory_visible answer.
assert.ok(!/UPDATE\s+carrier_profiles[\s\S]{0,200}directory_visible/i.test(migration),
  'migration never bulk-flips existing directory_visible answers');

/* ---------- Service source pins ---------- */

const service = read('../src/services/messagingService.js');
for (const pin of [
  'LEGACY_PROFILE_COLUMNS',
  'selectProfileRows',
  "from('station_groups')",
  'listMyOfficeZips',
  'myStationZips: officeZips',
  'getDirectPeerHidden',
  "rpc('conversation_peer_hidden'",
  'hidden: profile.hidden',
]) {
  assert.ok(service.includes(pin), `service carries: ${pin}`);
}

/* ---------- Screen wording pins ---------- */

const settings = read('../src/components/screens/SettingsScreen.jsx');
for (const pin of [
  'Hide me from all carriers',
  'Nobody can find you or text you: not your office, not by ZIP, not by request. App Help still works.',
  'While you are hidden, other carriers cannot find you or send you messages, including in threads you already have. You can turn this off any time.',
  'Text carriers at your office, and App Help',
  'List me in my office directory',
  'Carriers in your office can see your name and text you. On unless you turn it off.',
  'If your office has more than one ZIP, enter the ZIP of the side you work out of. You will see carriers from your whole office.',
  'Saved. You are listed in your office directory now.',
]) {
  assert.ok(settings.includes(pin), `Settings carries: ${pin}`);
}

const messages = read('../src/components/screens/MessagesScreen.jsx');
for (const pin of [
  'You are hidden. Other carriers cannot find or text you.',
  'This carrier is not receiving messages right now.',
  'You are hidden right now, so this thread is paused. Turn off Hide me in Settings to pick it back up.',
  'Your office',
  'ZIP {p.stationZip}',
  'Nobody else in your office has listed themselves yet. When they do, they will show up here, from every ZIP in your office.',
  'getDirectPeerHidden',
  'myProfile',
]) {
  assert.ok(messages.includes(pin), `Messages carries: ${pin}`);
}
// The directory card is suppressed while the carrier is hidden.
assert.ok(messages.includes('{!profile?.hidden && ('), 'directory card hides while hidden');

const setup = read('../src/components/screens/FirstLoginSetup.jsx');
assert.ok(
  setup.includes('If your office has more than one ZIP, enter the ZIP of the side you work out of. You will see carriers from your whole office.'),
  'setup ZIP hint carries the split-office line',
);

const whatsNew = read('../src/whatsNew.js');
assert.ok(whatsNew.includes("id: '2026.12.47'"), "What's New carries 2026.12.47");
assert.ok(whatsNew.includes('Hide me from all carriers'), "What's New names the Hide switch");

console.log('station-directory ok: office ZIP set, hide switch, migration + wording pins');
