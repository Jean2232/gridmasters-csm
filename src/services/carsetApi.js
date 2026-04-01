const { DEFAULT_PANEL_ORIGINS, PRIMARY_PANEL_ORIGIN } = require('../config/catalog');

function normalizePanelOrigin(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';

  const withProtocol = /^https?:\/\//i.test(raw) ? raw : `http://${raw}`;
  const url = new URL(withProtocol);
  url.pathname = '/';
  url.search = '';
  url.hash = '';
  return url.toString().replace(/\/$/, '');
}

function buildCatalogUrlFromOrigin(origin) {
  const normalizedOrigin = normalizePanelOrigin(origin);
  if (!normalizedOrigin) return '';
  return `${normalizedOrigin}/api/carsets`;
}

function isLocalHostName(hostname) {
  const normalized = String(hostname || '').trim().toLowerCase();
  return normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '::1';
}

function isLocalPanelOrigin(origin) {
  const normalizedOrigin = normalizePanelOrigin(origin);
  if (!normalizedOrigin) return false;

  try {
    const url = new URL(normalizedOrigin);
    return isLocalHostName(url.hostname);
  } catch (error) {
    return false;
  }
}

function isLocalCatalogUrl(catalogUrl) {
  const normalizedCatalogUrl = normalizeCatalogUrl(catalogUrl);
  if (!normalizedCatalogUrl) return false;

  try {
    const url = new URL(normalizedCatalogUrl);
    return isLocalHostName(url.hostname);
  } catch (error) {
    return false;
  }
}

function normalizeCatalogUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';

  const withProtocol = /^https?:\/\//i.test(raw) ? raw : `http://${raw}`;
  const url = new URL(withProtocol);

  if (!/\/api\/carsets\/?$/i.test(url.pathname)) {
    url.pathname = `${url.pathname.replace(/\/+$/, '')}/api/carsets`;
  }

  url.pathname = url.pathname.replace(/\/{2,}/g, '/');
  url.search = '';
  url.hash = '';
  return url.toString();
}

async function fetchCarsetCatalog(catalogUrl, timeoutMs = 5000) {
  const normalizedCatalogUrl = normalizeCatalogUrl(catalogUrl);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(normalizedCatalogUrl, {
      headers: {
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Nao foi possivel carregar o catalogo (${response.status}).`);
    }

    const data = await response.json();
    return {
      catalogUrl: normalizedCatalogUrl,
      panelOrigin: buildPanelOriginFromCatalogUrl(normalizedCatalogUrl),
      generatedAt: data.generated_at || null,
      packages: Array.isArray(data.packages) ? data.packages : [],
    };
  } finally {
    clearTimeout(timeout);
  }
}

function buildPanelOriginFromCatalogUrl(catalogUrl) {
  const normalizedCatalogUrl = normalizeCatalogUrl(catalogUrl);
  if (!normalizedCatalogUrl) return '';
  const url = new URL(normalizedCatalogUrl);
  return `${url.protocol}//${url.host}`;
}

function buildCatalogCandidates(preferredCatalogUrl = '', preferredPanelOrigin = '') {
  const candidates = new Set();
  const primaryCatalogUrl = buildCatalogUrlFromOrigin(PRIMARY_PANEL_ORIGIN);

  if (primaryCatalogUrl) candidates.add(primaryCatalogUrl);

  const normalizedCatalogUrl = normalizeCatalogUrl(preferredCatalogUrl);
  if (normalizedCatalogUrl && !isLocalCatalogUrl(normalizedCatalogUrl)) candidates.add(normalizedCatalogUrl);

  const normalizedPanelOrigin = normalizePanelOrigin(preferredPanelOrigin);
  if (normalizedPanelOrigin && !isLocalPanelOrigin(normalizedPanelOrigin)) {
    const fromPanelOrigin = buildCatalogUrlFromOrigin(normalizedPanelOrigin);
    if (fromPanelOrigin) candidates.add(fromPanelOrigin);
  }

  for (const origin of DEFAULT_PANEL_ORIGINS) {
    const catalogUrl = buildCatalogUrlFromOrigin(origin);
    if (catalogUrl) candidates.add(catalogUrl);
  }

  return Array.from(candidates);
}

async function resolveCarsetCatalog(preferredCatalogUrl = '', preferredPanelOrigin = '') {
  const candidates = buildCatalogCandidates(preferredCatalogUrl, preferredPanelOrigin);
  const failures = [];

  for (const candidate of candidates) {
    try {
      const catalog = await fetchCarsetCatalog(candidate);
      return {
        ...catalog,
        triedCandidates: candidates,
      };
    } catch (error) {
      failures.push({
        candidate,
        error: String(error.message || 'Falha desconhecida'),
      });
    }
  }

  const fallbackCandidate = candidates[0] || buildCatalogUrlFromOrigin(PRIMARY_PANEL_ORIGIN);
  const details = failures.length
    ? ` Tentativas: ${failures.map((item) => `${item.candidate} -> ${item.error}`).join(' | ')}`
    : '';

  const error = new Error(`Nao foi possivel localizar o painel automaticamente.${details}`);
  error.failures = failures;
  error.candidate = fallbackCandidate;
  throw error;
}

module.exports = {
  buildCatalogCandidates,
  buildCatalogUrlFromOrigin,
  buildPanelOriginFromCatalogUrl,
  fetchCarsetCatalog,
  isLocalCatalogUrl,
  isLocalPanelOrigin,
  normalizeCatalogUrl,
  normalizePanelOrigin,
  resolveCarsetCatalog,
};
