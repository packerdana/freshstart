import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { sentryVitePlugin } from '@sentry/vite-plugin';
import { execSync } from 'node:child_process';

// https://vitejs.dev/config/
export default defineConfig(() => {
  const sentryAuthToken = process.env.SENTRY_AUTH_TOKEN;
  const sentryOrg = process.env.SENTRY_ORG;
  const sentryProject = process.env.SENTRY_PROJECT;

  const sentryEnabled = !!(sentryAuthToken && sentryOrg && sentryProject);

  // Automatic build stamp (Settings > About). Only these four non-secret
  // values reach the client: short SHA, Vercel environment, git branch,
  // and when this build ran. Never spread process.env into define.
  const git = (cmd: string) => {
    try { return execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
    catch { return ''; }
  };
  const appVersion = (
    process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.GITHUB_SHA ||
    process.env.COMMIT_SHA ||
    git('git rev-parse HEAD') ||
    'dev'
  ).slice(0, 7);
  const buildEnv = process.env.VERCEL_ENV || '';
  const buildRef = process.env.VERCEL_GIT_COMMIT_REF || git('git branch --show-current');
  const buildTime = new Date().toISOString();

  return {
    plugins: [
      react(),
      ...(sentryEnabled
        ? [
            sentryVitePlugin({
              org: sentryOrg,
              project: sentryProject,
              authToken: sentryAuthToken,

              // These defaults work well on Vercel builds.
              sourcemaps: {
                assets: './dist/**',
              },
            }),
          ]
        : []),
    ],

    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
      __BUILD_ENV__: JSON.stringify(buildEnv),
      __BUILD_REF__: JSON.stringify(buildRef),
      __BUILD_TIME__: JSON.stringify(buildTime),
    },

    build: {
      // Required for readable stack traces in Sentry.
      sourcemap: true,
    },

    optimizeDeps: {
      exclude: ['lucide-react'],
    },
  };
});
