import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { press } from '../app/components/publication/press';
import { specimen } from '../app/components/publication/specimen';
import { checkJourney } from '../app/components/publication/journey';

async function print() {
  const path = process.argv[2];
  const manifest = path ? JSON.parse(await readFile(path, 'utf8')) : null;
  const journey = manifest ? checkJourney(manifest.journey ?? manifest) : specimen();
  const proof = manifest?.proof === 'path' || manifest?.proof === 'blank' ? manifest.proof : 'white';
  const font = await readFile('public/fonts/AkzidenzGrotesk-Regular.otf');
  const folder = 'output/pdf';
  await mkdir(folder, { recursive: true });
  for (const kind of ['pages', 'sheets'] as const) {
    const name = join(folder, `Rorrim-${journey.id}-${proof}-${kind}.pdf`);
    const bytes = await press(journey, kind, font, proof);
    await writeFile(name, bytes);
    console.log(name, bytes.length);
  }
}
print().catch(error => { console.error(error); process.exitCode = 1; });
