import { browser, type Browser } from 'wxt/browser';

import { POPUP_RECONNECT_DELAY_MS } from '../../utils/config.ts';
import { logError } from '../../utils/log.ts';
import { isBackgroundMessage, PORT_NAME, type PopupMessage } from '../../utils/messages.ts';
import { markActionBusy, renderReport, renderUnsupported } from './render.ts';
import { setupSettings } from './settings.ts';

let port: Browser.runtime.Port | null = null;

const send = (message: PopupMessage) => port?.postMessage(message);

const hostOf = (url: string | undefined) => (url !== undefined && URL.canParse(url) ? new URL(url).hostname : '');

function connect(tabId: number, host: string): void {
  const current = browser.runtime.connect({ name: PORT_NAME });
  port = current;

  current.onMessage.addListener((message: unknown) => {
    if (!isBackgroundMessage(message)) return;
    if (message.type === 'report:update') renderReport(message.report);
    else renderUnsupported(message.reason, host);
  });

  current.onDisconnect.addListener(() => {
    port = null;
    setTimeout(() => connect(tabId, host), POPUP_RECONNECT_DELAY_MS);
  });

  send({ type: 'report:watch', tabId });
}

function listenForActions(tabId: number): void {
  const button = document.getElementById('state-action');
  button?.addEventListener('click', () => {
    if (button.dataset.action === 'retry') {
      markActionBusy('Retrying…');
      send({ type: 'lookup:retry' });
    } else if (button.dataset.action === 'reload') {
      markActionBusy('Reloading…');
      browser.tabs.reload(tabId).catch(logError);
    }
  });
}

async function start(): Promise<void> {
  setupSettings(send);
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) {
    renderUnsupported('restricted-url', '');
    return;
  }
  listenForActions(tab.id);
  connect(tab.id, hostOf(tab.url));
}

start().catch(logError);
