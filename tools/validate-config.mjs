import { existsSync, readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';

const root = process.cwd();
const configPath = resolve(root, 'site.config.json');
const errors = [];

let config;
try {
  config = JSON.parse(readFileSync(configPath, 'utf8'));
} catch (error) {
  console.error(`Could not read site.config.json: ${error.message}`);
  process.exit(1);
}

function requireString(value, path, { allowEmpty = false } = {}) {
  if (typeof value !== 'string' || (!allowEmpty && value.trim() === '')) {
    errors.push(`${path} must be ${allowEmpty ? 'a string' : 'a non-empty string'}.`);
  }
}

function requireInteger(value, path, minimum, maximum = Number.MAX_SAFE_INTEGER) {
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    errors.push(`${path} must be an integer from ${minimum} to ${maximum}.`);
  }
}

function validateSteamGiftsGroupUrl(value) {
  requireString(value, 'steamGifts.groupUrl');
  if (typeof value !== 'string' || value.trim() === '') return;
  try {
    const parsed = new URL(value);
    const segments = parsed.pathname.split('/').filter(Boolean);
    const validPath = segments.length === 3
      && segments[0] === 'group'
      && /^[A-Za-z0-9]{5}$/.test(segments[1])
      && /^[A-Za-z0-9_-]+$/.test(segments[2]);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'www.steamgifts.com'
      || parsed.username || parsed.password || parsed.search || parsed.hash || !validPath) {
      errors.push('steamGifts.groupUrl must be a canonical https://www.steamgifts.com/group/CODE/slug URL.');
    }
  } catch {
    errors.push('steamGifts.groupUrl must be a valid URL.');
  }
}

if (!config || typeof config !== 'object' || Array.isArray(config)) {
  errors.push('The configuration root must be an object.');
} else {
  requireString(config.site?.name, 'site.name');
  requireString(config.site?.description, 'site.description', { allowEmpty: true });
  requireString(config.site?.logo, 'site.logo');
  validateSteamGiftsGroupUrl(config.steamGifts?.groupUrl);

  const ownedGames = config.modules?.ownedGames;
  if (!ownedGames || typeof ownedGames !== 'object' || Array.isArray(ownedGames)) {
    errors.push('modules.ownedGames must be an object.');
  } else {
    if (typeof ownedGames.enabled !== 'boolean') errors.push('modules.ownedGames.enabled must be a boolean.');
    requireString(ownedGames.navigationLabel, 'modules.ownedGames.navigationLabel');
    requireString(ownedGames.eyebrow, 'modules.ownedGames.eyebrow');
    requireString(ownedGames.heading, 'modules.ownedGames.heading');
    requireString(ownedGames.description, 'modules.ownedGames.description', { allowEmpty: true });
    requireInteger(ownedGames.minimumOwners, 'modules.ownedGames.minimumOwners', 1);
    requireInteger(ownedGames.pageSize, 'modules.ownedGames.pageSize', 1, 250);
    requireString(ownedGames.dataFile, 'modules.ownedGames.dataFile');

    if (typeof ownedGames.dataFile === 'string') {
      if (!/^data\/[A-Za-z0-9._/-]+\.json$/.test(ownedGames.dataFile) || ownedGames.dataFile.includes('..')) {
        errors.push('modules.ownedGames.dataFile must be a safe relative JSON path inside public/data.');
      } else {
        const publicRoot = resolve(root, 'public');
        const dataPath = resolve(publicRoot, ownedGames.dataFile);
        if (!dataPath.startsWith(publicRoot + sep)) errors.push('modules.ownedGames.dataFile resolves outside public/.');
      }
    }
  }

  if (typeof config.site?.logo === 'string' && config.site.logo.trim() !== '') {
    const publicRoot = resolve(root, 'public');
    const logoPath = resolve(publicRoot, config.site.logo);
    if (!logoPath.startsWith(publicRoot + sep) || !existsSync(logoPath)) {
      errors.push(`site.logo does not point to a file inside public/: ${config.site.logo}`);
    }
  }
}

if (errors.length > 0) {
  console.error('Invalid site.config.json:\n');
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

console.log('site.config.json is valid.');
