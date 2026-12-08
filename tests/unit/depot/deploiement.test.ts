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

/** Les cles de premier niveau, chacune avec ses cles du niveau suivant (deux espaces). */
function clesParSection(): Map<string, string[]> {
  const sections = new Map<string, string[]>();
  let courante: string[] = [];
  for (const l of lignes) {
    const haut = /^([\w-]+):/.exec(l)?.[1];
    if (haut !== undefined) sections.set(haut, (courante = []));
    else {
      const sous = /^ {2}([\w-]+):/.exec(l)?.[1];
      if (sous !== undefined) courante.push(sous);
    }
  }
  return sections;
}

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

  // Le schema d'analyseGit (DeployManifest, objets stricts) refuse toute cle qu'il ne connait pas : un manifeste
  // refuse ne se deploie pas du tout. On n'en garde ici que la forme stable, le validateur d'analyseGit fait foi.
  it('n\'emploie que les cles du schema d\'analyseGit', () => {
    const sections = clesParSection();
    expect([...sections.keys()].filter(c => !['version', 'base', 'ci', 'components', 'app', 'params'].includes(c))).toEqual([]);
    const app = ['dir', 'build', 'migrate', 'run', 'port', 'health', 'static', 'compose', 'artifact', 'domain'];
    expect((sections.get('app') ?? []).filter(c => !app.includes(c))).toEqual([]);
  });

  it('ne demande que des composants du catalogue, une version ou { version, extensions }', () => {
    expect((clesParSection().get('components') ?? []).filter(c => !['node', 'php'].includes(c))).toEqual([]);
    const debut = lignes.indexOf('components:');
    const fin = lignes.findIndex((l, i) => i > debut && /^\S/.test(l));
    const sousCles = lignes.slice(debut + 1, fin).map(l => /^ {4}([\w-]+):/.exec(l)?.[1]).filter(c => c !== undefined);
    expect(sousCles.filter(c => !['version', 'extensions'].includes(c))).toEqual([]);
  });

  it('donne un port entier que le service lit dans $PORT', () => {
    const port = lignes.map(l => /^ {2}port: (.*)$/.exec(l)?.[1]).find(p => p !== undefined);
    expect(port).toMatch(/^\d+$/);
    expect(Number(port)).toBeGreaterThanOrEqual(1);
    expect(Number(port)).toBeLessThanOrEqual(65535);
    expect(lignes.find(l => /^ {2}run:/.test(l))).toMatch(/\$\{?PORT\b/);
  });

  it('ne nomme en params que des variables, sans valeur', () => {
    const debut = lignes.findIndex(l => l.startsWith('params:'));
    expect(debut).toBeGreaterThanOrEqual(0);
    if (lignes[debut] === 'params: []') return;
    const fin = lignes.findIndex((l, i) => i > debut && /^\S/.test(l));
    const items = lignes.slice(debut + 1, fin === -1 ? undefined : fin).filter(l => l.trim() !== '');
    for (const l of items) expect(l).toMatch(/^ {2}- [A-Z_][A-Z0-9_]*$/);
  });

  it('ne contient aucun secret', () => {
    expect(manifeste).not.toMatch(/(password|passwd|secret|token|smtp)\s*:\s*(?!false\b)\S/i);
  });
});
