const refs = {
  setupAlert: document.getElementById('setupAlert'),
  gamePathStatus: document.getElementById('gamePathStatus'),
  gameDirectoryValue: document.getElementById('gameDirectoryValue'),
  panelOriginValue: document.getElementById('panelOriginValue'),
  catalogUrlValue: document.getElementById('catalogUrlValue'),
  detectButton: document.getElementById('detectButton'),
  browseButton: document.getElementById('browseButton'),
  refreshButton: document.getElementById('refreshButton'),
  catalogError: document.getElementById('catalogError'),
  emptyState: document.getElementById('emptyState'),
  packagesGrid: document.getElementById('packagesGrid'),
  orphansSection: document.getElementById('orphansSection'),
  orphansGrid: document.getElementById('orphansGrid'),
  progressStrip: document.getElementById('progressStrip'),
  progressTitle: document.getElementById('progressTitle'),
  progressPercent: document.getElementById('progressPercent'),
  progressBar: document.getElementById('progressBar'),
  progressMeta: document.getElementById('progressMeta'),
  toast: document.getElementById('toast'),
};

const state = {
  snapshot: null,
  progress: null,
  busy: false,
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function formatBytes(value) {
  const bytes = Number(value || 0);
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let size = bytes;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index += 1;
  }
  return `${size.toFixed(size >= 100 || index === 0 ? 0 : 1)} ${units[index]}`;
}

function formatDateTime(value) {
  if (!value) return 'Sem data';
  try {
    return new Date(value).toLocaleString('pt-BR');
  } catch (error) {
    return String(value);
  }
}

function showToast(message, tone = 'good') {
  refs.toast.textContent = message;
  refs.toast.className = `toast ${tone}`;
  refs.toast.classList.remove('hidden');
  window.clearTimeout(showToast._timeout);
  showToast._timeout = window.setTimeout(() => refs.toast.classList.add('hidden'), 3600);
}

function buildPackageCard(pkg, { orphan = false } = {}) {
  const isInstalled = pkg.is_installed;
  const needsUpdate = pkg.needs_update;
  const hasBanner = !orphan && !!String(pkg.banner_url || '').trim();
  
  const installLabel = orphan ? 'Remover' : (isInstalled ? (needsUpdate ? 'Atualizar' : 'Reinstalar') : 'Instalar');
  
  // SVGs dos Badges
  const checkIcon = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
  const syncIcon = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"></polyline><polyline points="1 20 1 14 7 14"></polyline><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path></svg>`;

  let badgeHtml = '';
  if (orphan) {
    badgeHtml = `<div class="status-badge warn">${syncIcon} ARQUIVO LOCAL</div>`;
  } else if (isInstalled) {
    badgeHtml = `<div class="status-badge ${needsUpdate ? 'warn' : 'good'}">
                   ${needsUpdate ? `${syncIcon} Atualização Disp.` : `${checkIcon} Instalado`}
                 </div>`;
  } else {
    badgeHtml = `<div class="status-badge good" style="background: rgba(255,255,255,0.1); color: #fff; border-color: #555;">Disponível</div>`;
  }

  const mainBtnClass = (isInstalled && !needsUpdate && !orphan) ? 'btn-outline' : 'btn-red';

  return `
    <article class="gm-card ${orphan ? 'orphan' : ''}">
      <div class="card-hero">
        <div class="card-cover ${hasBanner ? 'has-image' : ''}">
          ${hasBanner
            ? `<img src="${escapeHtml(pkg.banner_url)}" alt="${escapeHtml(pkg.name)}" class="card-cover-image">`
            : '<div class="card-cover-fallback"></div>'}
        </div>
        <div class="card-hero-overlay"></div>
        <div class="card-hero-top">${badgeHtml}</div>
        <div class="game-tag">${escapeHtml(pkg.game || 'AUTOMOBILISTA 2')}</div>
      </div>

      <div class="card-body">
        <h3>${escapeHtml(pkg.name)}</h3>
        <p class="card-desc">${escapeHtml(pkg.description || (orphan ? 'Instalação local registrada neste computador.' : 'Pacote pronto para instalar no Automobilista 2.'))}</p>
        
        <div class="card-stats">
          <div>Tamanho<strong>${escapeHtml(formatBytes(pkg.package_bytes || 0))}</strong></div>
          <div style="text-align: right;">Carros/Arqs<strong>${escapeHtml(pkg.manifest?.car_count || 0)} / ${escapeHtml(pkg.manifest?.file_count || 0)}</strong></div>
        </div>

        <div class="card-actions">
          ${!orphan ? `<button class="btn ${mainBtnClass}" type="button" data-action="install" data-package-key="${escapeHtml(pkg.package_key)}">${escapeHtml(installLabel)}</button>` : ''}
          <button class="btn btn-outline" type="button" data-action="remove" data-package-key="${escapeHtml(pkg.package_key)}"${isInstalled ? '' : ' disabled'}>Remover</button>
        </div>
      </div>
    </article>
  `;
}

function renderSettings(snapshot) {
  refs.gameDirectoryValue.textContent = snapshot?.settings?.effectiveGameDirectory || 'Não definida';
  refs.panelOriginValue.textContent = snapshot?.settings?.resolvedPanelOrigin || 'Painel não localizado';
  refs.catalogUrlValue.textContent = snapshot?.settings?.resolvedCatalogUrl || '';

  const isValidGame = snapshot?.settings?.isGameDirectoryValid;
  const isPanelValid = !!snapshot?.settings?.resolvedPanelOrigin;

  refs.gamePathStatus.textContent = isValidGame ? 'Detectada' : 'Pendente';
  refs.gamePathStatus.className = `status-badge ${isValidGame ? 'good' : 'warn'}`;

  if (isValidGame && isPanelValid) {
    refs.setupAlert.classList.add('hidden');
  } else {
    refs.setupAlert.classList.remove('hidden');
  }

  refs.detectButton.disabled = state.busy;
  refs.browseButton.disabled = state.busy;
}

