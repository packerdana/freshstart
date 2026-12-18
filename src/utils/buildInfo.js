// Automatic build stamp, injected at build time in vite.config.ts.
// Dana, Dec 18, 2026: when a tester says something is not fixed, the
// first question is "what version are you on?" Nothing here is hand typed:
// environment comes from Vercel (with the hostname as a fallback if the
// system env vars are not exposed), the time is when the build ran, and
// the short SHA is the commit that was built.

export function deriveEnvironment({ vercelEnv = '', ref = '', hostname = '' } = {}) {
  const env = String(vercelEnv || '').toLowerCase();
  const branch = String(ref || '');
  const host = String(hostname || '').toLowerCase();

  if (env === 'preview' || env === 'development') return env === 'preview' ? 'Test' : 'Local';
  if (env === 'production') return 'Main';
  if (branch === 'per-route-model-test' && host && host !== 'localhost' && host !== '127.0.0.1') return 'Test';

  // Fallback when Vercel system env vars are not exposed to the build:
  // preview hosts carry the branch (-git-<branch>-), production does not.
  if (host.includes('-git-')) return 'Test';
  if (host.endsWith('.vercel.app')) return 'Main';
  return 'Local';
}

export function formatBuildTime(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return 'build time unknown';
  // Viewer's local timezone: a carrier reads this against their own clock.
  return new Intl.DateTimeFormat('en-US', {
    month: 'short', day: 'numeric', year: 'numeric',
    hour: 'numeric', minute: '2-digit',
  }).format(d);
}

export function buildStamp({ vercelEnv, ref, hostname, buildTime, sha } = {}) {
  const where = deriveEnvironment({ vercelEnv, ref, hostname });
  const parts = [`RouteWise ${where}`, formatBuildTime(buildTime)];
  const short = String(sha || '').trim();
  if (short && short !== 'dev') parts.push(short);
  return parts.join(' · ');
}

export function currentBuildStamp() {
  return buildStamp({
    vercelEnv: typeof __BUILD_ENV__ !== 'undefined' ? __BUILD_ENV__ : '',
    ref: typeof __BUILD_REF__ !== 'undefined' ? __BUILD_REF__ : '',
    hostname: typeof window !== 'undefined' ? window.location.hostname : '',
    buildTime: typeof __BUILD_TIME__ !== 'undefined' ? __BUILD_TIME__ : '',
    sha: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '',
  });
}
