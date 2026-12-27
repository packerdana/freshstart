import { useEffect, useState } from 'react';
import { Lock, KeyRound } from 'lucide-react';
import Button from '../shared/Button';
import useAuthStore from '../../stores/authStore';
import { PASSWORD_RULE_HINT, passwordRuleError } from '../../utils/passwordRule.js';

export default function ResetPasswordScreen() {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const { updatePassword, signOut } = useAuthStore();
  const session = useAuthStore((s) => s.session);

  // The recovery session arrives a moment after the page opens (Supabase
  // processes the email link). Hold the form briefly until it lands so an
  // instant submit doesn't fail with "session missing".
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setWaited(true), 6000);
    return () => clearTimeout(t);
  }, []);
  const linkReady = !!session || waited;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!newPassword || !confirmPassword) {
      setError('Please fill in both fields');
      return;
    }

    const ruleError = passwordRuleError(newPassword);
    if (ruleError) {
      setError(ruleError);
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('The two passwords do not match');
      return;
    }

    setSaving(true);
    const { error: updateError } = await updatePassword(newPassword);
    setSaving(false);

    if (updateError) {
      setError(
        updateError.message ||
          'Could not set the new password. Your reset link may have expired — request a fresh one from the sign-in screen.'
      );
      return;
    }

    setDone(true);
  };

  const goToSignIn = async () => {
    // Clear the recovery session so he signs in fresh with the new password.
    try {
      await signOut();
    } catch {}
    try {
      window.location.href = '/';
    } catch {}
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-blue-100 flex flex-col">
      {/* TEST BUILD banner (per-route-model-test branch only) */}
      <div className="bg-red-700 text-white text-center text-xs font-semibold px-4 py-1.5">
        TEST VERSION — new prediction model. Same data as the live app.
      </div>

      <div className="flex-1 flex items-center justify-center px-4 py-8">
        <div className="w-full max-w-md">
          <div className="bg-white rounded-2xl shadow-xl p-8">
            <div className="text-center mb-8">
              <div className="inline-flex items-center justify-center w-16 h-16 bg-blue-600 rounded-full mb-4">
                <KeyRound className="text-white" size={32} />
              </div>
              <h1 className="text-3xl font-bold text-gray-900 mb-2">Set New Password</h1>
              <p className="text-gray-600">
                {done
                  ? 'Your password has been changed'
                  : 'Choose a new password for your RouteWise account'}
              </p>
            </div>

            {done ? (
              <div className="space-y-6">
                <div className="bg-green-50 border border-green-200 text-green-800 px-4 py-3 rounded-lg text-sm">
                  Done. Sign in with your new password to continue to RouteWise.
                </div>
                <Button type="button" className="w-full" onClick={goToSignIn}>
                  Go to sign in
                </Button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-6">
                {error && (
                  <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
                    {error}
                  </div>
                )}

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    New Password
                  </label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={20} />
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full pl-10 pr-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                      placeholder="••••••••"
                      disabled={saving}
                    />
                  </div>
                  <p className="text-xs text-gray-500 mt-1">{PASSWORD_RULE_HINT}</p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Confirm New Password
                  </label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={20} />
                    <input
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full pl-10 pr-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                      placeholder="••••••••"
                      disabled={saving}
                    />
                  </div>
                </div>

                {!linkReady && (
                  <p className="text-sm text-gray-600 text-center">
                    Opening your reset link…
                  </p>
                )}

                <Button type="submit" className="w-full" disabled={saving || !linkReady}>
                  {saving ? 'Saving...' : 'Set new password'}
                </Button>
              </form>
            )}
          </div>

          <p className="text-center text-gray-500 text-sm mt-6">
            RouteWise - Track your mail routes intelligently
          </p>
        </div>
      </div>
    </div>
  );
}
