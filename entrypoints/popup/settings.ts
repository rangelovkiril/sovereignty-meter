// The view behind the gear. The region goes to storage.sync; the background
// sees the change and sends a recalculated report over the port.

import { logError } from '../../utils/log.ts';
import type { PopupMessage } from '../../utils/messages.ts';
import { isRegion } from '../../utils/settings.ts';
import { getSettings, saveRegion } from '../../utils/settings-store.ts';

export function setupSettings(send: (message: PopupMessage) => void): void {
  const gear = document.getElementById('settings');
  const view = document.getElementById('settings-view');
  const clear = document.getElementById('clear-cache');
  const radios = [...document.querySelectorAll<HTMLInputElement>('input[name="region"]')];
  if (gear === null || view === null || !(clear instanceof HTMLButtonElement)) return;

  gear.addEventListener('click', () => {
    const open = view.hidden !== false; // `hidden` may also be "until-found"
    view.hidden = !open;
    document.body.classList.toggle('settings-open', open);
    gear.setAttribute('aria-expanded', String(open));
    if (!open) return;

    clear.disabled = false;
    clear.textContent = 'Clear cached lookups';
    getSettings()
      .then(({ region }) => radios.forEach((radio) => (radio.checked = radio.value === region)))
      .catch(logError);
  });

  radios.forEach((radio) =>
    radio.addEventListener('change', () => {
      if (radio.checked && isRegion(radio.value)) saveRegion(radio.value).catch(logError);
    }),
  );

  clear.addEventListener('click', () => {
    send({ type: 'cache:clear' });
    clear.disabled = true;
    clear.textContent = 'Cleared — looking everything up again';
  });
}
