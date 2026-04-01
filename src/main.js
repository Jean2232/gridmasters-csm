const { app, BrowserWindow, dialog, ipcMain, shell, nativeImage } = require('electron');
const path = require('path');
const { fetchCarsetCatalog, resolveCarsetCatalog } = require('./services/carsetApi');
const { getOverridesDirectory, installCarsetPackage, removeInstalledCarset } = require('./services/installer');
const { loadState, saveState } = require('./services/stateStore');
const {
  detectAutomobilista2Directory,
  isValidGameDirectory,
  normalizeGameDirectory,
} = require('./services/steamLocator');

let mainWindow = null;
let activeOperation = null;

function getAppIconPath() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'assets', 'gm.ico');
  }

  return path.join(__dirname, '..', 'build', 'icon.ico');
}

function emitProgress(payload) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('carsets:progress', payload);
}

function createWindow() {
  const iconPath = getAppIconPath();
  const appIcon = nativeImage.createFromPath(iconPath);

  mainWindow = new BrowserWindow({
    width: 1480,
    height: 960,
    minWidth: 1180,
    minHeight: 760,
    backgroundColor: '#050505',
    autoHideMenuBar: true,
    frame: false, // Remove a barra padrão do Windows
    icon: appIcon.isEmpty() ? iconPath : appIcon,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

function normalizeInstallationRecord(record) {
  if (!record || typeof record !== 'object') return null;

  const installedFiles = Array.isArray(record.installed_files) ? record.installed_files : [];
  return {
    ...record,
    installed_files: installedFiles,
    installed_files_count: installedFiles.length,
  };
}

function getEffectiveGameDirectory(state, detectedGameDirectory) {
  const saved = normalizeGameDirectory(state.gameDirectory);
  if (saved) return saved;

  const detected = normalizeGameDirectory(detectedGameDirectory);
  return detected || '';
}

async function buildSnapshot(preloadedState = null) {
  let state = preloadedState ? saveState(preloadedState) : loadState();
  const detectedGameDirectory = detectAutomobilista2Directory();
  const effectiveGameDirectory = getEffectiveGameDirectory(state, detectedGameDirectory);

  if (!state.gameDirectory && effectiveGameDirectory) {
    state = saveState({
      ...state,
      gameDirectory: effectiveGameDirectory,
    });
  }

  let catalogError = '';
  let catalogGeneratedAt = null;
  let catalogPackages = [];
  let connectedCatalogUrl = state.resolvedCatalogUrl || '';
  let connectedPanelOrigin = state.resolvedPanelOrigin || '';

  try {
    const catalog = await resolveCarsetCatalog(state.resolvedCatalogUrl, state.resolvedPanelOrigin);
    catalogGeneratedAt = catalog.generatedAt;
    catalogPackages = catalog.packages;
    connectedCatalogUrl = catalog.catalogUrl;
    connectedPanelOrigin = catalog.panelOrigin;
    state = saveState({
      ...state,
      resolvedCatalogUrl: connectedCatalogUrl,
      resolvedPanelOrigin: connectedPanelOrigin,
    });
  } catch (error) {
    catalogError = String(error.message || 'Nao foi possivel carregar o catalogo.');
  }

  const installationMap = state.installations || {};
  const packageKeysInCatalog = new Set();

  const packages = catalogPackages.map((pkg) => {
    const packageKey = String(pkg.championship_id || pkg.id);
    packageKeysInCatalog.add(packageKey);
    const installation = normalizeInstallationRecord(installationMap[packageKey]);
    const installedVersion = installation?.version || null;
    const remoteVersion = pkg.version || null;

    return {
      ...pkg,
      package_key: packageKey,
      is_installed: !!installation,
      needs_update: !!installation && !!remoteVersion && !!installedVersion && remoteVersion !== installedVersion,
      installation,
    };
  });

  const orphanInstallations = Object.entries(installationMap)
    .filter(([packageKey]) => !packageKeysInCatalog.has(String(packageKey)))
    .map(([packageKey, installation]) => {
      const normalized = normalizeInstallationRecord(installation);
      return {
        id: Number(packageKey) || packageKey,
        championship_id: Number(packageKey) || packageKey,
        package_key: String(packageKey),
        slug: normalized?.slug || String(packageKey),
        name: normalized?.name || `Pacote ${packageKey}`,
        version: normalized?.version || null,
        is_installed: true,
        is_orphan: true,
        installation: normalized,
        manifest: normalized?.manifest || {},
      };
    });

  return {
    settings: {
      resolvedCatalogUrl: connectedCatalogUrl,
      resolvedPanelOrigin: connectedPanelOrigin,
      gameDirectory: state.gameDirectory,
      detectedGameDirectory: detectedGameDirectory || '',
      effectiveGameDirectory,
      overridesDirectory: effectiveGameDirectory ? getOverridesDirectory(effectiveGameDirectory) : '',
      isGameDirectoryValid: !!effectiveGameDirectory && isValidGameDirectory(effectiveGameDirectory),
      activeOperation,
    },
    catalog: {
      generatedAt: catalogGeneratedAt,
      error: catalogError,
      packages,
      orphanInstallations,
      count: packages.length,
    },
  };
}

async function withExclusiveOperation(name, work) {
  if (activeOperation) {
    throw new Error('Ja existe uma operacao em andamento. Aguarde a etapa atual terminar.');
  }

  activeOperation = name;
  try {
    const result = await work();
    activeOperation = null;
    return result;
  } catch (error) {
    activeOperation = null;
    throw error;
  }
}

// --- CONTROLES DA JANELA CUSTOMIZADA (FRAMELESS) ---
ipcMain.on('window-minimize', () => {
  if (mainWindow) mainWindow.minimize();
});

ipcMain.on('window-maximize', () => {
  if (mainWindow) {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  }
});

ipcMain.on('window-close', () => {
  if (mainWindow) mainWindow.close();
});
// ---------------------------------------------------

ipcMain.handle('app:bootstrap', async () => buildSnapshot());
ipcMain.handle('carsets:refresh', async () => buildSnapshot());

ipcMain.handle('game:detect', async () => {
  const detectedGameDirectory = detectAutomobilista2Directory();
  if (!detectedGameDirectory) {
    throw new Error('Nao encontrei o Automobilista 2 automaticamente no Steam.');
  }

  const state = saveState({
    ...loadState(),
    gameDirectory: detectedGameDirectory,
  });

  return buildSnapshot(state);
});

ipcMain.handle('game:pick-directory', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Selecione a pasta do Automobilista 2',
    properties: ['openDirectory'],
  });

  if (result.canceled || !result.filePaths.length) {
    return buildSnapshot();
  }

  const selectedDirectory = normalizeGameDirectory(result.filePaths[0]);
  if (!selectedDirectory) {
    throw new Error('Selecione a pasta raiz do Automobilista 2.');
  }

  const state = saveState({
    ...loadState(),
    gameDirectory: selectedDirectory,
  });

  return buildSnapshot(state);
});

