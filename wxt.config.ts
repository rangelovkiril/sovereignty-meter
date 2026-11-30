import { defineConfig } from 'wxt';

const TOOLBAR_ICON = { 16: 'icon/16.png', 32: 'icon/32.png' };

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
  manifest: ({ browser, manifestVersion }) => ({
    name: 'Sovereignty Meter',
    description:
      'Shows under whose jurisdiction the infrastructure serving the current page is.',
    permissions: ['webRequest', 'storage'],
    // WXT moves this into `permissions` for Manifest V2 (Firefox).
    host_permissions: ['<all_urls>'],
    // Toolbar icon, set explicitly. The key differs: `action` in MV3 (Chrome),
    // `browser_action` in MV2 (Firefox); WXT does not translate it.
    // public/icon/*.png are picked up as the extension's `icons` on their own.
    ...(manifestVersion === 3
      ? { action: { default_icon: TOOLBAR_ICON } }
      : { browser_action: { default_icon: TOOLBAR_ICON } }),
    // Iterator helpers and the new Set methods arrived in Chrome 122.
    ...(browser === 'chrome' && { minimum_chrome_version: '122' }),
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
