import { supabase } from '../lib/supabase';

/**
 * Private carrier day notes (Dana, Dec 18, 2026) — carrier_day_notes,
 * migration 20261218000000. RLS is owner-only; every query here is also
 * scoped to the signed-in user, so a policy mistake alone could not show
 * one carrier another carrier's notes.
 *
 * Until the migration is applied in Supabase the table does not exist.
 * That is reported as `notSetUp`, not thrown around as a crash and never
 * silently swallowed into "no notes" — a carrier must not think a note
 * saved when it did not.
 */

const TABLE = 'carrier_day_notes';

export function isNotesTableMissing(error) {
  if (!error) return false;
  const msg = String(error.message || '');
  return error.code === '42P01'
    || error.code === 'PGRST205'
    || /carrier_day_notes/.test(msg) && /(does not exist|schema cache|not find)/i.test(msg);
}

async function currentUserId() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('You are signed out, so notes cannot be loaded.');
  return user.id;
}

/** All of this carrier's notes, newest day first. { notes, notSetUp } */
export async function listDayNotes() {
  const userId = await currentUserId();
  const { data, error } = await supabase
    .from(TABLE)
    .select('id, route_id, route_label, date, tag, who, body, witnesses, created_at, updated_at')
    .eq('user_id', userId)
    .order('date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) {
    if (isNotesTableMissing(error)) return { notes: [], notSetUp: true };
    throw error;
  }
  return { notes: data || [], notSetUp: false };
}

function cleanPayload({ routeId, routeLabel, date, tag, who, body, witnesses }) {
  const text = String(body || '').trim();
  if (!text) throw new Error('Write what happened first.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) throw new Error('Pick the day this happened.');
  return {
    route_id: routeId || null,
    route_label: routeLabel ? String(routeLabel).trim() : null,
    date,
    tag: ['supervisor', 'customer', 'safety', 'route', 'other'].includes(tag) ? tag : 'other',
    who: who ? String(who).trim() : null,
    body: text,
    witnesses: witnesses ? String(witnesses).trim() : null,
  };
}

export async function createDayNote(input) {
  const userId = await currentUserId();
  const { data, error } = await supabase
    .from(TABLE)
    .insert([{ user_id: userId, ...cleanPayload(input) }])
    .select()
    .single();
  if (error) {
    if (isNotesTableMissing(error)) {
      throw new Error('Notes are not set up on the server yet, so this note was NOT saved. Keep your text and try again once notes are turned on.');
    }
    throw error;
  }
  return data;
}

export async function updateDayNote(id, input) {
  const userId = await currentUserId();
  // created_at / user_id are preserved by a DB trigger; never sent here.
  const { data, error } = await supabase
    .from(TABLE)
    .update(cleanPayload(input))
    .eq('id', id)
    .eq('user_id', userId)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteDayNote(id) {
  const userId = await currentUserId();
  const { error } = await supabase
    .from(TABLE)
    .delete()
    .eq('id', id)
    .eq('user_id', userId);
  if (error) throw error;
  return true;
}
