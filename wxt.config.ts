import { defineConfig } from 'wxt';

const TOOLBAR_ICON = { 16: 'icon/16.png', 32: 'icon/32.png' };

export default defineConfig({
  imports: false,

  zip: {
    // includeSources replaces WXT's default ["**/*"]; .node-version is a dotfile.
    includeSources: ['**/*', '.node-version'],
  },

  manifest: ({ browser, manifestVersion }) => ({
    name: 'Sovereignty Meter',
    description: 'Shows under whose jurisdiction the infrastructure serving the current page is.',
    permissions: ['webRequest', 'storage'],
    host_permissions: ['<all_urls>'], // WXT moves it into `permissions` for MV2
    // WXT doesn't translate between MV3 `action` and MV2 `browser_action`.
    ...(manifestVersion === 3
      ? { action: { default_icon: TOOLBAR_ICON } }
      : { browser_action: { default_icon: TOOLBAR_ICON } }),
    ...(browser === 'chrome' && { minimum_chrome_version: '122' }), // iterator helpers, Set methods
    ...(browser === 'firefox' && {
      browser_specific_settings: {
        gecko: {
          id: 'sovereignty-meter@rangelov.dev',
          strict_min_version: '140.0', // built-in data collection consent
          data_collection_permissions: { required: ['browsingActivity'] }, // server IPs go to RIPEstat
        },
      },
    }),
  }),
});
