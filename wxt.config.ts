import { defineConfig } from 'wxt';

// https://wxt.dev/api/config.html
export default defineConfig({
  // No auto-imports: every module imports what it uses.
  imports: false,

  // The Firefox sources zip skips dotfiles by default; AMO reviewers need
  // .node-version to rebuild with the same Node. includeSources *replaces*
  // WXT's default ["**/*"], so that has to be listed too (WXT's excludes —
  // node_modules, tests, .output — still apply).
  zip: {
    includeSources: ['**/*', '.node-version'],
  },

  // A function so Firefox-only keys stay out of the Chrome manifest.
  manifest: ({ browser }) => ({
    name: 'Sovereignty Meter',
    description:
      'Shows under whose jurisdiction the infrastructure serving the current page is.',
    permissions: ['webRequest', 'storage'],
    // WXT moves this into `permissions` for Manifest V2 (Firefox).
    host_permissions: ['<all_urls>'],
    ...(browser === 'firefox' && {
      browser_specific_settings: {
        gecko: {
          id: 'sovereignty-meter@rangelov.dev',
          // First version with built-in data collection consent.
          strict_min_version: '140.0',
          // Server IPs of visited pages are sent to RIPEstat.
          data_collection_permissions: {
            required: ['browsingActivity'],
          },
        },
      },
    }),
  }),
});
