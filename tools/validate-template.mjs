import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, posix, resolve, sep } from 'node:path';
import { compareVersions, parseVersion } from './update-template.mjs';

const root = process.cwd();
const errors = [];
const upstreamRepository = 'akfasLV/Steamgifts-Group-Template';
const requireReleaseNotes = process.argv.includes('--require-release-notes')
  || process.env.GITHUB_REPOSITORY === upstreamRepository;
const protectedFiles = new Set(['README.md', 'site.config.json', 'public/logo.svg']);
const protectedPrefixes = ['content/', 'public/data/'];

function readJson(relativePath) {
  try {
    return JSON.parse(readFileSync(resolve(root, ...relativePath.split('/')), 'utf8'));
  } catch (error) {
    errors.push(`Could not read ${relativePath}: ${error.message}`);
    return null;
  }
}

function isSafe(relativePath) {
  if (typeof relativePath !== 'string' || relativePath === '' || isAbsolute(relativePath) || relativePath.includes('\\')) return false;
  const normalized = posix.normalize(relativePath);
  if (normalized !== relativePath || normalized === '..' || normalized.startsWith('../')) return false;
  const absolute = resolve(root, ...relativePath.split('/'));
  return absolute.startsWith(resolve(root) + sep);
}

const version = readFileSync(resolve(root, '.template/version'), 'utf8').trim();
try {
  parseVersion(version);
} catch (error) {
  errors.push(error.message);
}

const packageJson = readJson('package.json');
const packageLock = readJson('package-lock.json');
if (packageJson && `v${packageJson.version}` !== version) {
  errors.push(`package.json version ${packageJson.version} does not match ${version}.`);
}
if (packageLock?.packages?.[''] && `v${packageLock.packages[''].version}` !== version) {
  errors.push(`package-lock.json version ${packageLock.packages[''].version} does not match ${version}.`);
}

const manifest = readJson('.template/managed-files.json');
const managedFiles = new Set();
if (!manifest || manifest.schemaVersion !== 1 || !Array.isArray(manifest.files)) {
  errors.push('.template/managed-files.json must use schemaVersion 1 and contain a files array.');
} else {
  for (const relativePath of manifest.files) {
    if (!isSafe(relativePath)) errors.push(`Managed path is unsafe: ${relativePath}`);
    if (protectedFiles.has(relativePath) || protectedPrefixes.some((prefix) => relativePath.startsWith(prefix))) {
      errors.push(`Website-owned path must not be managed: ${relativePath}`);
    }
    if (managedFiles.has(relativePath)) errors.push(`Managed path is duplicated: ${relativePath}`);
    managedFiles.add(relativePath);
    if (isSafe(relativePath) && !existsSync(resolve(root, ...relativePath.split('/')))) {
      errors.push(`Managed file does not exist: ${relativePath}`);
    }
  }
}

for (const required of [
  '.github/workflows/update-template.yml',
  '.template/managed-files.json',
  '.template/migrations.json',
  'tools/update-template.mjs',
  'tools/update-template.test.mjs',
  'tools/validate-template.mjs',
]) {
  if (!managedFiles.has(required)) errors.push(`Required updater file is not managed: ${required}`);
}

const migrations = readJson('.template/migrations.json');
let previousMigration = 'v0.0.0';
const migrationVersions = new Set();
if (!migrations || migrations.schemaVersion !== 1 || !Array.isArray(migrations.migrations)) {
  errors.push('.template/migrations.json must use schemaVersion 1 and contain a migrations array.');
} else {
  for (const migration of migrations.migrations) {
    try {
      parseVersion(migration.version);
      if (compareVersions(migration.version, previousMigration) <= 0) errors.push('Migrations must be ordered by ascending unique version.');
      if (compareVersions(migration.version, version) > 0) errors.push(`Migration ${migration.version} is newer than ${version}.`);
      previousMigration = migration.version;
    } catch (error) {
      errors.push(`Invalid migration version: ${error.message}`);
    }
    if (migrationVersions.has(migration.version)) errors.push(`Migration version is duplicated: ${migration.version}`);
    migrationVersions.add(migration.version);
    if (!managedFiles.has(migration.file)) errors.push(`Migration file is not managed: ${migration.file}`);
  }
}

const releaseNotesPath = `docs/releases/${version}.md`;
if (requireReleaseNotes && !existsSync(resolve(root, releaseNotesPath))) {
  errors.push(`Release notes are missing: ${releaseNotesPath}`);
}

if (errors.length > 0) {
  console.error('Invalid template release metadata:\n');
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

console.log(`Template release metadata is valid for ${version}.`);
