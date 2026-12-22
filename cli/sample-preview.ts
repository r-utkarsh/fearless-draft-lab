import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { writeDemoLeague } from './fearless/demo-league.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fearless-sample-'));
try {
  writeDemoLeague(root);
  const result = spawnSync(process.execPath, ['node_modules/vite/bin/vite.js', ...process.argv.slice(2)], {
    env: { ...process.env, STL_DATA_DIR: root },
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 0;
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
