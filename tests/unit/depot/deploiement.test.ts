import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

// Le manifeste de deploiement (.analysegit/deploy.yml) doit rester d'accord avec le depot : memes versions que
// la CI, scripts qui existent, routeur local qui existe, aucun secret ecrit. Lecture textuelle, sans dependance.

const racine = join(__dirname, '../../..');
const manifeste = readFileSync(join(racine, '.analysegit/deploy.yml'), 'utf8');
const lignes = manifeste.split('\n').filter(l => !l.trim().startsWith('#'));
const ci = readFileSync(join(racine, '.github/workflows/ci.yml'), 'utf8');
const paquet = JSON.parse(readFileSync(join(racine, 'package.json'), 'utf8')) as { scripts: Record<string, string> };

describe('manifeste de deploiement', () => {
  it('est en version 1 et donne un app.run', () => {
    expect(lignes).toContain('version: 1');
    expect(lignes.some(l => /^ {2}run: \S/.test(l))).toBe(true);
  });

  it('prend la meme version de Node que la CI', () => {
    const ciNode = /node-version:\s*(\d+)/.exec(ci)?.[1];
    expect(ciNode).toBeDefined();
    expect(lignes).toContain(`  node: "${ciNode}"`);
  });

  it('ne construit que des scripts de package.json', () => {
    const cmds = lignes.filter(l => /^ {4}- npm /.test(l)).map(l => l.trim().slice(2));
    expect(cmds.length).toBeGreaterThan(0);
    for (const c of cmds) {
      const run = /^npm run (\S+)$/.exec(c)?.[1];
      if (run !== undefined) expect(paquet.scripts[run], c).toBeDefined();
      else expect(c).toBe('npm ci');
    }
  });

  it('lance le routeur local que livre le site, depuis la source', () => {
    const run = lignes.find(l => /^ {2}run:/.test(l)) ?? '';
    expect(run).toContain('data/inc/serveur-local.php');
    expect(existsSync(join(racine, 'outils/site-php/data/inc/serveur-local.php'))).toBe(true);
  });

  it('ne contient aucun secret', () => {
    expect(manifeste).not.toMatch(/(password|passwd|secret|token|smtp)\s*:\s*(?!false\b)\S/i);
  });
});
