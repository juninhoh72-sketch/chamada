'use strict';

const driveScope = 'https://www.googleapis.com/auth/drive.file';
const driveFiles = 'https://www.googleapis.com/drive/v3/files';
const driveTag = 'caderno-chamada-v2';
const driveConfigKey = 'caderno-chamada-drive-config';
const driveStampKey = 'caderno-chamada-drive-stamp';
const defaultTheme = 'dark';
const readSetting = key => {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
};
let driveConfig = readSetting(driveConfigKey) || {};
let driveStamp = readSetting(driveStampKey);
let driveSession, driveTimer, expiryTimer, identityScript;
let lastAttempt = 0;
let driveBusy = false;
let driveMessage = '';
let driveSnapshots = null;
let activeDigest = '';
let snapshotVersion = 0;
let localSnapshot = '';
let theme = readSetting('caderno-chamada-theme') || defaultTheme;

function applyTheme() {
  document.documentElement.dataset.theme = theme;
  const toggle = $('#theme');
  toggle.textContent = theme === 'dark' ? '☀ Claro' : '☾ Escuro';
  toggle.setAttribute('aria-label', theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro');
  $('meta[name="theme-color"]').content = theme === 'dark' ? '#101a18' : '#f5f8f5';
}
$('#theme').onclick = () => {
  theme = theme === 'dark' ? 'light' : 'dark';
  applyTheme();
  try { localStorage.setItem('caderno-chamada-theme', JSON.stringify(theme)); } catch {}
};
applyTheme();

function loadIdentity() {
  if (!navigator.onLine || window.google?.accounts?.oauth2 || identityScript) return;
  identityScript = document.createElement('script');
  identityScript.src = 'https://accounts.google.com/gsi/client';
  identityScript.async = true;
  identityScript.onerror = () => { identityScript.remove(); identityScript = null; };
  document.head.append(identityScript);
}

function connected() {
  return driveSession && Date.now() < driveSession.expires;
}

function driveStatus() {
  if (!driveConfig.client) return 'Drive desativado';
  if (driveBusy) return 'Processando Google Drive…';
  if (!navigator.onLine) return 'Sem internet · registro local';
  if (!connected()) return 'Drive precisa de autorização';
  if (!state?.classes.length && !state?.lessons.length) return 'Drive autorizado · caderno vazio';
  if (!activeDigest || activeDigest !== driveStamp?.digest) return 'Cópia no Drive pendente';
  return 'Cópia no Drive atualizada';
}

function updateDrivePanel() {
  const headerStatus = $('#drive-status');
  if (headerStatus) headerStatus.textContent = driveStatus();
  const panel = $('#drive-panel');
  if (!panel) return;
  let stamp = 'Nenhuma cópia confirmada neste tablet.';
  if (driveStamp) stamp = 'Última cópia confirmada no Drive em ' + format(driveStamp.time) + '.';
  panel.innerHTML = `<div class="panel drive-card">
    <div class="bar"><h2>Google Drive</h2><span class="badge">${esc(driveStatus())}</span></div>
    <p>Cria cópias datadas quando o app está aberto, conectado à internet e com o Drive autorizado.</p>
    <p>${esc(stamp)}${driveConfig.email ? ' · ' + esc(driveConfig.email) : ''}</p>
    <div class="controls">
      ${driveConfig.client ? '<button data-drive="connect">Autorizar Drive</button>' : ''}
      ${connected() ? '<button class="primary" data-drive="backup">Fazer backup agora</button><button data-drive="list">Ver cópias do Drive</button>' : ''}
      ${!driveConfig.client ? '<button class="primary" data-drive="setup">Configurar Drive</button>' : !driveConfig.account ? '<button data-drive="setup">Editar ID do cliente</button>' : ''}
    </div>
    ${driveMessage ? `<p role="status">${esc(driveMessage)}</p>` : ''}
    ${driveSnapshots ? '<h3>Cópias no Drive</h3>' + (driveSnapshots.length ? driveSnapshots.map((copy, index) => `<div class="row line"><span>${esc(format(localDate(new Date(copy.createdTime))))}</span><button data-drive="restore" data-copy="${index}">Restaurar</button></div>`).join('') : '<p>Nenhuma cópia encontrada nessa conta.</p>') : ''}
    </div>`;
  if (driveBusy) panel.querySelectorAll('button').forEach(button => { button.disabled = true; });
}

async function driveRequest(session, url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { ...options.headers, Authorization: 'Bearer ' + session.token },
    signal: AbortSignal.timeout(30000)
  });
  if (response.status === 401) {
    if (driveSession === session) { driveSession = null; driveSnapshots = null; }
    throw Error('A autorização do Drive venceu. Toque em Autorizar Drive para retomar as cópias.');
  }
  if (!response.ok) {
    throw Error('O Drive não confirmou a operação (' + response.status + '). Os dados locais continuam no tablet.');
  }
  return response.json();
}