function renderCatalog(snapshot) {
  const packages = snapshot?.catalog?.packages || [];
  const orphans = snapshot?.catalog?.orphanInstallations || [];
  const error = String(snapshot?.catalog?.error || '').trim();

  refs.catalogError.textContent = error;
  refs.catalogError.classList.toggle('hidden', !error);

  const hasPackages = packages.length > 0;
  refs.emptyState.classList.toggle('hidden', hasPackages || !!error);

  refs.packagesGrid.innerHTML = packages.map((pkg) => buildPackageCard(pkg)).join('');
  
  refs.orphansSection.classList.toggle('hidden', orphans.length === 0);
  refs.orphansGrid.innerHTML = orphans.map((pkg) => buildPackageCard(pkg, { orphan: true })).join('');
}

function renderProgress() {
  const progress = state.progress;
  if (!progress) {
    refs.progressStrip.classList.add('hidden');
    return;
  }

  refs.progressStrip.classList.remove('hidden');
  refs.progressTitle.textContent = progress.message || 'Processando';
  refs.progressPercent.textContent = `${Math.round(progress.percent || 0)}%`;
  refs.progressBar.style.width = `${Math.round(progress.percent || 0)}%`;

  const details = [];
  if (progress.phase) details.push(`Etapa: ${progress.phase}`);
  if (progress.current && progress.total) details.push(`Arquivos: ${progress.current}/${progress.total}`);
  if (progress.transferredBytes) {
    details.push(
      progress.totalBytes
        ? `Download: ${formatBytes(progress.transferredBytes)} / ${formatBytes(progress.totalBytes)}`
        : `Download: ${formatBytes(progress.transferredBytes)}`
    );
  }
  refs.progressMeta.textContent = details.join(' • ') || 'Aguardando';
}

function setBusy(nextBusy) {
  state.busy = !!nextBusy;
  refs.detectButton.disabled = state.busy;
  refs.browseButton.disabled = state.busy;
  refs.refreshButton.disabled = state.busy;
}

function render(snapshot = state.snapshot) {
  if (!snapshot) return;
  state.snapshot = snapshot;
  renderSettings(snapshot);
  renderCatalog(snapshot);
  renderProgress();
}

async function refreshSnapshot(loader) {
  try {
    setBusy(true);
    const snapshot = await loader();
    render(snapshot);
    return snapshot;
  } finally {
    setBusy(false);
  }
}

async function bootstrap() {
  await refreshSnapshot(() => window.gridmastersDesktop.bootstrap());
}

// Listeners dos Botões da Interface Principal
refs.detectButton.addEventListener('click', async () => {
  try {
    await refreshSnapshot(() => window.gridmastersDesktop.detectGameDirectory());
    showToast('Pasta do Automobilista 2 detectada com sucesso.', 'good');
  } catch (error) {
    showToast(error.message || 'Não encontrei a pasta do jogo automaticamente.', 'bad');
  }
});

refs.browseButton.addEventListener('click', async () => {
  try {
    await refreshSnapshot(() => window.gridmastersDesktop.pickGameDirectory());
    showToast('Pasta do jogo atualizada.', 'good');
  } catch (error) {
    showToast(error.message || 'Não foi possível usar a pasta escolhida.', 'bad');
  }
});

refs.refreshButton.addEventListener('click', async () => {
  try {
    await refreshSnapshot(() => window.gridmastersDesktop.refresh());
    showToast('Catálogo atualizado.', 'good');
  } catch (error) {
    showToast(error.message || 'Não foi possível atualizar o catálogo.', 'bad');
  }
});

document.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-action]');
  if (!button || state.busy) return;

  const packageKey = button.getAttribute('data-package-key');
  const action = button.getAttribute('data-action');
  if (!packageKey || !action) return;

  try {
    if (action === 'install') {
      state.progress = { packageKey, phase: 'preparing', percent: 1, message: 'Preparando instalação' };
      renderProgress();
      const snapshot = await refreshSnapshot(() => window.gridmastersDesktop.installCarset(packageKey));
      state.progress = null;
      render(snapshot);
      showToast('Pacote instalado com sucesso.', 'good');
      return;
    }

    if (action === 'remove') {
      state.progress = { packageKey, phase: 'removing', percent: 1, message: 'Preparando remoção' };
      renderProgress();
      const snapshot = await refreshSnapshot(() => window.gridmastersDesktop.removeCarset(packageKey));
      state.progress = null;
      render(snapshot);
      showToast('Pacote removido com sucesso.', 'good');
    }
  } catch (error) {
    state.progress = null;
    renderProgress();
    showToast(error.message || 'Não foi possível concluir a operação.', 'bad');
  }
});

window.gridmastersDesktop.onProgress((payload) => {
  state.progress = payload;
  renderProgress();

  if (payload?.phase === 'complete') {
    window.setTimeout(() => {
      state.progress = null;
      renderProgress();
    }, 1200);
  }
});

// --- LISTENERS DOS BOTÕES DE MINIMIZAR/FECHAR ---
document.getElementById('btnMinimize').addEventListener('click', () => window.gridmastersDesktop.minimize());
document.getElementById('btnMaximize').addEventListener('click', () => window.gridmastersDesktop.maximize());
document.getElementById('btnClose').addEventListener('click', () => window.gridmastersDesktop.close());

// --- INICIALIZA O APP (Faz os pacotes aparecerem) ---
bootstrap().catch((error) => {
  showToast(error.message || 'Não foi possível iniciar o app.', 'bad');
});
