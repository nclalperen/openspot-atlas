// Copies the publishable venue files into a web folder: node scripts/copy_data.mjs <from> <to>
// Only files named by the manifest are copied, so nothing from unpublished/ or raw/ can slip out.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const [from, to] = process.argv.slice(2);
if (!from || !to) {
  console.error('Usage: node copy_data.mjs <from> <to>');
  process.exit(2);
}
const manifests = existsSync(from) ? readdirSync(from).filter((f) => f.endsWith('.manifest.v1.json')) : [];
if (manifests.length === 0) {
  console.error(`No venue data in ${from}. Run the pipeline first:\n  python -m src.export --region istanbul --offline --out dist`);
  process.exit(1);
}
rmSync(to, { recursive: true, force: true });
mkdirSync(to, { recursive: true });
for (const file of manifests) {
  const manifest = JSON.parse(readFileSync(join(from, file), 'utf8'));
  const names = [file, `${manifest.region}.state.v1.json`, ...Object.values(manifest.files).map((f) => f.path)];
  for (const name of names) copyFileSync(join(from, name), join(to, name));
  console.log(`Copied ${names.length} files for ${manifest.region} to ${to}`);
}