async function listDriveFiles(session, query, fields, limit = 40) {
  const params = new URLSearchParams({
    q: query + ' and trashed = false',
    fields: 'files(' + fields + '),nextPageToken',
    pageSize: String(limit),
    orderBy: 'createdTime desc',
    spaces: 'drive'
  });
  const files = [];
  // Limit the in-app list of copies. Older copies remain available as JSON files in Drive.
  do {
    const page = await driveRequest(session, driveFiles + '?' + params);
    files.push(...page.files);
    if (!page.nextPageToken) break;
    params.set('pageToken', page.nextPageToken);
  } while (files.length < limit);
  return files.slice(0, limit);
}

async function getDriveFolder(session) {
  if (session.folder) return session.folder;
  const mimeType = 'application/vnd.google-apps.folder';
  const query = `mimeType = '${mimeType}' and appProperties has {key='caderno' and value='${driveTag}'}`;
  const folders = await listDriveFiles(session, query, 'id', 1);
  const folder = folders[0] || await driveRequest(session, driveFiles + '?fields=id', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Backups do Caderno de Chamada', mimeType, appProperties: { caderno: driveTag } })
  });
  session.folder = folder.id;
  return folder.id;
}

async function backupToDrive(force = false) {
  if (driveBusy || !connected() || !navigator.onLine || !activeDigest || !localSnapshot) return;
  if (!state.classes.length && !state.lessons.length) {
    if (force) { driveMessage = 'Cadastre uma turma ou restaure uma cópia antes de fazer backup.'; updateDrivePanel(); }
    return;
  }
  if (!force && activeDigest === driveStamp?.digest) return;
  const session = driveSession;
  const snapshot = localSnapshot;
  const digest = activeDigest;
  const time = localDate();
  lastAttempt = Date.now();
  driveBusy = true;
  updateDrivePanel();
  try {
    const folder = await getDriveFolder(session);
    const boundary = 'caderno-' + crypto.randomUUID();
    const fileName = 'chamada-' + time.replace(':', 'h') + '-' + boundary.slice(-8) + '.json';
    const metadata = { name: fileName, parents: [folder], mimeType: 'application/json', appProperties: { caderno: driveTag } };
    const body = [
      '--' + boundary, 'Content-Type: application/json; charset=UTF-8', '', JSON.stringify(metadata),
      '--' + boundary, 'Content-Type: application/json; charset=UTF-8', '', snapshot,
      '--' + boundary + '--', ''
    ].join('\r\n');
    await driveRequest(session, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
      method: 'POST',
      headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
      body
    });
    driveStamp = { time, digest };
    try { localStorage.setItem(driveStampKey, JSON.stringify(driveStamp)); } catch {}
    driveMessage = 'Cópia salva no Google Drive.';
    driveSnapshots = null;
  } catch (error) {
    driveMessage = error.message || 'Falha de conexão. Uma nova tentativa será feita quando possível.';
  } finally {
    driveBusy = false;
    updateDrivePanel();
    scheduleDriveBackup();
  }
}

function scheduleDriveBackup() {
  clearTimeout(driveTimer);
  if (!connected() || !navigator.onLine || !activeDigest || activeDigest === driveStamp?.digest || driveBusy) return;
  if (!state?.classes.length && !state?.lessons.length) return;
  driveTimer = setTimeout(() => backupToDrive(), Math.max(6000, 120000 - (Date.now() - lastAttempt)));
}

function refreshDriveSnapshot() {
  if (!state) { updateDrivePanel(); return; }
  const snapshot = JSON.stringify(state);
  if (snapshot === localSnapshot) { updateDrivePanel(); return; }
  const version = ++snapshotVersion;
  localSnapshot = snapshot;
  activeDigest = '';
  updateDrivePanel();
  crypto.subtle.digest('SHA-256', new TextEncoder().encode(snapshot)).then(bytes => {
    if (version !== snapshotVersion) return;
    activeDigest = Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');
    updateDrivePanel();
    scheduleDriveBackup();
  }).catch(() => { driveMessage = 'Abra o app no endereço HTTPS para usar o backup do Drive.'; updateDrivePanel(); });
}

