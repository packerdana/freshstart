// The ONE password rule (checklist items 12 and 18, Dec 27, 2026).
// Sign-up used to demand 6 characters while reset demanded 8, so a
// password set at sign-up could fail the reset screen's own rule.
// The stricter rule wins everywhere a password is SET: sign-up,
// reset, and the change-password form on Privacy & Security all run
// through here, so a password accepted in one place passes in all.
// Sign-in never checks length: an older password still signs in.

export const MIN_PASSWORD_LENGTH = 8;

export const PASSWORD_RULE_HINT = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;

/** Error text when a candidate password breaks the rule, else null. */
export function passwordRuleError(password) {
  if (!password || password.length < MIN_PASSWORD_LENGTH) {
    return `Please use at least ${MIN_PASSWORD_LENGTH} characters for your password.`;
  }
  return null;
}
