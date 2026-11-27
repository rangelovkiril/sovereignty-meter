// Popup: find the active tab, open the port to the background, ask for that
// tab's report, and render whatever arrives (see utils/messages.ts).

import { browser, type Browser } from 'wxt/browser';

import { isBackgroundMessage, PORT_NAME, type PopupMessage } from '../../utils/messages.ts';
import { renderReport, renderUnsupported } from './render.ts';

const RECONNECT_DELAY_MS = 500;

function send(port: Browser.runtime.Port, message: PopupMessage): void {
  port.postMessage(message);
}

function connect(tabId: number): void {
  const port = browser.runtime.connect({ name: PORT_NAME });

  port.onMessage.addListener((message: unknown) => {
    if (!isBackgroundMessage(message)) return;
    if (message.type === 'report:update') renderReport(message.report);
    else renderUnsupported(message.reason);
  });

  // Chrome stopped the service worker (or it restarted): connect again. The
  // next connect wakes it up. When the popup itself closes, this code is gone.
  port.onDisconnect.addListener(() => {
    setTimeout(() => connect(tabId), RECONNECT_DELAY_MS);
  });

  send(port, { type: 'report:watch', tabId });
}

async function start(): Promise<void> {
  // The tab's id needs no `tabs` permission.
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) {
    renderUnsupported('restricted-url');
    return;
  }
  connect(tab.id);
}

start().catch((error: unknown) => console.error('Sovereignty Meter:', error));
