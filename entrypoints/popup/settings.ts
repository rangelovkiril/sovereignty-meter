import { logError } from '#/utils/log.ts';
import type { PopupMessage } from '#/utils/messages.ts';
import { isRegion } from '#/utils/settings/settings.ts';
import { getSettings, saveRegion } from '#/utils/settings/settings-store.ts';
import { byId } from './dom.ts';

export function setupSettings(send: (message: PopupMessage) => void): void {
  const gear = byId('settings');
  const view = byId('settings-view');
  const clear = byId('clear-cache');
  const radios = [...document.querySelectorAll<HTMLInputElement>('input[name="region"]')];
  if (!(clear instanceof HTMLButtonElement)) return;

  gear.addEventListener('click', () => {
    const open = view.hidden !== false;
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
