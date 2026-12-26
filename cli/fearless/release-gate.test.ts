import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathFindings, scan } from '../release-gate.ts';

test('the release gate catches starter indexes copied outside the original directories', () => {
  for (const file of ['Series.csv', 'copy/Games.csv', 'assets/rosters.csv']) {
    assert.ok(pathFindings(file).some((f) => f.kind === 'data-metadata'), file);
  }
  for (const file of ['raw_data/copy.csv', 'VAL/copy.csv', 'val-ability-supplements/renamed.zip']) {
    assert.ok(pathFindings(file).some((f) => f.kind === 'data-dir'), file);
  }
  assert.deepEqual(pathFindings('docs/reference-example.csv'), []);
});

test('the release gate flags build-machine paths and non-fictional series in published files', () => {
  const root = mkdtempSync(join(tmpdir(), 'fearless-gate-'));
  try {
    const dist = join(root, 'dist-pages');
    mkdirSync(join(dist, 'sample'), { recursive: true });
    writeFileSync(join(dist, 'sample', 'champions.json'), JSON.stringify({ source: 'C:\\Users\\coach\\AppData\\Local\\Temp\\fearless-pages-x\\champions.json' }));
    writeFileSync(join(dist, 'sample', 'teams.json'), JSON.stringify({ source: '/tmp/fearless-pages-abc/champions.json' }));
    writeFileSync(join(dist, 'sample', 'series.json'), JSON.stringify([{ id: 'DEMO-FINAL' }, { id: 'LIVE-42' }]));
    writeFileSync(join(dist, 'sample', 'roles.json'), JSON.stringify({ source: 'fictional champion list', url: 'https://example.org/tmp/x' }));
    const { findings } = scan({ root, tracked: [], distDir: dist });
    const kinds = (file: string) => findings.filter((f) => f.path.endsWith(file)).map((f) => f.kind);
    assert.ok(kinds('champions.json').includes('local-path'));
    assert.ok(kinds('teams.json').includes('local-path'));
    assert.deepEqual(kinds('series.json'), ['non-fictional-series']);
    assert.deepEqual(kinds('roles.json'), [], 'URLs and plain labels are not local paths');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
