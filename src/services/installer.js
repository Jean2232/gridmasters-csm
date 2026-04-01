const AdmZip = require('adm-zip');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { once } = require('events');

const INSTALL_TARGET = path.join('Vehicles', 'Textures', 'CustomLiveries', 'Overrides');

function emitProgress(onProgress, payload) {
  if (typeof onProgress === 'function') onProgress(payload);
}

function sanitizeArchiveEntryName(entryName) {
  const normalized = String(entryName || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .trim();

  if (!normalized) return null;
  if (normalized.startsWith('__MACOSX/')) return null;
  if (normalized === '.DS_Store' || normalized.endsWith('/.DS_Store')) return null;
  if (normalized.includes('../')) return null;
  if (path.posix.isAbsolute(normalized)) return null;

  return normalized;
}

function getOverridesDirectory(gameDirectory) {
  return path.join(gameDirectory, INSTALL_TARGET);
}

function assertInsideRoot(rootPath, targetPath) {
  const relative = path.relative(rootPath, targetPath);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('O pacote possui um caminho invalido e nao pode ser instalado.');
  }
}

async function writeChunk(stream, chunk) {
  if (stream.write(chunk)) return;
  await once(stream, 'drain');
}

async function streamBody(responseBody, onChunk) {
  if (responseBody && typeof responseBody.getReader === 'function') {
    const reader = responseBody.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) await onChunk(Buffer.from(value));
    }
    return;
  }

  for await (const chunk of responseBody) {
    await onChunk(Buffer.from(chunk));
  }
}

async function downloadZip(downloadUrl, destinationPath, onProgress) {
  const response = await fetch(downloadUrl);
  if (!response.ok || !response.body) {
    throw new Error(`Nao foi possivel baixar o pacote (${response.status}).`);
  }

  const totalBytes = Number(response.headers.get('content-length') || 0);
  let receivedBytes = 0;
  const output = fs.createWriteStream(destinationPath);

  try {
    await streamBody(response.body, async (chunk) => {
      receivedBytes += chunk.length;
      await writeChunk(output, chunk);

      const downloadPercent = totalBytes > 0 ? Math.round((receivedBytes / totalBytes) * 60) : 10;
      emitProgress(onProgress, {
        phase: 'downloading',
        percent: Math.max(2, Math.min(downloadPercent, 60)),
        transferredBytes: receivedBytes,
        totalBytes,
        message: 'Baixando pacote',
      });
    });
  } finally {
    output.end();
    await once(output, 'finish').catch(() => undefined);
  }
}

function cleanupEmptyDirectories(startDirectory, rootDirectory) {
  let current = startDirectory;
  const root = path.resolve(rootDirectory);

  while (current && current.startsWith(root) && current !== root) {
    if (!fs.existsSync(current)) {
      current = path.dirname(current);
      continue;
    }

    const items = fs.readdirSync(current);
    if (items.length > 0) break;

    fs.rmdirSync(current);
    current = path.dirname(current);
  }
}

async function removeInstalledCarset({ installation, gameDirectory, onProgress }) {
  const overridesDirectory = getOverridesDirectory(gameDirectory);
  const files = Array.isArray(installation?.installed_files) ? installation.installed_files : [];
  const uniqueFiles = [...new Set(files)].sort((a, b) => b.length - a.length);

  let removedCount = 0;
  const total = uniqueFiles.length || 1;

  for (const [index, relativeFile] of uniqueFiles.entries()) {
    const safeRelative = sanitizeArchiveEntryName(relativeFile);
    if (!safeRelative) continue;

    const destinationPath = path.join(overridesDirectory, ...safeRelative.split('/'));
    assertInsideRoot(overridesDirectory, destinationPath);

    if (fs.existsSync(destinationPath)) {
      fs.rmSync(destinationPath, { force: true });
      cleanupEmptyDirectories(path.dirname(destinationPath), overridesDirectory);
      removedCount += 1;
    }

    emitProgress(onProgress, {
      phase: 'removing',
      percent: Math.round(((index + 1) / total) * 100),
      current: index + 1,
      total,
      message: 'Removendo arquivos instalados',
    });
  }

  return { removedCount };
}

async function installCarsetPackage({ packageData, gameDirectory, existingInstallation, onProgress }) {
  const overridesDirectory = getOverridesDirectory(gameDirectory);
  fs.mkdirSync(overridesDirectory, { recursive: true });

  if (existingInstallation && Array.isArray(existingInstallation.installed_files) && existingInstallation.installed_files.length) {
    emitProgress(onProgress, {
      phase: 'preparing',
      percent: 1,
      message: 'Limpando versao anterior',
    });

    await removeInstalledCarset({
      installation: existingInstallation,
      gameDirectory,
      onProgress: (payload) => emitProgress(onProgress, payload),
    });
  }

  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'gridmasters-carset-'));
  const zipPath = path.join(tempDirectory, `${String(packageData.slug || packageData.id || 'carset')}.zip`);
  const installedFiles = [];

  try {
    emitProgress(onProgress, {
      phase: 'preparing',
      percent: 1,
      message: 'Preparando instalacao',
    });

    await downloadZip(packageData.download_url, zipPath, onProgress);

    const zip = new AdmZip(zipPath);
    const entries = zip.getEntries()
      .filter((entry) => !entry.isDirectory)
      .map((entry) => ({
        entry,
        relativePath: sanitizeArchiveEntryName(entry.entryName),
      }))
      .filter((entry) => entry.relativePath);

    if (!entries.length) {
      throw new Error('O pacote nao possui arquivos validos para instalar.');
    }

    const totalEntries = entries.length;
    emitProgress(onProgress, {
      phase: 'installing',
      percent: 60,
      current: 0,
      total: totalEntries,
      message: 'Extraindo arquivos',
    });

    for (const [index, item] of entries.entries()) {
      const destinationPath = path.join(overridesDirectory, ...item.relativePath.split('/'));
      assertInsideRoot(overridesDirectory, destinationPath);

      fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
      fs.writeFileSync(destinationPath, item.entry.getData());
      installedFiles.push(item.relativePath);

      const installPercent = 60 + Math.round(((index + 1) / totalEntries) * 40);
      emitProgress(onProgress, {
        phase: 'installing',
        percent: Math.min(installPercent, 100),
        current: index + 1,
        total: totalEntries,
        message: `Instalando ${path.basename(item.relativePath)}`,
      });
    }

    return {
      championship_id: Number(packageData.championship_id || packageData.id || 0),
      slug: String(packageData.slug || ''),
      name: String(packageData.name || 'Carset'),
      version: packageData.version || null,
      installed_at: new Date().toISOString(),
      install_root: overridesDirectory,
      installed_files: installedFiles,
      package_bytes: Number(packageData.package_bytes || 0),
      download_url: String(packageData.download_url || ''),
      manifest: packageData.manifest || {},
    };
  } catch (error) {
    if (installedFiles.length) {
      await removeInstalledCarset({
        installation: { installed_files: installedFiles },
        gameDirectory,
      }).catch(() => undefined);
    }

    throw error;
  } finally {
    fs.rmSync(tempDirectory, { recursive: true, force: true });
  }
}

module.exports = {
  INSTALL_TARGET,
  getOverridesDirectory,
  installCarsetPackage,
  removeInstalledCarset,
};
