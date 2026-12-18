import manifest from '../server/presets.json';

// Keep the static preview usable when running Vite without the API.
export const presets = manifest.map(({ key, name, tone }) => ({
  isDefault: true,
  key,
  name,
  tone,
  model: key === '00' ? 'alex' : 'steve',
  source: key === '00' ? '/skin.png' : '/skins/' + key + '.png',
  cover: key === '00' ? '/moon-0.png' : '/skins/' + key + '-cover.png',
}));