function authorizeDrive() {
  if (!navigator.onLine) throw Error('Conecte-se à internet para autorizar o Drive.');
  if (!window.google?.accounts?.oauth2) {
    loadIdentity();
    throw Error('O Google ainda está carregando. Aguarde alguns segundos e toque em Autorizar Drive novamente.');
  }
  const client = google.accounts.oauth2.initTokenClient({
    client_id: driveConfig.client,
    scope: driveScope,
    hint: driveConfig.email || '',
    callback: async token => {
      if (token.error || !google.accounts.oauth2.hasGrantedAllScopes(token, driveScope)) {
        driveMessage = 'Autorize o acesso aos arquivos de backup para conectar o Drive.';
        updateDrivePanel();
        return;
      }
      const session = { token: token.access_token, expires: Date.now() + Number(token.expires_in) * 1000 - 15000 };
      driveBusy = true;
      updateDrivePanel();
      try {
        const { user } = await driveRequest(session, 'https://www.googleapis.com/drive/v3/about?fields=user(permissionId,emailAddress)');
        if (driveConfig.account && user.permissionId !== driveConfig.account) throw Error('Selecione a conta já vinculada: ' + driveConfig.email);
        driveConfig = { ...driveConfig, account: user.permissionId, email: user.emailAddress };
        localStorage.setItem(driveConfigKey, JSON.stringify(driveConfig));
        driveSession = session;
        driveSnapshots = null;
        driveMessage = 'Drive autorizado. Cópias automáticas ativas enquanto a autorização estiver válida.';
        clearTimeout(expiryTimer);
        expiryTimer = setTimeout(() => { driveSession = null; driveSnapshots = null; updateDrivePanel(); }, Math.max(0, session.expires - Date.now()));
      } catch (error) { driveMessage = error.message; }
      finally { driveBusy = false; updateDrivePanel(); scheduleDriveBackup(); }
    },
    error_callback: () => { driveMessage = 'Não foi possível abrir a autorização do Google. Toque em Autorizar Drive para tentar novamente.'; updateDrivePanel(); }
  });
  client.requestAccessToken({ prompt: 'select_account' });
}

async function driveAction(button) {
  switch (button.dataset.drive) {
    case 'setup':
      modal('Configurar Google Drive', '<p>Cole o ID do cliente OAuth criado para este endereço no Google Cloud. Use apenas o ID do cliente.</p>' +
        input('ID do cliente OAuth', 'client', 'text', driveConfig.client || '', 'autocomplete="off" autocapitalize="none"'), async form => {
        const client = textValue(form, 'client');
        if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(client)) throw Error('Confira o ID do cliente do Google.');
        driveConfig = { client };
        localStorage.setItem(driveConfigKey, JSON.stringify(driveConfig));
        loadIdentity();
        updateDrivePanel();
      });
      break;
    case 'connect': authorizeDrive(); break;
    case 'backup': await backupToDrive(true); break;
    case 'list':
      driveSnapshots = await listDriveFiles(driveSession,
        `mimeType = 'application/json' and appProperties has {key='caderno' and value='${driveTag}'}`, 'id,createdTime');
      driveMessage = '';
      break;
    case 'restore': {
      const copy = driveSnapshots?.[Number(button.dataset.copy)];
      if (!copy) break;
      const book = await driveRequest(driveSession, driveFiles + '/' + encodeURIComponent(copy.id) + '?alt=media');
      if (!validBackup(book)) throw Error('O arquivo do Drive não contém um backup válido.');
      confirmRestore(book, 'Restaurar cópia do Drive?');
      break;
    }
  }
}

document.addEventListener('click', async event => {
  const button = event.target.closest('[data-drive]');
  if (!button || driveBusy) return;
  const reading = ['list', 'restore'].includes(button.dataset.drive);
  if (reading) { driveBusy = true; updateDrivePanel(); }
  try { await driveAction(button); }
  catch (error) { driveMessage = error.message; }
  finally {
    if (reading) driveBusy = false;
    updateDrivePanel();
    scheduleDriveBackup();
  }
});
window.addEventListener('online', () => { if (driveConfig.client) loadIdentity(); updateDrivePanel(); scheduleDriveBackup(); });
window.addEventListener('offline', () => { updateDrivePanel(); scheduleDriveBackup(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { updateDrivePanel(); scheduleDriveBackup(); } });
if (driveConfig.client) loadIdentity();
refreshDriveSnapshot();
