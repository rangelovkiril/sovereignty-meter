import { defineConfig } from 'wxt';

const TOOLBAR_ICON = { 16: 'icon/16.png', 32: 'icon/32.png' };

export default defineConfig({
  imports: false,

  zip: {
    includeSources: ['**/*', '.node-version'], // replaces WXT's default, which skips dotfiles
  },

  manifest: ({ browser, manifestVersion }) => ({
    name: 'Sovereignty Meter',
    description: 'Shows under whose jurisdiction the infrastructure serving the current page is.',
    permissions: ['webRequest', 'storage'],
    host_permissions: ['<all_urls>'],
    // WXT does not translate MV3 `action` into MV2 `browser_action`.
    ...(manifestVersion === 3
      ? { action: { default_icon: TOOLBAR_ICON } }
      : { browser_action: { default_icon: TOOLBAR_ICON } }),
    ...(browser === 'chrome' && { minimum_chrome_version: '122' }),
    ...(browser === 'firefox' && {
      browser_specific_settings: {
        gecko: {
          id: 'sovereignty-meter@rangelov.dev',
          strict_min_version: '140.0',
          data_collection_permissions: { required: ['browsingActivity'] },
        },
      },
    }),
  }),
});
