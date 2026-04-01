const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const INSTALL_TARGET = path.join('Vehicles', 'Textures', 'CustomLiveries', 'Overrides');

function decodeVdfPath(value) {
  return String(value || '').replace(/\\\\/g, '\\').trim();
}

function readRegistryValue(key, valueName) {
  try {
    const output = execFileSync('reg', ['query', key, '/v', valueName], {
      encoding: 'utf8',
      windowsHide: true,
    });

    const match = output.match(new RegExp(`${valueName}\\s+REG_\\w+\\s+(.+)`, 'i'));
    return match ? String(match[1] || '').trim() : '';
  } catch (error) {
    return '';
  }
}

function getSteamRoots() {
  const candidates = new Set();
  const registryPaths = [
    { key: 'HKCU\\Software\\Valve\\Steam', value: 'SteamPath' },
    { key: 'HKCU\\Software\\Valve\\Steam', value: 'SteamExe' },
    { key: 'HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', value: 'InstallPath' },
  ];

  for (const entry of registryPaths) {
    const value = readRegistryValue(entry.key, entry.value);
    if (!value) continue;

    const resolved = entry.value === 'SteamExe' ? path.dirname(value) : value;
    if (resolved) candidates.add(path.resolve(resolved));
  }

  candidates.add(path.resolve('C:\\Program Files (x86)\\Steam'));
  candidates.add(path.resolve('C:\\Program Files\\Steam'));

  return Array.from(candidates).filter((candidate) => fs.existsSync(candidate));
}

function parseLibraryFolders(filePath) {
  if (!fs.existsSync(filePath)) return [];

  const content = fs.readFileSync(filePath, 'utf8');
  const libraries = new Set();

  const modernMatches = content.matchAll(/"path"\s+"([^"]+)"/g);
  for (const match of modernMatches) {
    const candidate = decodeVdfPath(match[1]);
    if (candidate) libraries.add(path.resolve(candidate));
  }

  const legacyMatches = content.matchAll(/^\s*"\d+"\s+"([^"]+)"/gm);
  for (const match of legacyMatches) {
    const candidate = decodeVdfPath(match[1]);
    if (candidate) libraries.add(path.resolve(candidate));
  }

  return Array.from(libraries).filter((candidate) => fs.existsSync(candidate));
}

function isValidGameDirectory(candidate) {
  if (!candidate) return false;
  const normalized = path.resolve(String(candidate));
  return (
    fs.existsSync(normalized) &&
    fs.existsSync(path.join(normalized, 'Vehicles')) &&
    fs.existsSync(path.join(normalized, 'Vehicles', 'Textures'))
  );
}

function normalizeGameDirectory(candidate) {
  const raw = String(candidate || '').trim();
  if (!raw) return null;

  const normalized = path.resolve(raw);
  if (isValidGameDirectory(normalized)) return normalized;

  const directChild = path.join(normalized, 'Automobilista 2');
  if (isValidGameDirectory(directChild)) return directChild;

  const normalizedLower = normalized.toLowerCase();
  const installTargetLower = INSTALL_TARGET.toLowerCase();
  if (normalizedLower.endsWith(installTargetLower)) {
    let current = normalized;
    for (const _segment of INSTALL_TARGET.split(path.sep)) {
      current = path.dirname(current);
    }
    if (isValidGameDirectory(current)) return current;
  }

  return null;
}

function findAutomobilistaDirectoryFromLibrary(libraryPath) {
  const steamAppsPath = path.join(libraryPath, 'steamapps');
  if (!fs.existsSync(steamAppsPath)) return null;

  const commonDir = path.join(steamAppsPath, 'common', 'Automobilista 2');
  if (isValidGameDirectory(commonDir)) return commonDir;

  const manifestFiles = fs.readdirSync(steamAppsPath).filter((file) => /^appmanifest_\d+\.acf$/i.test(file));
  for (const manifestFile of manifestFiles) {
    const manifestPath = path.join(steamAppsPath, manifestFile);
    let content = '';

    try {
      content = fs.readFileSync(manifestPath, 'utf8');
    } catch (error) {
      continue;
    }

    if (!/automobilista 2/i.test(content)) continue;

    const match = content.match(/"installdir"\s+"([^"]+)"/i);
    if (!match) continue;

    const installDir = decodeVdfPath(match[1]);
    const resolved = path.join(steamAppsPath, 'common', installDir);
    if (isValidGameDirectory(resolved)) return resolved;
  }

  return null;
}

function detectAutomobilista2Directory() {
  const libraries = new Set();
  const steamRoots = getSteamRoots();

  for (const steamRoot of steamRoots) {
    libraries.add(steamRoot);
    const libraryFile = path.join(steamRoot, 'steamapps', 'libraryfolders.vdf');
    for (const library of parseLibraryFolders(libraryFile)) {
      libraries.add(library);
    }
  }

  for (const libraryPath of libraries) {
    const resolved = findAutomobilistaDirectoryFromLibrary(libraryPath);
    if (resolved) return resolved;
  }

  return null;
}

module.exports = {
  INSTALL_TARGET,
  detectAutomobilista2Directory,
  isValidGameDirectory,
  normalizeGameDirectory,
};