ipcMain.handle('shell:open-path', async (_event, payload = {}) => {
  const targetPath = String(payload.targetPath || '').trim();
  if (!targetPath) return false;

  const result = await shell.openPath(targetPath);
  if (result) {
    throw new Error('Nao foi possivel abrir a pasta selecionada.');
  }

  return true;
});

ipcMain.handle('carsets:install', async (_event, payload = {}) =>
  withExclusiveOperation('install', async () => {
    const state = loadState();
    const effectiveGameDirectory = getEffectiveGameDirectory(state, detectAutomobilista2Directory());

    if (!effectiveGameDirectory) {
      throw new Error('Escolha a pasta do Automobilista 2 antes de instalar um pacote.');
    }

    const catalog = await resolveCarsetCatalog(state.resolvedCatalogUrl, state.resolvedPanelOrigin);
    const packageKey = String(payload.packageKey || '').trim();
    const packageData = catalog.packages.find((pkg) => String(pkg.championship_id || pkg.id) === packageKey);

    if (!packageData) {
      throw new Error('Nao encontrei esse pacote no catalogo atual.');
    }

    const existingInstallation = state.installations?.[packageKey] || null;

    emitProgress({
      packageKey,
      phase: 'preparing',
      percent: 1,
      message: `Preparando ${packageData.name}`,
    });

    const installationRecord = await installCarsetPackage({
      packageData,
      gameDirectory: effectiveGameDirectory,
      existingInstallation,
      onProgress: (progress) =>
        emitProgress({
          packageKey,
          ...progress,
        }),
    });

    const nextState = saveState({
      ...state,
      resolvedCatalogUrl: catalog.catalogUrl,
      resolvedPanelOrigin: catalog.panelOrigin,
      gameDirectory: effectiveGameDirectory,
      installations: {
        ...(state.installations || {}),
        [packageKey]: installationRecord,
      },
    });

    emitProgress({
      packageKey,
      phase: 'complete',
      percent: 100,
      message: `${packageData.name} instalado com sucesso`,
    });

    return buildSnapshot(nextState);
  })
);

ipcMain.handle('carsets:remove', async (_event, payload = {}) =>
  withExclusiveOperation('remove', async () => {
    const state = loadState();
    const packageKey = String(payload.packageKey || '').trim();
    const installation = state.installations?.[packageKey];

    if (!installation) {
      throw new Error('Nao existe instalacao local registrada para esse pacote.');
    }

    const effectiveGameDirectory = getEffectiveGameDirectory(state, detectAutomobilista2Directory());
    if (!effectiveGameDirectory) {
      throw new Error('Nao encontrei a pasta do Automobilista 2 para remover o pacote.');
    }

    emitProgress({
      packageKey,
      phase: 'removing',
      percent: 1,
      message: `Removendo ${installation.name || packageKey}`,
    });

    await removeInstalledCarset({
      installation,
      gameDirectory: effectiveGameDirectory,
      onProgress: (progress) =>
        emitProgress({
          packageKey,
          ...progress,
        }),
    });

    const nextInstallations = { ...(state.installations || {}) };
    delete nextInstallations[packageKey];

    const nextState = saveState({
      ...state,
      gameDirectory: effectiveGameDirectory,
      installations: nextInstallations,
    });

    emitProgress({
      packageKey,
      phase: 'complete',
      percent: 100,
      message: `${installation.name || packageKey} removido com sucesso`,
    });

    return buildSnapshot(nextState);
  })
);

app.whenReady().then(() => {
  app.setAppUserModelId('com.gridmasters.carset-installer');
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
