// Popup: find the active tab, open the port to the background, ask for that
// tab's report, and render whatever arrives (see utils/messages.ts).

import { browser, type Browser } from 'wxt/browser';

import { POPUP_RECONNECT_DELAY_MS } from '../../utils/config.ts';
import { isBackgroundMessage, PORT_NAME, type PopupMessage } from '../../utils/messages.ts';
import { markActionBusy, renderReport, renderUnsupported } from './render.ts';
import { setupSettings } from './settings.ts';


/** The open port; replaced when we reconnect. */
let port: Browser.runtime.Port | null = null;

function send(message: PopupMessage): void {
  port?.postMessage(message);
}

/** The tab's host, if the browser shows us its URL (it doesn't on browser pages). */
function hostOf(url: string | undefined): string {
  if (url === undefined) return '';
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

function connect(tabId: number, host: string): void {
  const current = browser.runtime.connect({ name: PORT_NAME });
  port = current;

  current.onMessage.addListener((message: unknown) => {
    if (!isBackgroundMessage(message)) return;
    if (message.type === 'report:update') renderReport(message.report);
    else renderUnsupported(message.reason, host);
  });

  // Chrome stopped the service worker (or it restarted): connect again. The
  // next connect wakes it up. When the popup itself closes, this code is gone.
  current.onDisconnect.addListener(() => {
    port = null;
    setTimeout(() => connect(tabId, host), POPUP_RECONNECT_DELAY_MS);
  });

  send({ type: 'report:watch', tabId });
}

function listenForActions(tabId: number): void {
  const button = document.getElementById('state-action');
  button?.addEventListener('click', () => {
    const action = button.dataset.action; // set by render.ts
    if (action === 'retry') {
      // Fresh answers arrive as report updates and re-render the popup.
      markActionBusy('Retrying…');
      send({ type: 'lookup:retry' });
    } else if (action === 'reload') {
      // The new page's report arrives over the port by itself.
      markActionBusy('Reloading…');
      browser.tabs.reload(tabId).catch((error: unknown) => console.error('Sovereignty Meter:', error));
    }
  });
}

async function start(): Promise<void> {
  setupSettings(send); // available on every page, browser pages included
  // The tab's id needs no `tabs` permission; its url only shows on pages our
  // host permission covers.
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) {
    renderUnsupported('restricted-url', '');
    return;
  }
  listenForActions(tab.id);
  connect(tab.id, hostOf(tab.url));
}

start().catch((error: unknown) => console.error('Sovereignty Meter:', error));
