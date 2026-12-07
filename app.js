import { api, signIn, signOut, getSession, updatePassword } from './api.js';

const app = document.querySelector('#app');
const modal = document.querySelector('#modal');
const state = { me: null, lawyers: [], page: 0, search: '', status: '', view: 'dashboard', imports: [], documents: [], invites: [] };
let viewVersion = 0;
let toastTimer;
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const icons = {
  dashboard: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  documents: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
  create: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M12 11v7M8.5 14.5h7"/>',
  imports: '<path d="M8 2H5a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2h-3"/><rect x="8" y="1" width="8" height="5" rx="1"/><path d="m7 13 3 3 7-7"/>',
  invites: '<path d="M10 13a5 5 0 0 0 7 .1l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7-.1l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  audit: '<path d="M3 11a9 9 0 1 1 2.5 7M3 4v7h7M12 7v5l3 2"/>',
  account: '<circle cx="12" cy="8" r="4"/><path d="M4 22v-2a8 8 0 0 1 16 0v2"/>',
  lock: '<rect x="4" y="10" width="16" height="12" rx="2"/><path d="M8 10V6a4 4 0 0 1 8 0v4M12 15v3"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  logout: '<path d="M9 4H4v16h5M10 12h11m-4-4 4 4-4 4"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',
};
const icon = (name, css = '') => `<svg class="icon ${css}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.documents}</svg>`;
const labels = { dashboard: 'Resumen', documents: 'Documentos', create: 'Nuevo poder', imports: 'Clientes importados', invites: 'Enlaces para clientes', audit: 'Trazabilidad', account: 'Mi cuenta' };
const actions = { document_generated: 'Poder generado', document_downloaded: 'Descarga solicitada', document_voided: 'Poder anulado', invite_created: 'Enlace creado', invite_revoked: 'Enlace revocado', initial_import: 'Carga inicial de clientes', template_registered: 'Plantilla registrada', setup_completed: 'Administrador configurado', admin_created: 'Administrador creado', account_password_changed: 'Contraseña actualizada' };
const date = value => value ? new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '—';
const message = error => error?.message || 'No fue posible completar la operación. Intenta nuevamente.';
function toast(text) {
  const el = document.querySelector('#toast');
  clearTimeout(toastTimer); el.textContent = text; el.hidden = false;
  toastTimer = setTimeout(() => { el.hidden = true; }, 5000);
}
function formError(form, text) {
  const el = form.querySelector('[data-error]');
  if (el) { el.textContent = text; el.hidden = !text; if (text) el.focus(); }
}
function busy(form, yes) {
  const fieldset = form.querySelector('fieldset');
  if (fieldset) fieldset.disabled = yes;
  form.setAttribute('aria-busy', String(yes));
  const submit = form.querySelector('[type="submit"]');
  if (submit) { if (!submit.dataset.label) submit.dataset.label = submit.textContent; submit.textContent = yes ? 'Procesando…' : submit.dataset.label; }
}
const errorBox = () => '<div class="notice error" data-error role="alert" tabindex="-1" hidden></div>';
const loading = () => '<div class="loading" role="status"><span class="spinner" aria-hidden="true"></span>Cargando información…</div>';
const empty = (title, detail, action = '') => `<div class="empty">${icon('documents')}<h3>${escape(title)}</h3><p>${escape(detail)}</p>${action}</div>`;
const badge = (text, tone = '') => `<span class="badge ${tone}">${escape(text)}</span>`;
const brand = () => '<div class="brand"><span class="brand-symbol" aria-hidden="true">L<span>G</span></span><div><strong>LegalGrup</strong><small>GESTIÓN DOCUMENTAL</small></div></div>';
const lawyerOptions = selected => '<option value="">Selecciona un abogado</option>' + state.lawyers.filter(l => l.active).map(l => `<option value="${escape(l.code)}" ${l.code === selected ? 'selected' : ''}>${escape(l.code)} · ${escape(l.name)}</option>`).join('');
const formLabel = (label, name, value = '', attrs = '') => `<label>${escape(label)}<input name="${name}" value="${escape(value)}" ${attrs}></label>`;
function downloadFile(data) {
  if (!data.file || !data.filename) throw new Error('El archivo no está disponible. Solicita la descarga nuevamente.');
  const raw = Uint8Array.from(atob(data.file), c => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([raw], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
  const link = document.createElement('a'); link.href = url; link.download = data.filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
function publicLayout(content, eyebrow = 'UN ESPACIO PARA TU GESTIÓN') {
  app.innerHTML = `<div class="public-shell"><aside class="public-aside">${brand()}<div class="public-story"><span class="eyebrow">${escape(eyebrow)}</span><h1>Menos tareas.<br>Más claridad.</h1><p>Los datos de tus clientes se convierten en documentos. Cada paso queda registrado.</p><div class="story-line"></div><div class="story-features"><span>${icon('create')}Poderes en Word</span><span>${icon('audit')}Historial de cada gestión</span><span>${icon('lock')}Acceso autorizado</span></div></div><p class="aside-foot">LegalGrup · Gestión documental</p></aside><main id="main" class="public-main">${content}<footer>LegalGrup · Información de acceso restringido</footer></main></div>`;
}
function login(note = '') {
  state.me = null;
  publicLayout(`<div class="auth-card"><span class="eyebrow">BIENVENIDO</span><h2>Ingresa a tu espacio</h2><p class="intro">Consulta tus documentos y crea nuevos poderes desde un solo lugar.</p>${note ? `<div class="notice">${escape(note)}</div>` : ''}<form id="login-form">${errorBox()}<fieldset>${formLabel('Correo electrónico', 'email', '', 'type="email" autocomplete="username" required maxlength="254" placeholder="tu@correo.com"')}${formLabel('Contraseña', 'password', '', 'type="password" autocomplete="current-password" required maxlength="128"')}<button type="submit" class="button primary full">Ingresar al panel ${icon('arrow')}</button></fieldset></form><p class="small muted auth-help">El acceso está reservado a usuarios autorizados. Si aún no tienes una cuenta, solicita tu acceso al administrador.</p></div>`);
  document.querySelector('#login-form').addEventListener('submit', async event => {
    event.preventDefault(); const form = event.currentTarget; const data = new FormData(form); formError(form, ''); busy(form, true);
    try { await signIn(String(data.get('email')).trim(), String(data.get('password'))); await enterApp(); }
    catch (error) { formError(form, message(error)); busy(form, false); }
  });
}
function setup(token) {
  publicLayout(`<div class="auth-card"><span class="eyebrow">CONFIGURACIÓN INICIAL</span><h2>Activa tu administración</h2><p class="intro">Elige el correo y la contraseña con los que gestionarás LegalGrup.</p><form id="setup-form">${errorBox()}<fieldset>${formLabel('Correo del administrador', 'email', '', 'type="email" autocomplete="username" required maxlength="254"')}${formLabel('Nueva contraseña', 'password', '', 'type="password" autocomplete="new-password" minlength="12" maxlength="128" required')}<p class="field-help">Mínimo 12 caracteres. Utiliza una contraseña única.</p>${formLabel('Confirmar contraseña', 'confirm', '', 'type="password" autocomplete="new-password" minlength="12" maxlength="128" required')}<button class="button primary full" type="submit">Crear mi acceso ${icon('arrow')}</button></fieldset></form><p class="small muted">Este enlace de activación es personal y se utiliza una sola vez.</p></div>`, 'COMIENZA CON TODO EN ORDEN');
  document.querySelector('#setup-form').addEventListener('submit', async event => {
    event.preventDefault(); const form = event.currentTarget; const values = new FormData(form); formError(form, '');
    if (values.get('password') !== values.get('confirm')) return formError(form, 'Las contraseñas no coinciden.');
    busy(form, true);
    try {
      const email = String(values.get('email')).trim(), password = String(values.get('password'));
      await api('setup', { token, email, password });
      history.replaceState(null, '', location.pathname + location.search);
      try { await signIn(email, password); await enterApp(); }
      catch { login('Tu acceso fue creado. Ingresa con el correo y la contraseña que elegiste.'); }
    } catch (error) { formError(form, message(error)); busy(form, false); }
  });
}
async function clientPage(token) {
  publicLayout(`<div class="client-card"><span class="eyebrow">FORMULARIO DE CLIENTE</span><h2>Tu poder, en pocos pasos</h2><div id="client-content">${loading()}</div></div>`, 'DOCUMENTOS QUE AVANZAN CONTIGO');
  const content = document.querySelector('#client-content');
  try {
    const invitation = await api('invite_info', { token });
    content.innerHTML = `<p class="intro">Completa tus datos tal como aparecen en tu documento de identidad.</p><div class="case-info"><span>Abogado asignado</span><strong>${escape(invitation.lawyer_name)}</strong><span>Radicado</span><strong class="mono">${escape(invitation.radicado)}</strong><small>Enlace válido hasta el ${escape(date(invitation.expires_at))}.</small></div>${powerForm({}, true)}<div id="generation-result" aria-live="polite"></div>`;
    bindPowerForm(token);
  } catch (error) { content.innerHTML = `<div class="notice error" role="alert">${escape(message(error))}</div><p class="muted">Comunícate con el equipo de LegalGrup para solicitar un nuevo enlace.</p>`; }
}
async function enterApp() {
  const [me, lawyers] = await Promise.all([api('me'), api('lawyers')]);
  state.me = me; state.lawyers = lawyers; state.view = 'dashboard';
  renderShell(); await navigate('dashboard');
}
function renderShell() {
  const links = ['dashboard', 'documents', 'create', 'imports', 'invites', ...(state.me.role === 'admin' ? ['audit'] : [])];
  app.innerHTML = `<div class="workspace"><aside class="sidebar" id="sidebar">${brand()}<div class="sidebar-label">TU ESPACIO DE TRABAJO</div><nav aria-label="Navegación principal">${links.map(name => `<button class="nav-link" data-nav="${name}">${icon(name)}<span>${labels[name]}</span></button>`).join('')}</nav><div class="sidebar-bottom"><div class="workspace-label"><span class="presence"></span>Espacio privado de LegalGrup</div><button class="nav-link" data-nav="account">${icon('account')}<span>Mi cuenta</span></button><button class="nav-link" data-action="logout">${icon('logout')}<span>Cerrar sesión</span></button></div></aside><div class="workspace-body"><header class="topbar"><button class="icon-button menu-toggle" data-action="menu" aria-label="Abrir menú" aria-expanded="false">${icon('menu')}</button><div class="breadcrumb">LegalGrup <span>/</span> <strong id="breadcrumb-view">Resumen</strong></div><div class="account-chip"><span class="avatar">${escape(state.me.email?.[0]?.toUpperCase() || 'L')}</span><div><strong>${escape(state.me.role === 'admin' ? 'Administrador' : 'Operador')}</strong><small>${escape(state.me.email || '')}</small></div></div></header><main id="main" class="main-content" tabindex="-1"></main><footer class="workspace-footer">LegalGrup <span>·</span> Gestión documental con trazabilidad</footer></div></div>`;
}
function pageHeader(title, subtitle, extra = '') {
  return `<div class="page-heading"><div><span class="eyebrow">${escape(new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date()))}</span><h1>${escape(title)}</h1><p>${escape(subtitle)}</p></div>${extra}</div>`;
}
async function navigate(view, payload) {
  if (!state.me) return;
  state.view = view; const version = ++viewVersion;
  document.querySelector('#breadcrumb-view').textContent = labels[view] || 'Resumen';
  document.querySelectorAll('[data-nav]').forEach(el => { const active = el.dataset.nav === view; el.classList.toggle('active', active); if (active) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current'); });
  document.querySelector('#sidebar').classList.remove('open');
  document.querySelector('[data-action="menu"]').setAttribute('aria-expanded', 'false');
  const main = document.querySelector('#main'); main.innerHTML = loading();
  try {
    let html;
    if (view === 'dashboard') {
      const [metrics, latest] = await Promise.all([api('metrics'), api('list', { page: 0 })]);
      if (version !== viewVersion) return; state.documents = latest.rows;
      html = pageHeader('Cada documento, en su lugar.', 'Una vista clara de tus poderes y gestiones pendientes.', '<button class="button primary" data-nav="create">' + icon('create') + 'Crear un poder</button>') + `<div class="metrics">${[[metrics.total, 'Documentos creados', 'documents'], [metrics.active, 'Poderes activos', 'check'], [metrics.pending, 'Clientes por procesar', 'imports'], [metrics.issues, 'Filas por revisar', 'audit']].map(([value, label, name]) => `<article class="metric"><div class="metric-head"><span>${escape(label)}</span>${icon(name)}</div><strong>${Number(value || 0)}</strong><span class="metric-foot">${name === 'audit' ? 'Revisión de la carga inicial' : name === 'check' ? 'Disponibles para gestión' : name === 'imports' ? 'Datos de la carga inicial' : 'Historial conservado'}</span></article>`).join('')}</div><section class="workflow-banner"><div><span class="eyebrow">DEL DATO AL DOCUMENTO</span><h2>Un formulario. Un poder listo.</h2><p>Completa la información del cliente o crea un enlace para que la diligencie.</p></div><button class="button light" data-nav="invites">Crear enlace de cliente ${icon('arrow')}</button></section><section class="panel"><div class="panel-heading"><div><h2>Documentos recientes</h2><p>Las últimas gestiones de tu equipo.</p></div><button class="text-button" data-nav="documents">Ver todos ${icon('arrow')}</button></div>${documentTable(latest.rows.slice(0, 5))}</section><div class="help-strip">${icon('lock')}<p>Los documentos y datos de clientes requieren acceso autorizado. Las descargas y anulaciones quedan registradas.</p></div>`;
    } else if (view === 'documents') {
      const result = await api('list', { page: state.page, search: state.search, status: state.status });
      if (version !== viewVersion) return; state.documents = result.rows;
      html = pageHeader('Documentos', 'Consulta, descarga y revisa el historial de tus poderes.', '<button class="button primary" data-nav="create">' + icon('create') + 'Nuevo poder</button>') + `<section class="panel"><form id="search-form" class="search-bar"><label class="search-field">${icon('search')}<span class="sr-only">Buscar documentos</span><input name="search" value="${escape(state.search)}" placeholder="Nombre, cédula o radicado" maxlength="100"></label><label><span class="sr-only">Estado</span><select name="status"><option value="">Todos los estados</option><option value="generated" ${state.status === 'generated' ? 'selected' : ''}>Activos</option><option value="void" ${state.status === 'void' ? 'selected' : ''}>Anulados</option></select></label><button class="button secondary" type="submit">Buscar</button></form>${documentTable(result.rows)}<div class="pagination"><span>${Number(result.count || 0)} documentos · Página ${state.page + 1} de ${Math.max(1, Math.ceil((result.count || 0) / 25))}</span><div><button class="button small secondary" data-action="previous" ${state.page === 0 ? 'disabled' : ''}>Anterior</button><button class="button small secondary" data-action="next" ${(state.page + 1) * 25 >= result.count ? 'disabled' : ''}>Siguiente</button></div></div></section>`;
    } else if (view === 'create') {
      const row = payload;
      let existingClients = '';
      if (!row) {
        try {
          const records = await api('imports');
          if (version !== viewVersion) return;
          state.imports = records;
          const pending = records.filter(record => !record.document_id);
          existingClients = pending.length ? `<form id="existing-client-form" class="notice"><label>Usar un cliente ya registrado<select name="import_id" required><option value="">Selecciona el cliente del Excel</option>${pending.map(record => `<option value="${Number(record.id)}">${escape(record.original.nombre)} · ${escape(record.original.cedula || 'Sin cédula')}${record.issue ? ' · Por revisar' : ''}</option>`).join('')}</select></label><button type="submit" class="button secondary small">Cargar datos automáticamente</button><p class="small">Se completan el nombre, la cédula, la ciudad, el abogado y el radicado. También puedes registrar un cliente nuevo abajo.</p></form>` : '';
        } catch {
          existingClients = '<div class="notice">No se pudo cargar el listado de clientes. Puedes ingresar los datos manualmente o consultar <button type="button" class="text-button" data-nav="imports">Clientes importados</button>.</div>';
        }
      } else {
        existingClients = '<div class="button-row"><button type="button" class="button small secondary" data-nav="create">Registrar otro cliente</button></div>';
      }
      html = pageHeader(row ? 'Revisa los datos del cliente' : 'Crea un nuevo poder', 'Al guardar, se genera el Word y se registra la operación.') + `<div class="form-layout"><section class="panel form-panel"><h2>Información del cliente</h2><p class="muted">Completa todos los campos antes de generar el documento.</p>${existingClients}${row ? `<div class="notice ${row.issue ? 'warning' : ''}">Fila ${Number(row.source_row)} de la carga inicial. ${escape(row.issue || 'Verifica los datos antes de continuar.')} El registro original se conserva.</div>` : ''}${powerForm(row || {})}<div id="generation-result" aria-live="polite"></div></section><aside class="form-guide"><span class="guide-number">01—03</span><h3>Todo listo en tres pasos</h3><ol><li><strong>Revisa la identidad</strong><span>Nombre completo, cédula y ciudad de domicilio.</span></li><li><strong>Asigna el proceso</strong><span>Carga el cliente existente o pega su radicado completo. El contador indica cuántos dígitos faltan.</span></li><li><strong>Genera y descarga</strong><span>Obtén el poder en Word. Su historial queda en el panel.</span></li></ol><div class="guide-note">${icon('documents')}<p>Se utiliza la plantilla de poder registrada en LegalGrup. La fecha se toma de la hora de Colombia.</p></div></aside></div>`;
    } else if (view === 'imports') {
      const rows = await api('imports'); if (version !== viewVersion) return; state.imports = rows;
      html = pageHeader('Clientes importados', 'Revisa la carga inicial y convierte cada registro válido en un poder.') + `<div class="notice">Esta lista corresponde al Excel cargado inicialmente. Los cambios realizados en un Excel local no se sincronizan automáticamente. Para nuevos clientes utiliza «Nuevo poder» o un enlace individual.</div><section class="panel"><div class="panel-heading"><div><h2>Registros de la carga inicial</h2><p>${rows.length} filas · Los datos originales se conservan.</p></div></div><div class="table-scroll"><table><thead><tr><th>Fila</th><th>Cliente</th><th>Proceso</th><th>Revisión</th><th>Acción</th></tr></thead><tbody>${rows.map(row => `<tr><td class="muted">${Number(row.source_row)}</td><td><strong>${escape(row.original.nombre)}</strong><small>C.C. ${escape(row.original.cedula || 'Sin cédula')}</small></td><td><span class="mono">${escape(row.original.radicado)}</span><small>${escape(row.original.codigo_abogado)} · ${escape(row.original.ciudad)}</small></td><td>${row.document_id ? badge('Procesado', 'success') : row.issue ? badge('Por revisar', 'warning') : badge('Por generar', 'neutral')}${row.issue ? `<small class="issue-text">${escape(row.issue)}</small>` : ''}</td><td>${row.document_id ? `<button class="button small secondary" data-action="download" data-id="${escape(row.document_id)}">${icon('download')}Word</button>` : `<button class="button small secondary" data-action="review" data-id="${Number(row.id)}">Revisar y generar</button>`}</td></tr>`).join('')}</tbody></table></div></section>`;
    } else if (view === 'invites') {
      const rows = await api('invites'); if (version !== viewVersion) return; state.invites = rows;
      html = pageHeader('Enlaces para clientes', 'Invita a un cliente a completar sus datos y generar su poder.') + `<div class="form-layout"><section class="panel form-panel"><h2>Crear enlace individual</h2><p class="muted">Define el proceso y el abogado. El cliente completará sus datos personales.</p><form id="invite-form">${errorBox()}<fieldset>${formLabel('Radicado judicial', 'radicado', '', 'required maxlength="40" inputmode="numeric" placeholder="Pega el radicado completo" aria-describedby="invite-radicado-help"')}<p class="field-help" id="invite-radicado-help"><span data-radicado-count aria-live="polite"></span> · Puedes pegar el número con guiones.</p><label>Abogado asignado<select name="lawyer_code" required>${lawyerOptions('')}</select></label><button class="button primary" type="submit">${icon('invites')}Crear enlace</button></fieldset></form><div id="invite-result" aria-live="polite"></div></section><aside class="form-guide"><h3>Personal y de un solo uso</h3><p>El enlace vence 72 horas después de su creación. Al generar el poder, deja de aceptar nuevos envíos.</p><p>Copia el enlace y compártelo únicamente con el cliente correspondiente.</p><p class="small">El enlace completo se muestra al crearlo. Si lo pierdes, crea uno nuevo y revoca el anterior.</p></aside></div><section class="panel spaced"><div class="panel-heading"><h2>Enlaces recientes</h2></div>${rows.length ? `<div class="table-scroll"><table><thead><tr><th>Radicado / abogado</th><th>Creado</th><th>Vence</th><th>Estado</th><th>Acción</th></tr></thead><tbody>${rows.map(row => { const inactive = row.used_at || row.revoked_at || Date.parse(row.expires_at) <= Date.now(); return `<tr><td><span class="mono">${escape(row.radicado)}</span><small>${escape(row.lawyer_code)}</small></td><td>${escape(date(row.created_at))}</td><td>${escape(date(row.expires_at))}</td><td>${row.revoked_at ? badge('Revocado', 'neutral') : row.used_at ? badge('Utilizado', 'success') : inactive ? badge('Vencido', 'warning') : badge('Disponible', 'success')}</td><td>${!inactive && state.me.role === 'admin' ? `<button class="text-button danger-text" data-action="revoke" data-id="${escape(row.id)}">Revocar</button>` : '—'}</td></tr>`; }).join('')}</tbody></table></div>` : empty('Aún no hay enlaces', 'Crea el primer enlace desde el formulario.')}</section>`;
    } else if (view === 'audit') {
      const rows = await api('audit'); if (version !== viewVersion) return;
      html = pageHeader('Trazabilidad', 'Consulta las 200 operaciones más recientes del sistema.') + `<section class="panel">${auditTable(rows)}</section>`;
    } else if (view === 'account') {
      html = pageHeader('Mi cuenta', 'Administra la contraseña de tu acceso.') + `<section class="panel form-panel account-panel"><h2>Tu acceso a LegalGrup</h2><dl class="account-details"><dt>Correo</dt><dd>${escape(state.me.email)}</dd><dt>Rol</dt><dd>${state.me.role === 'admin' ? 'Administrador' : 'Operador'}</dd></dl><hr><h3>Cambiar contraseña</h3><form id="password-form">${errorBox()}<fieldset>${formLabel('Nueva contraseña', 'password', '', 'type="password" autocomplete="new-password" minlength="12" maxlength="128" required')}${formLabel('Confirmar contraseña', 'confirm', '', 'type="password" autocomplete="new-password" minlength="12" maxlength="128" required')}<p class="field-help">Utiliza al menos 12 caracteres.</p><button class="button primary" type="submit">Actualizar contraseña</button></fieldset></form></section>`;
    }
    if (version !== viewVersion) return;
    main.innerHTML = html || empty('Sección no disponible', 'Selecciona una opción del menú.');
    if (view === 'create') bindPowerForm(null, payload);
    bindPageForms();
  } catch (error) { if (version === viewVersion) main.innerHTML = `${pageHeader(labels[view] || 'LegalGrup', 'No pudimos cargar esta sección.')}<div class="notice error" role="alert">${escape(message(error))}</div><button class="button secondary" data-nav="${escape(view)}">Reintentar</button>`; }
}
function documentTable(rows) {
  if (!rows.length) return empty('No hay documentos para mostrar', 'Crea un poder o ajusta los filtros de búsqueda.', '<button class="button secondary" data-nav="create">Crear un poder</button>');
  return `<div class="table-scroll"><table><thead><tr><th>Cliente</th><th>Radicado / abogado</th><th>Creación</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>${rows.map(row => `<tr><td><strong>${escape(row.client_name)}</strong><small>C.C. ${escape(row.identification)} · ${escape(row.city)}</small></td><td><span class="mono">${escape(row.radicado)}</span><small>${escape(row.lawyer_name)}</small></td><td>${escape(date(row.created_at))}<small>${{ staff: 'Panel', invite: 'Cliente', import: 'Carga inicial' }[row.source] || escape(row.source)}</small></td><td>${badge(row.status === 'void' ? 'Anulado' : 'Activo', row.status === 'void' ? 'neutral' : 'success')}</td><td><div class="table-actions">${row.status !== 'void' || state.me.role === 'admin' ? `<button class="button small secondary" data-action="download" data-id="${escape(row.id)}">${icon('download')}Word</button>` : ''}<button class="text-button" data-action="history" data-id="${escape(row.id)}">Historial</button>${state.me.role === 'admin' && row.status !== 'void' ? `<button class="text-button danger-text" data-action="void" data-id="${escape(row.id)}">Anular</button>` : ''}</div></td></tr>`).join('')}</tbody></table></div>`;
}
function auditTable(rows) {
  if (!rows.length) return empty('Sin operaciones registradas', 'El historial aparecerá aquí cuando se realicen gestiones.');
  return `<div class="table-scroll"><table><thead><tr><th>Operación</th><th>Fecha y hora</th><th>Responsable</th><th>Detalle</th></tr></thead><tbody>${rows.map(row => `<tr><td><strong>${escape(actions[row.action] || row.action)}</strong>${row.document_id ? `<small class="mono">${escape(row.document_id)}</small>` : ''}</td><td>${escape(date(row.created_at))}</td><td>${escape({ staff: 'Equipo LegalGrup', client: 'Cliente por enlace', system: 'Sistema' }[row.actor_type] || row.actor_type)}${row.actor_id ? `<small class="mono">${escape(row.actor_id)}</small>` : ''}</td><td><details><summary>Ver detalle</summary><pre>${escape(JSON.stringify(row.details || {}, null, 2))}</pre></details></td></tr>`).join('')}</tbody></table></div>`;
}
function powerForm(row, isClient = false) {
  const data = row.original || {};
  return `<form id="power-form">${errorBox()}<fieldset><div class="form-grid">${formLabel('Nombre completo', 'client_name', data.nombre || '', 'required minlength="2" maxlength="150" autocomplete="name"')}${formLabel('Cédula de ciudadanía', 'identification', data.cedula || '', 'required inputmode="numeric" maxlength="30" autocomplete="off"')}${formLabel('Ciudad de domicilio', 'city', data.ciudad || '', 'required minlength="2" maxlength="100" autocomplete="address-level2"')}${!isClient ? `<div class="span-2">${formLabel('Radicado judicial', 'radicado', data.radicado || '', 'required inputmode="numeric" maxlength="40" placeholder="Pega el radicado completo" aria-describedby="radicado-help"')}<p class="field-help" id="radicado-help"><span data-radicado-count aria-live="polite"></span> · Ejemplo: 66001-31-05-001-2026-00001-00. Se permiten guiones y espacios.</p></div>` + `<label class="span-2">Abogado asignado<select name="lawyer_code" required>${lawyerOptions(data.codigo_abogado)}</select></label>` : ''}</div><label class="check-label"><input type="checkbox" name="accepted" required><span>${isClient ? 'Confirmo que revisé mis datos y autorizo su uso por LegalGrup para elaborar y gestionar este poder.' : 'Confirmo que revisé los datos del cliente, el radicado y el abogado asignado.'}</span></label><button class="button primary" type="submit">${icon('create')}Guardar y generar Word</button><p class="field-help">El documento se guarda en LegalGrup al generarlo. Todos los campos son obligatorios.</p></fieldset></form>`;
}
function radicadoDigits(value) { return String(value ?? '').replace(/[-\s]/g, ''); }
function radicadoError(value) {
  const digits = radicadoDigits(value);
  if (!/^\d*$/.test(digits)) return 'El radicado solo admite números, guiones y espacios.';
  return digits.length === 23 ? '' : 'El radicado contiene ' + digits.length + ' de 23 dígitos. ' + (digits.length < 23 ? 'Faltan ' + (23 - digits.length) + '.' : 'Sobran ' + (digits.length - 23) + '.');
}
function bindRadicadoCounter(form) {
  const field = form?.querySelector('[name="radicado"]');
  const counter = form?.querySelector('[data-radicado-count]');
  if (!field || !counter) return;
  const refresh = () => {
    const digits = radicadoDigits(field.value);
    const error = radicadoError(field.value);
    counter.textContent = /^\d*$/.test(digits) ? digits.length + ' / 23 dígitos' + (digits.length === 23 ? ' · Longitud correcta' : '') : 'Solo números, guiones y espacios';
    counter.classList.toggle('error-text', !!field.value && !!error);
  };
  field.addEventListener('input', refresh);
  refresh();
}
function bindPowerForm(token, row) {
  const form = document.querySelector('#power-form'); let requestId = crypto.randomUUID(); let result;
  bindRadicadoCounter(form);
  form.addEventListener('input', () => { requestId = crypto.randomUUID(); });
  form.addEventListener('submit', async event => {
    event.preventDefault(); const fields = new FormData(form); formError(form, '');
    const values = Object.fromEntries(fields);
    if (!/^\d{3,15}$/.test(String(values.identification).replace(/[. ]/g, ''))) return formError(form, 'Revisa la cédula: debe contener entre 3 y 15 números.');
    if (!token) {
      const invalidRadicado = radicadoError(values.radicado);
      if (invalidRadicado) return formError(form, invalidRadicado);
      values.radicado = radicadoDigits(values.radicado);
    }
    busy(form, true);
    try {
      result = await api(token ? 'client_generate' : 'generate', { ...values, token: token || undefined, import_id: row?.id || undefined, accepted: fields.get('accepted') === 'on', request_id: requestId });
      document.querySelector('#generation-result').innerHTML = `<div class="success-card">${icon('check')}<h3>Tu poder fue generado</h3><p>El documento quedó guardado en LegalGrup. Descarga el archivo Word para revisarlo.</p><p class="small mono">Referencia: ${escape(result.id)}</p><div class="button-row"><button class="button primary" id="result-download">${icon('download')}Descargar Word</button>${!token ? '<button class="button secondary" data-nav="documents">Ver documentos</button>' : ''}</div><p id="download-error" class="error-text" role="alert"></p></div>`;
      form.hidden = true;
      document.querySelector('#result-download').addEventListener('click', async event => {
        const button = event.currentTarget; button.disabled = true; document.querySelector('#download-error').textContent = '';
        try { downloadFile(token ? result : await api('download', { id: result.id })); }
        catch (error) { document.querySelector('#download-error').textContent = message(error); }
        finally { button.disabled = false; }
      });
    } catch (error) { formError(form, message(error)); busy(form, false); }
  });
}
function bindPageForms() {
  document.querySelector('#existing-client-form')?.addEventListener('submit', event => {
    event.preventDefault();
    const id = String(new FormData(event.currentTarget).get('import_id'));
    const selected = state.imports.find(row => String(row.id) === id && !row.document_id);
    if (!selected) return toast('Selecciona un cliente pendiente de procesar.');
    navigate('create', selected);
  });
  bindRadicadoCounter(document.querySelector('#invite-form'));
  document.querySelector('#search-form')?.addEventListener('submit', event => {
    event.preventDefault(); const fields = new FormData(event.currentTarget); state.search = String(fields.get('search')).trim(); state.status = String(fields.get('status')); state.page = 0; navigate('documents');
  });
  document.querySelector('#invite-form')?.addEventListener('submit', async event => {
    event.preventDefault(); const form = event.currentTarget; const fields = new FormData(form); formError(form, '');
    const invalidRadicado = radicadoError(fields.get('radicado'));
    if (invalidRadicado) return formError(form, invalidRadicado);
    fields.set('radicado', radicadoDigits(fields.get('radicado')));
    busy(form, true);
    try {
      const result = await api('invite_create', Object.fromEntries(fields));
      const url = new URL(location.href); url.hash = new URLSearchParams({ invite: result.token }).toString(); url.search = '';
      document.querySelector('#invite-result').innerHTML = `<div class="success-card compact"><h3>Enlace listo para compartir</h3><label>Enlace personal<input id="created-link" type="text" readonly value="${escape(url.href)}"></label><p class="small">Vence: ${escape(date(result.expires_at))}.</p><button class="button secondary" type="button" id="copy-link">Copiar enlace</button></div>`;
      document.querySelector('#copy-link').addEventListener('click', async () => {
        const input = document.querySelector('#created-link');
        try { await navigator.clipboard.writeText(input.value); toast('Enlace copiado.'); }
        catch { input.focus(); input.select(); toast('Seleccionamos el enlace. Cópialo con Ctrl+C o desde el menú del navegador.'); }
      });
      form.hidden = true;
    } catch (error) { formError(form, message(error)); busy(form, false); }
  });
  document.querySelector('#password-form')?.addEventListener('submit', async event => {
    event.preventDefault(); const form = event.currentTarget; const fields = new FormData(form); formError(form, '');
    if (fields.get('password') !== fields.get('confirm')) return formError(form, 'Las contraseñas no coinciden.');
    busy(form, true);
    try { await updatePassword(String(fields.get('password'))); form.reset(); toast('Contraseña actualizada.'); }
    catch (error) { formError(form, message(error)); }
    finally { busy(form, false); }
  });
}
function openModal(title, html, wide = false) {
  modal.classList.toggle('wide', wide);
  modal.innerHTML = `<div class="modal-heading"><h2 id="modal-title">${escape(title)}</h2><button class="icon-button" data-action="close-modal" aria-label="Cerrar ventana">×</button></div><div class="modal-content">${html}</div>`;
  modal.showModal();
}
async function doAction(button) {
  const { action, id } = button.dataset;
  if (action === 'menu') { const open = document.querySelector('#sidebar').classList.toggle('open'); button.setAttribute('aria-expanded', String(open)); return; }
  if (action === 'close-modal') { modal.close(); return; }
  if (action === 'logout') {
    button.disabled = true;
    try { await signOut(); state.me = null; state.documents = []; state.imports = []; state.invites = []; ++viewVersion; login(); }
    catch (error) { toast(message(error)); button.disabled = false; } return;
  }
  if (action === 'previous' || action === 'next') { state.page += action === 'next' ? 1 : -1; await navigate('documents'); return; }
  if (action === 'review') { await navigate('create', state.imports.find(row => String(row.id) === id)); return; }
  if (action === 'download') { button.disabled = true; try { downloadFile(await api('download', { id })); toast('Archivo Word listo para descargar.'); } catch (error) { toast(message(error)); } finally { button.disabled = false; } return; }
  if (action === 'history') {
    openModal('Historial del documento', loading(), true);
    try { const rows = await api('history', { id }); if (modal.open) modal.querySelector('.modal-content').innerHTML = auditTable(rows); }
    catch (error) { if (modal.open) modal.querySelector('.modal-content').innerHTML = `<div class="notice error">${escape(message(error))}</div>`; } return;
  }
  if (action === 'void') {
    const document = state.documents.find(row => row.id === id);
    openModal('Anular poder', `<p>El poder de <strong>${escape(document?.client_name || 'este cliente')}</strong> dejará de estar activo. Se conservarán el archivo y su historial.</p><form id="void-form">${errorBox()}<fieldset><label>Motivo de anulación<textarea name="reason" required minlength="5" maxlength="500" rows="4" placeholder="Explica por qué se anula este documento"></textarea></label><div class="button-row"><button class="button danger" type="submit">Confirmar anulación</button><button class="button secondary" type="button" data-action="close-modal">Cancelar</button></div></fieldset></form>`);
    modal.querySelector('#void-form').addEventListener('submit', async event => {
      event.preventDefault(); const form = event.currentTarget; const reason = String(new FormData(form).get('reason')); busy(form, true); formError(form, '');
      try { await api('void', { id, reason }); modal.close(); toast('El poder fue anulado y el motivo quedó registrado.'); await navigate(state.view); }
      catch (error) { formError(form, message(error)); busy(form, false); }
    }); return;
  }
  if (action === 'revoke') {
    openModal('Revocar enlace', '<p>El cliente ya no podrá utilizar este enlace. El historial de su creación se conserva.</p><form id="revoke-form">' + errorBox() + '<fieldset><div class="button-row"><button class="button danger" type="submit">Revocar enlace</button><button class="button secondary" type="button" data-action="close-modal">Cancelar</button></div></fieldset></form>');
    modal.querySelector('#revoke-form').addEventListener('submit', async event => {
      event.preventDefault(); const form = event.currentTarget; busy(form, true); formError(form, '');
      try { await api('invite_revoke', { id }); modal.close(); toast('Enlace revocado.'); await navigate('invites'); }
      catch (error) { formError(form, message(error)); busy(form, false); }
    });
  }
}
document.addEventListener('click', event => {
  const target = event.target instanceof Element ? event.target.closest('button') : null;
  if (!target || target.disabled) return;
  if (target.dataset.nav) { navigate(target.dataset.nav); return; }
  if (target.dataset.action) doAction(target).catch(error => toast(message(error)));
});
modal.addEventListener('click', event => { if (event.target === modal) { const bounds = modal.getBoundingClientRect(); if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) modal.close(); } });
async function boot() {
  const fragment = new URLSearchParams(location.hash.slice(1));
  if (fragment.has('setup')) { setup(fragment.get('setup')); return; }
  if (fragment.has('invite')) { await clientPage(fragment.get('invite')); return; }
  try { if (await getSession()) { await enterApp(); return; } } catch { /* Expired or unauthorized sessions return to login. */ }
  login();
}
function start() {
  boot().catch(error => { publicLayout(`<div class="auth-card"><h2>No pudimos iniciar LegalGrup</h2><div class="notice error" role="alert">${escape(message(error))}</div><p>Actualiza la página para intentarlo nuevamente.</p></div>`); });
}
window.addEventListener('hashchange', () => {
  const route = new URLSearchParams(location.hash.slice(1));
  if (route.has('setup') || route.has('invite')) start();
});
start();
