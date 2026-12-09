/**
 * Keeps the three parts of the demo apart:
 *
 * - src/pay, the draft of the SDK's public interface, stands alone;
 * - src/page reads data and starts actions only through src/pay;
 * - only Playground may load simulated orders.
 */
import { describe, expect, it } from 'vitest';

const sources = import.meta.glob<string>('./**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true });

/** Every module a source file imports or re-exports from. */
function imported(code: string): string[] {
  const withFrom = code.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g);
  const sideEffect = code.matchAll(/(?:^|\n)\s*import\s+['"]([^'"]+)['"]/g);
  const dynamic = code.matchAll(/\bimport\(\s*['"]([^'"]+)['"]/g);
  return [...withFrom, ...sideEffect, ...dynamic].map((match) => match[1] ?? '');
}

function filesUnder(folder: string): [string, string][] {
  return Object.entries(sources).filter(([path]) => path.startsWith(`./${folder}/`));
}

describe('boundaries', () => {
  it('finds the source files and reads their imports', () => {
    expect(filesUnder('pay').length).toBeGreaterThanOrEqual(3);
    expect(filesUnder('page').length).toBeGreaterThan(8);
    expect(imported("import { a } from './a';\nexport type * from './b';\nimport './c.css';")).toEqual([
      './a',
      './b',
      './c.css',
    ]);
  });

  it('src/pay imports nothing from outside its own folder', () => {
    for (const [path, code] of filesUnder('pay')) {
      for (const specifier of imported(code)) {
        expect(/^\.\/[^/]+$/.test(specifier), `${path} imports ${specifier}`).toBe(true);
      }
    }
  });

  it('src/page never imports the sample implementation or the demo controls', () => {
    for (const [path, code] of filesUnder('page')) {
      for (const specifier of imported(code)) {
        expect(/(^|\/)(sample|playground)(\/|$)/.test(specifier), `${path} imports ${specifier}`).toBe(false);
      }
    }
  });

  it('loads Playground only at the explicit dynamic import in the app shell', () => {
    const entryPoints = Object.entries(sources)
      .filter(([path]) => !path.startsWith('./playground/') && !path.endsWith('.test.ts'))
      .filter(([, source]) => imported(source).some((name) => /(^|\/)playground\//.test(name)))
      .map(([path]) => path);
    expect(entryPoints).toEqual(['./App.tsx']);
    expect(sources['./App.tsx']).toMatch(/lazy\(\(\) => import\('\.\/playground\/Playground'\)\)/);
  });

  it('only Playground reaches into src/sample from outside it', () => {
    const reaching = Object.entries(sources)
      .filter(([path]) => !path.startsWith('./sample/') && !path.endsWith('.test.ts'))
      .filter(([, code]) => imported(code).some((specifier) => /(^|\/)sample(\/|$)/.test(specifier)))
      .map(([path]) => path)
      .sort();
    expect(reaching).toEqual([
      './playground/Replay.tsx',
      './playground/labels.ts',
      './playground/scriptText.ts',
      './playground/session.ts',
    ]);
  });
});
