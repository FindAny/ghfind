import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const script = resolve('.github/compose/assemble.sh');
const bash = process.env.ASSEMBLE_BASH || 'bash';
function fixture(fn) {
  const temp = mkdtempSync(join(tmpdir(), 'ghfind-assemble-'));
  try {
    const root = join(temp, 'root'), component = join(temp, 'mobile');
    for (const dir of [root, component]) {
      mkdirSync(dir);
      execFileSync('git', ['init', '-q', dir]);
      execFileSync('git', ['-C', dir, 'config', 'user.email', 'test@example.invalid']);
      execFileSync('git', ['-C', dir, 'config', 'user.name', 'test']);
    }
    mkdirSync(join(root, '.github/compose'), { recursive: true });
    copyFileSync(script, join(root, '.github/compose/assemble.sh'));
    const config = { manifestFile: 'components.manifest.json', components: [{ name: 'ghfind-mobile', repository: 'unused', include: 'all', exclude: ['.github/'], destination: 'apps/mobile' }] };
    writeFileSync(join(root, '.github/compose/components.json'), JSON.stringify(config));
    writeFileSync(join(root, '.gitignore'), '');
    writeFileSync(join(component, 'page.txt'), 'mobile');
    for (const dir of [root, component]) {
      execFileSync('git', ['-C', dir, 'add', '.']);
      execFileSync('git', ['-C', dir, 'commit', '-qm', 'fixture']);
    }
    const run = (...args) => spawnSync(bash, ['.github/compose/assemble.sh', ...args], { cwd: root, encoding: 'utf8' });
    fn({ root, component, config, run });
  } finally { rmSync(temp, { recursive: true, force: true }); }
}
test('destination overlays stay private and clean reassembly is repeatable', () => fixture(({ root, component, run }) => {
  for (const args of [[], ['--clean']]) {
    const result = run(...args, '--dir', `ghfind-mobile=${component}`);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(join(root, 'apps/mobile/page.txt'), 'utf8'), 'mobile');
    assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }), '');
  }
}));
test('production requires a pin for every component before allowing local overrides', () => fixture(({ root, component, run }) => {
  writeFileSync(join(root, 'components.manifest.json'), JSON.stringify({ components: [] }));
  const result = run('--require-manifest', '--dir', `ghfind-mobile=${component}`);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /missing exact manifest pin/);
}));
test('mapped collisions and unsafe destinations are rejected', () => {
  fixture(({ root, component, run }) => {
    mkdirSync(join(root, 'apps/mobile'), { recursive: true });
    writeFileSync(join(root, 'apps/mobile/page.txt'), 'existing');
    const result = run('--dir', `ghfind-mobile=${component}`);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /already has/);
  });
  fixture(({ root, component, config, run }) => {
    config.components[0].destination = '../escape';
    writeFileSync(join(root, '.github/compose/components.json'), JSON.stringify(config));
    assert.match(run('--dir', `ghfind-mobile=${component}`).stderr, /unsafe destination/);
  });
});
