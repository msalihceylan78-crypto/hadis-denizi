import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, '../../kaynaklar hadis/site-verisi');
const DEST_ROOT = path.resolve(__dirname, '../public/data');

async function copyDir(src, dest) {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  let count = 0;
  for (const entry of entries) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      count += await copyDir(s, d);
    } else {
      await fs.copyFile(s, d);
      count++;
    }
  }
  return count;
}

await fs.mkdir(DEST_ROOT, { recursive: true });

await fs.copyFile(path.join(SRC_ROOT, 'manifest.json'), path.join(DEST_ROOT, 'manifest.json'));
await fs.copyFile(path.join(SRC_ROOT, 'arama-indeksi.json'), path.join(DEST_ROOT, 'arama-indeksi.json'));
const booksCount = await copyDir(path.join(SRC_ROOT, 'kitaplar'), path.join(DEST_ROOT, 'kitaplar'));
const graphCount = await copyDir(path.join(SRC_ROOT, 'ag'), path.join(DEST_ROOT, 'ag'));

console.log(`Synced Sahih Bukhari data -> public/data/ (manifest, arama-indeksi, ${booksCount} books, ${graphCount} graph files).`);
