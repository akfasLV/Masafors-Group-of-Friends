import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, posix, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const VERSION_PATTERN = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const PROTECTED_FILES = new Set(['README.md', 'site.config.json', 'public/logo.svg']);
const PROTECTED_PREFIXES = ['content/', 'public/data/'];

export function parseVersion(version) {
  const match = VERSION_PATTERN.exec(version?.trim());
  if (!match) throw new Error(`Invalid version "${version}". Use vMAJOR.MINOR.PATCH, for example v0.2.0.`);
  return match.slice(1).map(Number);
}

export function compareVersions(left, right) {
  const leftParts = parseVersion(left);
  const rightParts = parseVersion(right);
  for (let index = 0; index < leftParts.length; index += 1) {
    if (leftParts[index] !== rightParts[index]) return leftParts[index] - rightParts[index];
  }
  return 0;
}

function safePath(root, relativePath) {
  if (typeof relativePath !== 'string' || relativePath === '' || isAbsolute(relativePath) || relativePath.includes('\\')) {
    throw new Error(`Unsafe template path: ${relativePath}`);
  }
  const normalized = posix.normalize(relativePath);
  if (normalized !== relativePath || normalized === '..' || normalized.startsWith('../')) {
    throw new Error(`Unsafe template path: ${relativePath}`);
  }
  const absoluteRoot = resolve(root);
  const absolutePath = resolve(absoluteRoot, ...relativePath.split('/'));
  if (absolutePath !== absoluteRoot && !absolutePath.startsWith(absoluteRoot + sep)) {
    throw new Error(`Template path escapes its root: ${relativePath}`);
  }
  return absolutePath;
}

function readJson(root, relativePath) {
  return JSON.parse(readFileSync(safePath(root, relativePath), 'utf8'));
}

function writeJson(root, relativePath, value) {
  const outputPath = safePath(root, relativePath);
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function readVersion(root) {
  return readFileSync(safePath(root, '.template/version'), 'utf8').trim();
}

function loadManagedFiles(root) {
  const manifest = readJson(root, '.template/managed-files.json');
  if (manifest.schemaVersion !== 1 || !Array.isArray(manifest.files)) {
    throw new Error('Unsupported .template/managed-files.json format.');
  }

  const seen = new Set();
  for (const relativePath of manifest.files) {
    safePath(root, relativePath);
    if (PROTECTED_FILES.has(relativePath) || PROTECTED_PREFIXES.some((prefix) => relativePath.startsWith(prefix))) {
      throw new Error(`Protected website file cannot be template-managed: ${relativePath}`);
    }
    if (seen.has(relativePath)) throw new Error(`Managed file is listed more than once: ${relativePath}`);
    seen.add(relativePath);
  }
  return manifest.files;
}

async function runMigrations(sourceRoot, targetRoot, installedVersion, requestedVersion, logger) {
  const registry = readJson(sourceRoot, '.template/migrations.json');
  if (registry.schemaVersion !== 1 || !Array.isArray(registry.migrations)) {
    throw new Error('Unsupported .template/migrations.json format.');
  }

  const applicable = registry.migrations
    .filter(({ version }) => compareVersions(version, installedVersion) > 0 && compareVersions(version, requestedVersion) <= 0)
    .sort((left, right) => compareVersions(left.version, right.version));

  for (const migration of applicable) {
    parseVersion(migration.version);
    if (typeof migration.file !== 'string' || !migration.file.startsWith('.template/migrations/')) {
      throw new Error(`Migration ${migration.version} has an unsafe file path.`);
    }
    const migrationPath = safePath(sourceRoot, migration.file);
    if (!existsSync(migrationPath)) throw new Error(`Migration file is missing: ${migration.file}`);

    const module = await import(`${pathToFileURL(migrationPath).href}?version=${encodeURIComponent(requestedVersion)}`);
    if (typeof module.migrate !== 'function') throw new Error(`Migration ${migration.file} does not export migrate().`);
    logger(`Running configuration migration ${migration.version}...`);
    await module.migrate({
      targetRoot: resolve(targetRoot),
      readJson: (relativePath) => readJson(targetRoot, relativePath),
      writeJson: (relativePath, value) => writeJson(targetRoot, relativePath, value),
    });
  }
  return applicable.map(({ version }) => version);
}

export async function updateTemplate({ sourceRoot, targetRoot, requestedVersion, logger = console.log }) {
  const source = resolve(sourceRoot);
  const target = resolve(targetRoot);
  const installedVersion = readVersion(target);
  const releaseVersion = readVersion(source);

  parseVersion(requestedVersion);
  parseVersion(installedVersion);
  if (releaseVersion !== requestedVersion) {
    throw new Error(`Requested ${requestedVersion}, but the checked-out release identifies itself as ${releaseVersion}.`);
  }
  if (compareVersions(requestedVersion, installedVersion) <= 0) {
    throw new Error(`Requested ${requestedVersion}, but this website already has ${installedVersion}. Only upgrades are allowed.`);
  }

  const previousFiles = loadManagedFiles(target);
  const nextFiles = loadManagedFiles(source);
  const nextFileSet = new Set(nextFiles);

  for (const relativePath of previousFiles) {
    if (!nextFileSet.has(relativePath)) {
      const obsoletePath = safePath(target, relativePath);
      if (existsSync(obsoletePath)) {
        rmSync(obsoletePath);
        logger(`Removed obsolete managed file ${relativePath}`);
      }
    }
  }

  for (const relativePath of nextFiles) {
    const sourcePath = safePath(source, relativePath);
    if (!existsSync(sourcePath) || !statSync(sourcePath).isFile()) {
      throw new Error(`Release is missing managed file: ${relativePath}`);
    }
    const destinationPath = safePath(target, relativePath);
    mkdirSync(dirname(destinationPath), { recursive: true });
    copyFileSync(sourcePath, destinationPath);
    chmodSync(destinationPath, statSync(sourcePath).mode);
  }

  const migrations = await runMigrations(source, target, installedVersion, requestedVersion, logger);
  writeFileSync(safePath(target, '.template/version'), `${requestedVersion}\n`, 'utf8');
  logger(`Template files updated from ${installedVersion} to ${requestedVersion}.`);
  return { installedVersion, requestedVersion, migrations, copiedFiles: nextFiles.length };
}

function parseArguments(argumentsList) {
  const values = new Map();
  for (let index = 0; index < argumentsList.length; index += 2) {
    const key = argumentsList[index];
    const value = argumentsList[index + 1];
    if (!key?.startsWith('--') || value === undefined) throw new Error('Usage: --source PATH --target PATH --version vX.Y.Z');
    values.set(key.slice(2), value);
  }
  for (const required of ['source', 'target', 'version']) {
    if (!values.has(required)) throw new Error(`Missing --${required}.`);
  }
  return values;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const argumentsMap = parseArguments(process.argv.slice(2));
    await updateTemplate({
      sourceRoot: argumentsMap.get('source'),
      targetRoot: argumentsMap.get('target'),
      requestedVersion: argumentsMap.get('version'),
    });
  } catch (error) {
    console.error(`Template update failed: ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  }
}

