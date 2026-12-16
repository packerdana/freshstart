import { useState } from 'react';
import { Mail, Lock, LogIn } from 'lucide-react';
import Input from '../shared/Input';
import Button from '../shared/Button';
import useAuthStore from '../../stores/authStore';

export default function LoginScreen({ onSwitchToSignup }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const { signIn, loading, hardResetAuth, resetPassword } = useAuthStore();

  // Forgot-password view: 'login' | 'forgot' | 'sent'
  const [view, setView] = useState('login');
  const [resetEmail, setResetEmail] = useState('');
  const [resetError, setResetError] = useState('');
  const [resetSending, setResetSending] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!email || !password) {
      setError('Please fill in all fields');
      return;
    }

    const { error: signInError } = await signIn(email, password);

    if (signInError) {
      setError(signInError.message || 'Failed to sign in. Please check your credentials.');
    }
  };

  const openForgot = () => {
    setResetError('');
    // Prefill with whatever is already typed in the login form.
    setResetEmail(email || '');
    setView('forgot');
  };

  const handleResetSubmit = async (e) => {
    e.preventDefault();
    setResetError('');

    if (!resetEmail) {
      setResetError('Please enter your email address');
      return;
    }

    setResetSending(true);
    const { error: resetErr } = await resetPassword(resetEmail);
    setResetSending(false);

    if (resetErr) {
      setResetError(resetErr.message || 'Could not send the reset email. Please try again.');
      return;
    }

    setView('sent');
  };

  if (view === 'forgot' || view === 'sent') {
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 to-blue-100 flex items-center justify-center px-4">
        <div className="w-full max-w-md">
          <div className="bg-white rounded-2xl shadow-xl p-8">
            <div className="text-center mb-8">
              <div className="inline-flex items-center justify-center w-16 h-16 bg-blue-600 rounded-full mb-4">
                <Mail className="text-white" size={32} />
              </div>
              <h1 className="text-3xl font-bold text-gray-900 mb-2">Reset Password</h1>
              <p className="text-gray-600">
                {view === 'sent'
                  ? 'Your reset link is on its way'
                  : 'Enter your email and we will send you a reset link'}
              </p>
            </div>

            {view === 'sent' ? (
              <div className="space-y-6">
                <div className="bg-green-50 border border-green-200 text-green-800 px-4 py-3 rounded-lg text-sm">
                  Check your inbox for the reset link. Tap it on this phone and
                  you will be brought back here to set a new password.
                </div>
                <p className="text-sm text-gray-600 text-center">
                  No email after a few minutes? Check your spam folder, then
                  try sending it again.
                </p>
                <Button
                  type="button"
                  className="w-full"
                  onClick={() => setView('forgot')}
                >
                  Send it again
                </Button>
              </div>
            ) : (
              <form onSubmit={handleResetSubmit} className="space-y-6">
                {resetError && (
                  <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
                    {resetError}
                  </div>
                )}

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={20} />
                    <input
                      type="email"
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      className="w-full pl-10 pr-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                      placeholder="you@example.com"
                      disabled={resetSending}
                    />
                  </div>
                </div>

                <Button
                  type="submit"
                  className="w-full"
                  disabled={resetSending}
                >
                  {resetSending ? 'Sending...' : 'Send reset email'}
                </Button>
              </form>
            )}

            <div className="mt-6 text-center">
              <button
                type="button"
                onClick={() => setView('login')}
                className="text-blue-600 font-semibold hover:text-blue-700 transition-colors"
              >
                Back to sign in
              </button>
            </div>
          </div>

          <p className="text-center text-gray-500 text-sm mt-6">
            RouteWise - Track your mail routes intelligently
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-blue-100 flex items-center justify-center px-4">
      <div className="w-full max-w-md">
        <div className="bg-white rounded-2xl shadow-xl p-8">
          <div className="text-center mb-8">
            <div className="inline-flex items-center justify-center w-16 h-16 bg-blue-600 rounded-full mb-4">
              <LogIn className="text-white" size={32} />
            </div>
            <h1 className="text-3xl font-bold text-gray-900 mb-2">Welcome Back</h1>
            <p className="text-gray-600">Sign in to continue to RouteWise</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-6">
            {error && (
              <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
                {error}
                <div className="mt-3">
                  <button
                    type="button"
                    className="text-red-700 underline text-sm font-semibold"
                    onClick={() => {
                      try {
                        hardResetAuth?.();
                      } catch {}
                    }}
                    disabled={loading}
                  >
                    Reset login
                  </button>
                </div>
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Email Address
              </label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={20} />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pl-10 pr-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                  placeholder="you@example.com"
                  disabled={loading}
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Password
              </label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={20} />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-10 pr-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                  placeholder="••••••••"
                  disabled={loading}
                />
              </div>
            </div>

            <Button
              type="submit"
              className="w-full"
              disabled={loading}
            >
              {loading ? 'Signing in...' : 'Sign In'}
            </Button>

            <div className="text-center">
              <button
                type="button"
                onClick={openForgot}
                className="text-blue-600 font-semibold hover:text-blue-700 transition-colors text-sm"
                disabled={loading}
              >
                Forgot password?
              </button>
            </div>
          </form>

          <div className="mt-6 text-center">
            <p className="text-gray-600">
              Don't have an account?{' '}
              <button
                type="button"
                onClick={onSwitchToSignup}
                className="text-blue-600 font-semibold hover:text-blue-700 transition-colors"
                disabled={loading}
              >
                Sign up
              </button>
            </p>
          </div>
        </div>

        <p className="text-center text-gray-500 text-sm mt-6">
          RouteWise - Track your mail routes intelligently
        </p>
      </div>
    </div>
  );
}
