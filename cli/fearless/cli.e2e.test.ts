/**
 * End-to-end CLI tests on an invented GRID-shaped dataset written to a temp directory.
 * Game 3 carries a distinctive champion ("Leakmarker"), a roster row for it, reference rows for it,
 * and an action by an unknown team (T-GHOST) that would raise an `unknown-team` error if parsed. After
 * Game 3 a stray draft action with no game start produces a feed-level `orphan-draft` warning, which the
 * earlier display-only blind filter still printed.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MARKER, writeDataset } from './sample-dataset.ts';
import { OWLS } from './test-fixtures.ts';

const CLI = fileURLToPath(new URL('../fearless-cli.ts', import.meta.url));
let dir = '';

function run(args: string[]) {
  const r = spawnSync(process.execPath, [CLI, ...args, '--data', dir], { cwd: dir, encoding: 'utf8' });
  return { code: r.status, out: `${r.stdout}\n${r.stderr}` };
}

const PLANS = ['--plan', 'A;Engage;Wren/support/Saffron,Tor/top/Tundra', '--plan', 'B;Skirmish;Mira/mid/Tundra,Ash/bot/Quince'];

describe('CLI end to end on an invented dataset', () => {
  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fearless-e2e-'));
    writeDataset(dir, { leakProbe: true });
  });
  after(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('control: without --blind the Game 3 marker and the Game 3 error are visible', () => {
    const r = run(['inspect', '--series', 'S-1', '--team', OWLS.name, '--reference', 'reference.csv']);
    assert.equal(r.code, 0, r.out);
    assert.ok(r.out.includes(MARKER), 'marker champion shown');
    assert.ok(r.out.includes('unknown-team'), 'Game 3 parse error shown');
    assert.ok(r.out.includes('orphan-draft'), 'feed-level diagnostic after Game 3 shown');
  });

  it('inspect --blind never parses or reports Game 3 feed, roster or reference data', () => {
    const r = run(['inspect', '--series', 'S-1', '--team', OWLS.name, '--blind', '--reference', 'reference.csv']);
    assert.equal(r.code, 0, r.out);
    assert.ok(!r.out.includes(MARKER), 'no Game 3 champion');
    assert.ok(!r.out.includes('T-GHOST') && !r.out.includes('unknown-team') && !r.out.includes('orphan-draft'), 'no Game 3+ diagnostics');
    assert.ok(!r.out.includes('G-3'), 'no Game 3 id from feed, metadata or diagnostics');
    assert.match(r.out, /feed reading stopped after Game 2 series-ended-game/);
    assert.match(r.out, /40\/40 actions match/);
    assert.match(r.out, /Game 3 sides \(metadata only; target feed not read\): Harbor Owls=/);
  });

  it('compare --blind evaluates availability without reading Game 3', () => {
    const r = run(['compare', '--series', 'S-1', '--team', OWLS.name, '--blind', '--reference', 'reference.csv', '--edit', 'G1:7=saffron', ...PLANS]);
    assert.equal(r.code, 0, r.out);
    assert.ok(!r.out.includes(MARKER) && !r.out.includes('unknown-team') && !r.out.includes('orphan-draft') && !r.out.includes('G-3'), r.out);
    assert.match(r.out, /Not evaluated: blind mode/);
    assert.match(r.out, /normalized input: saffron -> Saffron/);
    assert.match(r.out, /historical: AVAILABLE {3}edited: BLOCKED/);
    assert.match(r.out, /Only Game 3 metadata sides are shown/);
  });

  it('compare --blind repair warnings use only Games 1-2 and pre-series history', () => {
    const r = run(['compare', '--series', 'S-1', '--team', OWLS.name, '--blind', '--edit', 'G1:7=Saffron', ...PLANS]);
    assert.equal(r.code, 0, r.out);
    const section7 = r.out.slice(r.out.indexOf('7. Manual repair candidates'));
    const order = [...section7.matchAll(/^ {2}(\w+) \+ Tundra/gm)].map((m) => m[1]);
    assert.deepEqual(order, ['Aster', 'Brine', 'Pebble'], 'existing order: prior count, then name');
    assert.match(section7, /warnings for Aster .*G1 slot 1 by Harbor Owls \(own team\)/);
    assert.match(section7, /warnings for Brine .*G1 slot 2 by Granite Foxes \(opponent\)/);
    assert.match(section7, /Granite Foxes players' prior games: Kade 2\/3; 0 observed: Lux 0\/3; no prior history \(unknown\): Moe, Nia, Oz/);
    assert.match(section7, /warnings for Pebble .*earlier bans in this series: none/, 'the Game 3 Pebble ban is hidden');
    assert.ok(!/G3 slot|against stated response/.test(section7), section7);
    assert.ok(!r.out.includes(MARKER), 'no marker');
  });

  it('blind mode ignores duplicate or invalid Game 3 reference rows; full mode still rejects them', () => {
    for (const file of ['ref-dup-g3.csv', 'ref-bad-g3.csv']) {
      for (const cmd of [['inspect'], ['compare', '--edit', 'G1:7=Saffron', ...PLANS]]) {
        const blind = run([...cmd, '--series', 'S-1', '--team', OWLS.name, '--blind', '--reference', file]);
        assert.equal(blind.code, 0, `${file} ${cmd[0]}: ${blind.out}`);
        assert.match(blind.out, /40\/40 actions match on side, kind and champion for G1, G2;/);
        assert.ok(!/game 3 slot|purple|Other Cup|MISMATCH|duplicate rows|reference row \d/i.test(blind.out), `${file}: no hidden-row leak: ${blind.out}`);
        assert.ok(!blind.out.includes(MARKER), `${file}: no marker`);
      }
      const full = run(['inspect', '--series', 'S-1', '--team', OWLS.name, '--reference', file]);
      assert.equal(full.code, 1, full.out);
      assert.match(full.out, file === 'ref-dup-g3.csv' ? /duplicate rows for game 3 slot 7/ : /expected side blue\|red/);
    }
  });

  it('blind mode still rejects a bad reference row in a visible game', () => {
    const r = run(['inspect', '--series', 'S-1', '--team', OWLS.name, '--blind', '--reference', 'ref-dup-g2.csv']);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /duplicate rows for game 2 slot 5/);
  });

  it('rejects an unknown champion in --plan or --edit before any evaluation', () => {
    const typo = run(['compare', '--series', 'S-1', '--team', OWLS.name, '--edit', 'G1:7=Saffrn', ...PLANS]);
    assert.equal(typo.code, 1);
    assert.match(typo.out, /"Saffrn" is not in the dataset-observed champion list.*did you mean Saffron/);
    const invented = run(['compare', '--series', 'S-1', '--team', OWLS.name, '--edit', 'G1:7=Saffron', '--plan', 'A;x;Wren/support/Zorblax,Tor/top/Tundra', PLANS[2], PLANS[3]]);
    assert.equal(invented.code, 1);
    assert.match(invented.out, /plan A \(Wren\): "Zorblax" is not in/);
  });
});
