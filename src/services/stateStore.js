const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const { isLocalCatalogUrl, isLocalPanelOrigin } = require('./carsetApi');

const DEFAULT_STATE = {
  resolvedCatalogUrl: '',
  resolvedPanelOrigin: '',
  gameDirectory: '',
  installations: {},
};

function getStateFilePath() {
  return path.join(app.getPath('userData'), 'state.json');
}

function ensureStateShape(value) {
  const raw = value && typeof value === 'object' ? value : {};
  const resolvedCatalogUrl = String(raw.resolvedCatalogUrl || '').trim();
  const resolvedPanelOrigin = String(raw.resolvedPanelOrigin || '').trim();

  return {
    resolvedCatalogUrl: isLocalCatalogUrl(resolvedCatalogUrl) ? '' : resolvedCatalogUrl,
    resolvedPanelOrigin: isLocalPanelOrigin(resolvedPanelOrigin) ? '' : resolvedPanelOrigin,
    gameDirectory: String(raw.gameDirectory || '').trim(),
    installations:
      raw.installations && typeof raw.installations === 'object' && !Array.isArray(raw.installations)
        ? raw.installations
        : {},
  };
}

function loadState() {
  const filePath = getStateFilePath();
  if (!fs.existsSync(filePath)) return ensureStateShape(DEFAULT_STATE);

  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return ensureStateShape(raw);
  } catch (error) {
    return ensureStateShape(DEFAULT_STATE);
  }
}

function saveState(nextState) {
  const filePath = getStateFilePath();
  const normalized = ensureStateShape(nextState);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(normalized, null, 2), 'utf8');
  return normalized;
}

module.exports = {
  DEFAULT_STATE,
  getStateFilePath,
  loadState,
  saveState,
};
