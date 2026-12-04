import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export class Store {
  constructor(dir, file) {
    mkdirSync(dir, { recursive: true });
    this.path = join(dir, file);
    try {
      this.items = new Map(JSON.parse(readFileSync(this.path, 'utf8')).map((r) => [r.id, r]));
    } catch (e) {
      if (e.code !== 'ENOENT') throw e; // fichier corrompu : ne pas l'écraser en silence
      this.items = new Map();
    }
  }

  save() {
    writeFileSync(this.path + '.tmp', JSON.stringify([...this.items.values()]), { mode: 0o600 });
    renameSync(this.path + '.tmp', this.path);
  }
}
