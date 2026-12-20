import { parseUploadedAsset, buildKtPackJson } from './skinData.js';
import { api } from './api.js';

export async function prepareSkin(file) {
  if (!file || file.size > 5 * 1024 * 1024) throw new Error('请选择不超过 5 MB 的皮肤或交付包');
  const project = await parseUploadedAsset(file);
  project.reliefDepth ??= 'standard';
  project.outerMode ??= 'relief';
  project.pxCm = Math.abs(project.pxCm - 1) < 0.25 ? 1 : 1.5;
  const pack = JSON.parse(buildKtPackJson(project, project.skinCanvas));
  const { KTBoardScene } = await import('./ktBoardScene.js');
  const scene = new KTBoardScene(document.createElement('canvas'), project.skinCanvas, {
    ...project,
    quality: 'eco',
    transparent: true,
  });
  let views;
  try {
    views = scene.captureViews();
  } finally {
    scene.dispose();
    scene.renderer.forceContextLoss();
  }
  return { pack, views };
}

export function saveSkin({ pack, views }, name, { id, isDefault } = {}) {
  const data = { pack: { ...pack, projectName: name.trim() }, views };
  if (isDefault !== undefined) data.isDefault = isDefault;
  if (id) return api('/skins/' + id, 'PUT', data);
  return api('/skins', 'POST', { ...data, isDefault: !!isDefault });
}

export async function uploadSkin(file) {
  const prepared = await prepareSkin(file);
  return saveSkin(prepared, prepared.pack.projectName);
}

export async function openSkin(id, isDefault = false) {
  const { pack } = await api((isDefault ? '/defaults/' : '/skins/') + encodeURIComponent(id));
  return parseUploadedAsset(new File([JSON.stringify(pack)], 'project.ktpack.json'));
}

export async function openSharedSkin(token) {
  const { pack } = await api('/shared/' + encodeURIComponent(token) + '/studio');
  return parseUploadedAsset(new File([JSON.stringify(pack)], 'shared.ktpack.json'));
}
