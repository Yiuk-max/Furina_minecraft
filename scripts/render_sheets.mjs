// CLI adapter for the browser's millimetre layout and print formats.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeSheet, toSVG, toPDF } from '../src/sheetOutput.js';

import { accentPieces } from '../src/reliefLayers.js';

const input = JSON.parse(readFileSync(0,'utf8'));
if (process.argv[2] === '--accents') {
  writeFileSync(1, JSON.stringify(accentPieces(input.bases, input.minPixels, input.eye)));
  process.exit(0);
}
const { mains, patches, scale } = input;
const output = process.argv[2];
const names = {
  combined:'KT_PrintReady_Combined_SingleSheet', main:'KT_PrintReady_Sheet1_Main',
  outer:'KT_PrintReady_Sheet2_Relief', cad:'KT_Reference_CAD_DieCut',
};
const report = {};
for (const [mode,name] of Object.entries(names)) {
  const sheet = makeSheet(mains,patches,scale,mode);
  if (!sheet) continue;
  writeFileSync(join(output,name+'.svg'), toSVG(sheet));
  writeFileSync(join(output,name+'.pdf'), toPDF(sheet));
  const {width,height,count,holes,placements} = sheet;
  report[mode] = {name,width,height,count,holes,placements};
}
process.stdout.write(JSON.stringify(report));
