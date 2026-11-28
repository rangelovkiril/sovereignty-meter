// The settings view behind the gear: region and clearing the cache. The
// region is written to storage.sync; the background notices the change and
// sends a recalculated report over the port (no message of our own needed).

import type { PopupMessage } from '../../utils/messages.ts';
import { isRegion } from '../../utils/settings.ts';
import { getSettings, saveRegion } from '../../utils/settings-store.ts';

function logError(error: unknown): void {
  console.error('Sovereignty Meter:', error);
}

export function setupSettings(send: (message: PopupMessage) => void): void {
  const gear = document.getElementById('settings');
  const view = document.getElementById('settings-view');
  const clear = document.getElementById('clear-cache');
  const radios = document.querySelectorAll<HTMLInputElement>('input[name="region"]');
  if (gear === null || view === null || !(clear instanceof HTMLButtonElement)) return;

  gear.addEventListener('click', () => {
    const open = view.hidden !== false; // opening: it was hidden ("until-found" counts too)
    view.hidden = !open;
    document.body.classList.toggle('settings-open', open);
    gear.setAttribute('aria-expanded', String(open));
    if (!open) return;

    clear.disabled = false;
    clear.textContent = 'Clear cached lookups';
    getSettings()
      .then((settings) => {
        for (const radio of radios) radio.checked = radio.value === settings.region;
      })
      .catch(logError);
  });

  for (const radio of radios) {
    radio.addEventListener('change', () => {
      if (radio.checked && isRegion(radio.value)) saveRegion(radio.value).catch(logError);
    });
  }

  clear.addEventListener('click', () => {
    send({ type: 'cache:clear' });
    clear.disabled = true;
    clear.textContent = 'Cleared — looking everything up again';
  });
}
