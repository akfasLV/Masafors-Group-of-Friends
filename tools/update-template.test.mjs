import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { compareVersions, parseVersion, updateTemplate } from './update-template.mjs';

function write(root, relativePath, content) {
  const outputPath = join(root, ...relativePath.split('/'));
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, content, 'utf8');
}

function writeJson(root, relativePath, value) {
  write(root, relativePath, `${JSON.stringify(value, null, 2)}\n`);
}

function createFixture() {
  const fixtureRoot = mkdtempSync(join(tmpdir(), 'steamgifts-template-update-'));
  const source = join(fixtureRoot, 'source');
  const target = join(fixtureRoot, 'target');

  write(target, '.template/version', 'v0.1.0\n');
  writeJson(target, '.template/managed-files.json', {
    schemaVersion: 1,
    files: ['.template/managed-files.json', '.template/migrations.json', 'managed.txt', 'obsolete.txt'],
  });
  writeJson(target, '.template/migrations.json', { schemaVersion: 1, migrations: [] });
  write(target, 'managed.txt', 'old managed content\n');
  write(target, 'obsolete.txt', 'remove me\n');
  writeJson(target, 'site.config.json', { site: { name: 'Keep this name' }, modules: { ownedGames: { enabled: true } } });

  write(source, '.template/version', 'v0.2.0\n');
  writeJson(source, '.template/managed-files.json', {
    schemaVersion: 1,
    files: [
      '.template/managed-files.json',
      '.template/migrations.json',
      '.template/migrations/v0.2.0.mjs',
      'managed.txt',
      'new-managed.txt',
    ],
  });
  writeJson(source, '.template/migrations.json', {
    schemaVersion: 1,
    migrations: [{ version: 'v0.2.0', file: '.template/migrations/v0.2.0.mjs' }],
  });
  write(source, '.template/migrations/v0.2.0.mjs', `
    export async function migrate({ readJson, writeJson }) {
      const config = readJson('site.config.json');
      config.modules.giveaways = { enabled: false };
      writeJson('site.config.json', config);
    }
  `);
  write(source, 'managed.txt', 'new managed content\n');
  write(source, 'new-managed.txt', 'new file\n');

  return { fixtureRoot, source, target };
}

test('parses and compares release versions', () => {
  assert.deepEqual(parseVersion('v1.2.3'), [1, 2, 3]);
  assert.ok(compareVersions('v0.10.0', 'v0.2.0') > 0);
  assert.throws(() => parseVersion('latest'), /vMAJOR\.MINOR\.PATCH/);
});

test('updates managed files, removes obsolete files, migrates config, and preserves existing values', async () => {
  const fixture = createFixture();
  try {
    const result = await updateTemplate({
      sourceRoot: fixture.source,
      targetRoot: fixture.target,
      requestedVersion: 'v0.2.0',
      logger: () => {},
    });

    assert.equal(readFileSync(join(fixture.target, '.template/version'), 'utf8'), 'v0.2.0\n');
    assert.equal(readFileSync(join(fixture.target, 'managed.txt'), 'utf8'), 'new managed content\n');
    assert.equal(readFileSync(join(fixture.target, 'new-managed.txt'), 'utf8'), 'new file\n');
    assert.throws(() => readFileSync(join(fixture.target, 'obsolete.txt')), /ENOENT/);

    const config = JSON.parse(readFileSync(join(fixture.target, 'site.config.json'), 'utf8'));
    assert.equal(config.site.name, 'Keep this name');
    assert.equal(config.modules.ownedGames.enabled, true);
    assert.deepEqual(config.modules.giveaways, { enabled: false });
    assert.deepEqual(result.migrations, ['v0.2.0']);
  } finally {
    rmSync(fixture.fixtureRoot, { recursive: true, force: true });
  }
});

test('rejects downgrades and protected files in the managed manifest', async () => {
  const fixture = createFixture();
  try {
    write(fixture.target, '.template/version', 'v0.3.0\n');
    await assert.rejects(
      updateTemplate({ sourceRoot: fixture.source, targetRoot: fixture.target, requestedVersion: 'v0.2.0', logger: () => {} }),
      /Only upgrades are allowed/,
    );

    write(fixture.target, '.template/version', 'v0.1.0\n');
    const manifest = JSON.parse(readFileSync(join(fixture.source, '.template/managed-files.json'), 'utf8'));
    manifest.files.push('site.config.json');
    writeJson(fixture.source, '.template/managed-files.json', manifest);
    await assert.rejects(
      updateTemplate({ sourceRoot: fixture.source, targetRoot: fixture.target, requestedVersion: 'v0.2.0', logger: () => {} }),
      /Protected website file/,
    );
  } finally {
    rmSync(fixture.fixtureRoot, { recursive: true, force: true });
  }
});

