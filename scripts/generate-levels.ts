import fs from 'node:fs';
import path from 'node:path';
import { generateMany, isSolvableDiscrete, makeTutorialLevels } from '../src/gen/generator';

const tutorials = makeTutorialLevels();
const generated = generateMany(100, 6);
const all = [...tutorials, ...generated];
all.forEach((l, i) => {
  l.index = i + 1;
  l.id = l.tutorial ? `T${l.index}` : `L${l.index}`;
});

let pass = 0;
for (const l of all) {
  if (isSolvableDiscrete(l)) pass++;
}

const outDir = path.resolve('configs/levels');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'mainline.json'), JSON.stringify(all, null, 2));
console.log(`Wrote ${all.length} levels, discrete-solvable ${pass}/${all.length}`);
