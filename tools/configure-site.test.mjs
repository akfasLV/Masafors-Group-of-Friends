import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { configureSite, nameFromRepository } from './configure-site.mjs';

test('derives a readable group name from the repository name', () => {
  assert.equal(nameFromRepository('my-steamgifts_group'), 'My Steamgifts Group');
  assert.equal(nameFromRepository('2XQuality'), '2XQuality');
});

test('configures site metadata and README using repository fallback', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'configure-site-'));
  await fs.writeFile(path.join(root, 'site.config.json'), JSON.stringify({
    site: { name: 'Old', description: 'Old description', logo: 'logo.svg' },
    steamGifts: { groupUrl: 'https://www.steamgifts.com/group/XXXXX/example' },
    modules: { ownedGames: { enabled: true } },
  }));
  await fs.mkdir(path.join(root, '.github'), { recursive: true });
  await fs.mkdir(path.join(root, 'docs', 'releases'), { recursive: true });
  await fs.writeFile(path.join(root, '.github', 'release.yml'), 'template release config');
  await fs.writeFile(path.join(root, 'docs', 'RELEASING.md'), 'template release instructions');
  await fs.writeFile(path.join(root, 'docs', 'releases', 'v0.1.0.md'), 'template release notes');
  await fs.writeFile(path.join(root, 'README.md'), `# Old website

<!-- website-description:start -->
Old template description.
<!-- website-description:end -->

<!-- template-setup:start -->
## Configure this template

Template-only setup.
<!-- template-setup:end -->

## Useful website instructions

Keep this section.

<!-- template-maintainer:start -->
## Publishing this starter as a template

Remove this section.
<!-- template-maintainer:end -->
`);

  await configureSite({
    root,
    groupUrl: 'https://www.steamgifts.com/group/Ab123/example/',
    repositoryName: 'quality-giveaways',
  });

  const config = JSON.parse(await fs.readFile(path.join(root, 'site.config.json'), 'utf8'));
  assert.equal(config.site.name, 'Quality Giveaways');
  assert.equal(config.site.description, 'A website for the Quality Giveaways SteamGifts group.');
  assert.equal(config.steamGifts.groupUrl, 'https://www.steamgifts.com/group/Ab123/example');
  const readme = await fs.readFile(path.join(root, 'README.md'), 'utf8');
  assert.match(readme, /^# Quality Giveaways website$/m);
  assert.match(readme, /A website for the Quality Giveaways SteamGifts group\./);
  assert.match(readme, /## Local development/);
  assert.match(readme, /## Useful website instructions/);
  assert.doesNotMatch(readme, /Publishing this starter|template-maintainer|Template-only setup/);
  await assert.rejects(fs.access(path.join(root, '.github', 'release.yml')));
  await assert.rejects(fs.access(path.join(root, 'docs', 'RELEASING.md')));
  await assert.rejects(fs.access(path.join(root, 'docs', 'releases')));
});

test('uses explicit group name and description and rejects invalid URLs', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'configure-site-'));
  await fs.writeFile(path.join(root, 'site.config.json'), '{"site":{},"steamGifts":{}}');
  await fs.writeFile(path.join(root, 'README.md'), '# Template\n');

  await configureSite({
    root,
    groupUrl: 'https://www.steamgifts.com/group/Ab123/example',
    groupName: 'My Group',
    description: 'Our community website',
  });
  const config = JSON.parse(await fs.readFile(path.join(root, 'site.config.json'), 'utf8'));
  assert.equal(config.site.name, 'My Group');
  assert.equal(config.site.description, 'Our community website');

  await assert.rejects(
    configureSite({ root, groupUrl: 'https://example.com/group/Ab123/example', groupName: 'Bad' }),
    /Group URL must look like/,
  );
});

test('cleans a v0.1.0 README that predates cleanup markers', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'configure-site-legacy-'));
  await fs.writeFile(path.join(root, 'site.config.json'), '{"site":{},"steamGifts":{}}');
  await fs.writeFile(path.join(root, 'README.md'), `# SteamGifts Group website

A small, configurable Angular website for publishing the games owned by members of a Steam group. This starter intentionally contains one feature module: **Owned games**.

## Quick start

Configure the template.

## Commands

Keep these commands.

## Publishing this starter as a template

Remove these maintainer instructions.
`);

  await configureSite({
    root,
    groupUrl: 'https://www.steamgifts.com/group/Ab123/example',
    groupName: 'Existing Group',
    description: 'Existing group website.',
  });

  const readme = await fs.readFile(path.join(root, 'README.md'), 'utf8');
  assert.match(readme, /^# Existing Group website$/m);
  assert.match(readme, /Existing group website\./);
  assert.match(readme, /## Local development/);
  assert.match(readme, /## Commands\n\nKeep these commands\./);
  assert.doesNotMatch(readme, /Quick start|Publishing this starter|maintainer instructions/);
});
