import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const groupUrlPattern = /^https:\/\/www\.steamgifts\.com\/group\/[A-Za-z0-9]{5}\/[A-Za-z0-9_-]+\/?$/;
const maintainerOnlyPaths = [
  '.github/release.yml',
  'docs/RELEASING.md',
  'docs/releases',
];
const originalTemplateDescription = 'A small, configurable Angular website for publishing the games owned by members of a Steam group. This starter intentionally contains one feature module: **Owned games**.';

function replaceMarkedBlock(readme, marker, replacement) {
  const pattern = new RegExp(
    `<!-- ${marker}:start -->[\\s\\S]*?<!-- ${marker}:end -->`,
  );
  return pattern.test(readme) ? readme.replace(pattern, replacement) : readme;
}

function replaceSection(readme, heading, replacement) {
  const escapedHeading = heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`^## ${escapedHeading}\\r?\\n[\\s\\S]*?(?=^## |(?![\\s\\S]))`, 'm');
  return pattern.test(readme) ? readme.replace(pattern, replacement ? `${replacement}\n\n` : '') : readme;
}

export function nameFromRepository(repositoryName) {
  const words = repositoryName
    .trim()
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ');
  if (!words) return '';
  return words.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

function cleanSingleLine(value, label, { required = false } = {}) {
  const cleaned = value.trim().replace(/\s+/g, ' ');
  if (required && !cleaned) throw new Error(`${label} is required.`);
  if (/[\r\n]/.test(value)) throw new Error(`${label} must be one line.`);
  return cleaned;
}

export async function configureSite({
  root = process.cwd(),
  groupUrl,
  groupName = '',
  description = '',
  repositoryName = '',
}) {
  const safeGroupUrl = cleanSingleLine(groupUrl, 'Group URL', { required: true }).replace(/\/$/, '');
  if (!groupUrlPattern.test(safeGroupUrl)) {
    throw new Error('Group URL must look like https://www.steamgifts.com/group/ABCDE/group-name.');
  }

  const safeRepositoryName = cleanSingleLine(repositoryName, 'Repository name');
  const safeGroupName = cleanSingleLine(groupName, 'Group name') || nameFromRepository(safeRepositoryName);
  if (!safeGroupName) {
    throw new Error('Enter a group name or provide a repository name from which it can be derived.');
  }
  const safeDescription = cleanSingleLine(description, 'Description')
    || `A website for the ${safeGroupName} SteamGifts group.`;

  const configPath = path.join(root, 'site.config.json');
  const readmePath = path.join(root, 'README.md');
  const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
  config.site ??= {};
  config.steamGifts ??= {};
  config.site.name = safeGroupName;
  config.site.description = safeDescription;
  config.steamGifts.groupUrl = safeGroupUrl;

  const readme = await fs.readFile(readmePath, 'utf8');
  if (!/^# .+$/m.test(readme)) {
    throw new Error('README.md must contain a level-one title.');
  }
  let updatedReadme = readme.replace(/^# .+$/m, `# ${safeGroupName} website`);
  const descriptionWithMarkers = replaceMarkedBlock(
    updatedReadme,
    'website-description',
    `<!-- website-description:start -->\n${safeDescription}\n<!-- website-description:end -->`,
  );
  updatedReadme = descriptionWithMarkers === updatedReadme
    ? updatedReadme.replace(originalTemplateDescription, safeDescription)
    : descriptionWithMarkers;

  const localDevelopment = `## Local development\n\n\`\`\`bash\nnpm ci\nnpm start\n\`\`\`\n\nOpen <http://localhost:4200>. Configuration is validated before development and production builds.`;
  const setupWithoutMarkers = replaceMarkedBlock(
    updatedReadme,
    'template-setup',
    localDevelopment,
  );
  updatedReadme = setupWithoutMarkers === updatedReadme
    ? replaceSection(updatedReadme, 'Quick start', localDevelopment)
    : setupWithoutMarkers;

  const maintainerWithoutMarkers = replaceMarkedBlock(updatedReadme, 'template-maintainer', '');
  updatedReadme = maintainerWithoutMarkers === updatedReadme
    ? replaceSection(updatedReadme, 'Publishing this starter as a template', '')
    : maintainerWithoutMarkers;

  await fs.writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`);
  await fs.writeFile(readmePath, updatedReadme.replace(/\n{3,}/g, '\n\n').trimEnd() + '\n');
  for (const relativePath of maintainerOnlyPaths) {
    await fs.rm(path.join(root, relativePath), { recursive: true, force: true });
  }
  return { groupName: safeGroupName, description: safeDescription, groupUrl: safeGroupUrl };
}

async function main() {
  const result = await configureSite({
    groupUrl: process.env.SITE_GROUP_URL ?? '',
    groupName: process.env.SITE_GROUP_NAME ?? '',
    description: process.env.SITE_DESCRIPTION ?? '',
    repositoryName: process.env.SITE_REPOSITORY_NAME ?? '',
  });
  console.log(`Configured ${result.groupName}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(`Configuration failed: ${error.message}`);
    process.exitCode = 1;
  });
}
