/*
  # App Help: carrier can clear their own help thread
  (TEST BUILD — branch: per-route-model-test)

  Additive only. One new policy; no table, column, or existing
  policy is changed.

  Design recommendation, Dana approved Dec 23, 2026: App Help
  messages otherwise never disappear, and a carrier who pastes
  something personal into their help thread should be able to
  remove it without deleting their account. The app's "Clear this
  thread" control (App Help thread only) deletes through this
  policy.

  Scope, deliberately narrow:
  - DELETE on messages only where the parent conversation is
    kind 'help' AND participant_one is the caller. A help thread
    has exactly one carrier participant, so this can only ever
    match the caller's own help thread.
  - Every message in that thread goes, the carrier's and
    RouteWise Support's alike: it is the carrier's private thread.
  - Direct carrier-to-carrier threads are NOT covered: no delete
    policy exists for them, so a direct thread's messages still
    cannot be deleted by either party.
  - The conversation row itself stays (empty thread, ready for
    the next question); only its messages are deleted.

  NOTE: this migration ships with the build but is applied to the
  database separately at push time, the same as
  20261223000000_add_messaging.sql was. Until it is applied, the
  app's clear control fails safe (the delete is refused and the
  screen says so).
*/

CREATE POLICY "Carriers can clear own App Help thread"
  ON messages FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM conversations
      WHERE conversations.id = messages.conversation_id
      AND conversations.kind = 'help'
      AND conversations.participant_one = auth.uid()
    )
  );
