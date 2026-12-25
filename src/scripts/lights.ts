import { loadLightItemsClient, loadLightsClient } from '../lib/lights';
import { initLightsCalc } from './lights-calc';
import { initLightsExport } from './lights-export';
import { $ } from './list-ui';

export async function initLights(): Promise<void> {
  const cfg = $('l-config');
  const version = cfg.dataset.version ?? '';
  const itemsVersion = cfg.dataset.itemsVersion ?? '';
  const initialParams = new URLSearchParams(location.search);

  const [seriesRes, itemsRes] = await Promise.all([
    loadLightsClient(version),
    loadLightItemsClient(itemsVersion),
  ]);
  const errors = [seriesRes.error, itemsRes.error].filter(Boolean);
  if (errors.length > 0) {
    const el = $('l-error');
    el.textContent = errors.join(' / ');
    el.classList.remove('hidden');
  }

  const calc = initLightsCalc({
    seriesList: seriesRes.lights,
    rawItems: itemsRes.items,
    initialParams,
  });
  initLightsExport(calc);
  calc.setActive(true);

  if (initialParams.has('mode')) {
    const p = new URLSearchParams(location.search);
    p.delete('mode');
    const qs = p.toString();
    history.replaceState(null, '', qs ? `${location.pathname}?${qs}` : location.pathname);
  }
}
