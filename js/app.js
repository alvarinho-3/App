/*
 * app.js — Interfaz de usuario. Usa Finance (cálculos) y Store (guardado local).
 */
(function () {
  'use strict';
  const F = window.Finance;
  const S = window.Store;
  const APP_VERSION = '1.0.0';

  /* ------------------------------------------------------------ Utilidades */
  const $ = (sel, el) => (el || document).querySelector(sel);
  const $$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
  const icon = (id) => '<svg aria-hidden="true"><use href="#' + id + '"/></svg>';
  const ICON = { debit: 'i-bank', credit: 'i-card', payment: 'i-pay', income: 'i-in', refund: 'i-refund' };
  const TYPE_BTN = { debit: 'Débito', credit: 'Crédito', income: 'Ingreso', payment: 'Pagar tarjeta', refund: 'Devolución' };
  const FORM_ORDER = ['debit', 'credit', 'income', 'payment', 'refund'];
  const SAVED_MSG = { debit: 'Compra con débito registrada', credit: 'Compra con crédito registrada', payment: 'Pago de tarjeta registrado', income: 'Ingreso registrado', refund: 'Devolución registrada' };

  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(navigator.userAgent);
  const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

  let data;
  let loadError = null;
  const ui = {
    view: 'home',
    filters: { type: 'all', category: 'all', q: '' },
    installPrompt: null,
    updating: false,
    sheetHistory: false,
    dismissed: readUiPrefs().dismissed || {},
  };

  function readUiPrefs() { try { return JSON.parse(localStorage.getItem('finanzas-pwa:ui') || '{}'); } catch (e) { return {}; } }
  function dismiss(key) {
    ui.dismissed[key] = Date.now();
    try { localStorage.setItem('finanzas-pwa:ui', JSON.stringify({ dismissed: ui.dismissed })); } catch (e) { /* ignorar */ }
    renderBanners();
  }

  const cur = () => data.settings.currency;
  const fmt = (c, o) => F.formatMoney(c, cur(), o);
  const sym = () => F.CURRENCIES[cur()].symbol;
  const amountPlaceholder = () => (cur() === 'EUR' ? '0,00' : '0');

  function shortDate(iso) {
    const t = F.todayISO();
    if (iso === t) return 'Hoy';
    const y = new Date(); y.setDate(y.getDate() - 1);
    if (iso === F.todayISO(y)) return 'Ayer';
    const s = F.formatDate(iso);
    return iso.slice(0, 4) === t.slice(0, 4) ? s.slice(0, s.lastIndexOf(' ')) : s;
  }
  function dateTime(isoTs) {
    if (!isoTs) return '—';
    const d = new Date(isoTs);
    if (isNaN(d)) return '—';
    return F.formatDate(F.todayISO(d)) + ', ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  function daysSince(isoTs) { return isoTs ? Math.floor((Date.now() - new Date(isoTs).getTime()) / 86400000) : Infinity; }

  /** Guarda el nuevo estado. Si el dispositivo no tiene espacio, no cambia nada. */
  function commit(next) {
    const prev = data;
    data = next;
    try { S.save(data); } catch (e) {
      data = prev;
      toast('No se pudo guardar: el almacenamiento del dispositivo está lleno.', 'error');
      return false;
    }
    applyTheme();
    render();
    return true;
  }

  /* --------------------------------------------------- Textos de movimientos */
  function methodLabel(m) {
    if (m.type === 'debit') return 'Tarjeta de débito';
    if (m.type === 'credit') return 'Tarjeta de crédito';
    if (m.type === 'refund') return m.method === 'credit' ? 'Abono a tarjeta de crédito' : 'Abono a cuenta (débito)';
    if (m.type === 'payment') return 'Desde la cuenta bancaria';
    return 'Cuenta bancaria';
  }
  function signed(m) {
    const g = F.TYPES[m.type].group;
    if (g === 'expense') return '-' + fmt(m.amount);
    if (g === 'income') return '+' + fmt(m.amount);
    return fmt(m.amount);
  }
  function deltaText(v) { return v === 0 ? 'Sin cambios' : fmt(v, { plus: true }); }

  function movementRow(m, period, opts) {
    const o = opts || {};
    const p = period || data.period;
    const cat = F.effectiveCategory(p, m);
    const sub = [m.type === 'payment' ? null : cat, o.hideDate ? null : shortDate(m.date)].filter(Boolean).join(' · ');
    const title = m.description || (m.type === 'payment' ? 'Pago de tarjeta' : cat || F.TYPES[m.type].label);
    const inner =
      '<span class="m-ico">' + icon(ICON[m.type]) + '</span>' +
      '<span class="m-main"><span class="m-title">' + esc(title) + '</span><span class="m-sub">' + esc(sub) + '</span></span>' +
      '<span class="m-amount">' + esc(signed(m)) + '<small>' + esc(F.TYPES[m.type].short) + '</small></span>';
    if (o.readonly) return '<li><div class="mrow t-' + m.type + '">' + inner + '</div></li>';
    return '<li><button type="button" class="mrow t-' + m.type + '" data-action="detail" data-id="' + esc(m.id) + '">' + inner + '</button></li>';
  }

  /* --------------------------------------------------------------- Render */
  function render() {
    document.title = data.settings.appName;
    $('#appTitle').textContent = data.settings.appName;
    if (!data.period) { showSetup(); return; }
    $('#setup').hidden = true;
    $('#setup').innerHTML = '';
    $('#app').hidden = false;
    $('#periodChip').textContent = 'Desde ' + shortDate(data.period.startDate);
    renderHome();
    renderHistory();
    renderMonth();
    renderSettings();
    showView(ui.view, true);
  }

  function showView(view, silent) {
    ui.view = view;
    $$('.view').forEach((v) => { v.hidden = v.dataset.view !== view; });
    $$('.tab').forEach((t) => { if (t.dataset.view === view) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current'); });
    if (!silent) window.scrollTo({ top: 0 });
  }

  function renderBanners() {
    if (!data.period) return;
    const out = [];
    if (loadError) {
      out.push(banner('i-alert', 'Atención', esc(loadError), '<button class="link" data-action="import">Importar respaldo</button><button class="link" data-action="dismiss-error">Cerrar</button>'));
    }
    if (!isStandalone() && isIOS && !ui.dismissed.iosInstall) {
      out.push(banner('i-phone', 'Instálala en tu iPhone', 'En Safari toca <b>Compartir</b> y luego <b>Agregar a inicio</b>. Importante: los datos de Safari y los de la app instalada son independientes, así que instálala antes de empezar a registrar (o pasa tus datos con un respaldo).', '<button class="link" data-action="dismiss" data-key="iosInstall">Entendido</button>', 'info'));
    }
    if (ui.installPrompt && !isStandalone() && !ui.dismissed.install) {
      out.push(banner('i-phone', 'Instala la aplicación', 'Ábrela desde tu pantalla de inicio y úsala sin conexión.', '<button class="link" data-action="install">Instalar</button><button class="link" data-action="dismiss" data-key="install">Ahora no</button>', 'info'));
    }
    const total = data.period.movements.length + data.history.length;
    const days = daysSince(data.settings.lastBackup);
    const snooze = ui.dismissed.backup && Date.now() - ui.dismissed.backup < 3 * 86400000;
    if (total >= 5 && days > 14 && !snooze) {
      const when = data.settings.lastBackup ? 'Tu último respaldo fue hace ' + days + ' días.' : 'Aún no has hecho ningún respaldo.';
      out.push(banner('i-db', 'Haz un respaldo', when + ' Tus datos solo existen en este dispositivo.', '<button class="link" data-action="export-json">Respaldar ahora</button><button class="link" data-action="dismiss" data-key="backup">Más tarde</button>'));
    }
    $('#banners').innerHTML = out.join('');
  }
  function banner(ic, title, body, actions, cls) {
    return '<div class="banner ' + (cls || '') + '">' + icon(ic) + '<div class="b-body"><b>' + esc(title) + '</b>' + body + (actions ? '<div class="b-actions">' + actions + '</div>' : '') + '</div></div>';
  }

  function renderHome() {
    const p = data.period;
    const b = F.computeBalances(p);
    const s = F.summarize(p);
    renderBanners();
    $('#availAmount').textContent = fmt(b.available);
    $('.hero').classList.toggle('negative', b.available < 0);
    $('#heroFormula').textContent = b.available < 0
      ? 'Estás gastando más de lo que tienes'
      : 'Saldo bancario ' + fmt(b.bank) + ' − deuda ' + fmt(b.debt);
    $('#bankAmount').textContent = fmt(b.bank);
    $('#bankAmount').classList.toggle('neg', b.bank < 0);
    $('#debtAmount').textContent = fmt(b.debt);

    $('#spentSince').textContent = 'desde ' + shortDate(p.startDate).toLowerCase();
    $('#spentTotal').textContent = fmt(s.spent);
    const split = [
      ['Débito', s.debit], ['Crédito', s.credit],
    ];
    if (s.refunds) split.push(['Devoluciones', -s.refunds]);
    split.push(['Ingresos', s.income]);
    $('#spentSplit').innerHTML = split.map((x) => '<span>' + x[0] + ' <b>' + esc(fmt(x[1])) + '</b></span>').join('');
    const top = s.categories.slice(0, 6);
    const max = top.length ? top[0].amount : 1;
    $('#catBars').innerHTML = top.length
      ? top.map((c) => '<div class="bar-row"><span>' + esc(c.name) + '</span><span class="amt">' + esc(fmt(c.amount)) + '</span><div class="bar"><i style="width:' + Math.max(2, Math.round((c.amount / max) * 100)) + '%"></i></div></div>').join('')
      : '<div class="empty small">Aún no hay gastos en este período.</div>';

    const recent = F.sortMovements(p.movements).slice(0, 5);
    $('#recentList').innerHTML = recent.length
      ? recent.map((m) => movementRow(m)).join('')
      : '<li class="empty">' + icon('i-list') + '<div>Sin movimientos todavía.<br>Toca <b>+</b> para registrar el primero.</div></li>';
  }

  function categoryOptions(includeAll) {
    const set = new Set(data.settings.categories);
    data.period.movements.forEach((m) => set.add(F.effectiveCategory(data.period, m)));
    const list = Array.from(set).filter(Boolean).sort((a, b) => a.localeCompare(b, 'es'));
    return (includeAll ? ['all'] : []).concat(list);
  }

  function renderHistory() {
    const f = ui.filters;
    const typeSel = $('#fType');
    typeSel.innerHTML = '<option value="all">Todos los tipos</option>' + F.TYPE_KEYS.map((t) => '<option value="' + t + '">' + esc(F.TYPES[t].label) + '</option>').join('');
    typeSel.value = f.type;
    const cats = categoryOptions(true);
    if (!cats.includes(f.category)) f.category = 'all';
    $('#fCat').innerHTML = cats.map((c) => '<option value="' + esc(c) + '">' + (c === 'all' ? 'Todas las categorías' : esc(c)) + '</option>').join('');
    $('#fCat').value = f.category;
    if ($('#fQuery').value !== f.q) $('#fQuery').value = f.q;
    renderHistoryList();
  }

  function renderHistoryList() {
    const f = ui.filters;
    const p = data.period;
    const q = f.q.trim().toLowerCase();
    const list = F.sortMovements(p.movements).filter((m) =>
      (f.type === 'all' || m.type === f.type) &&
      (f.category === 'all' || F.effectiveCategory(p, m) === f.category) &&
      (!q || (m.description || '').toLowerCase().includes(q) || (m.category || '').toLowerCase().includes(q)));
    const filtered = f.type !== 'all' || f.category !== 'all' || q;
    let meta = list.length + (list.length === 1 ? ' movimiento' : ' movimientos') + ' desde el ' + F.formatDate(p.startDate, { long: true });
    if (filtered && list.length) {
      const expenses = list.filter((m) => F.TYPES[m.type].group === 'expense').reduce((a, m) => a + m.amount, 0);
      const incomes = list.filter((m) => F.TYPES[m.type].group === 'income').reduce((a, m) => a + m.amount, 0);
      meta += ' · Gastos ' + fmt(expenses) + (incomes ? ' · Entradas ' + fmt(incomes) : '');
    }
    $('#historyMeta').textContent = meta;
    if (!list.length) {
      $('#historyList').innerHTML = '<div class="empty">' + icon('i-search') + '<div>' + (filtered ? 'Ningún movimiento coincide con los filtros.' : 'Aún no hay movimientos en este período.') + '</div></div>';
      return;
    }
    const groups = [];
    for (const m of list) {
      const g = groups[groups.length - 1];
      if (g && g.date === m.date) g.items.push(m); else groups.push({ date: m.date, items: [m] });
    }
    $('#historyList').innerHTML = groups.map((g) =>
      '<div class="day-head">' + esc(shortDate(g.date) === 'Hoy' || shortDate(g.date) === 'Ayer' ? shortDate(g.date) + ' · ' + F.formatDate(g.date) : F.formatDate(g.date, { long: true })) + '</div>' +
      '<div class="day-group"><ul class="mlist">' + g.items.map((m) => movementRow(m, p, { hideDate: true })).join('') + '</ul></div>').join('');
  }

  function summaryGrid(s, current) {
    const cell = (label, v, cls, wide) => '<div class="sum' + (wide ? ' wide' : '') + '"><div class="sum-label">' + label + '</div><div class="sum-val ' + (cls || '') + '">' + esc(fmt(v)) + '</div></div>';
    return '<div class="sum-grid">' +
      cell('Saldo bancario inicial', s.initialBank) +
      cell('Deuda inicial', s.initialDebt, 'warn') +
      cell('Ingresos', s.income, 'pos') +
      cell('Gastos con débito', s.debit, 'neg') +
      cell('Compras con crédito', s.credit, 'neg') +
      cell('Pagos de tarjeta', s.payment) +
      cell('Devoluciones', s.refunds, 'pos') +
      cell('Gasto neto', s.spent, 'neg') +
      cell(current ? 'Saldo bancario actual' : 'Saldo bancario final', s.finalBank, s.finalBank < 0 ? 'neg' : '') +
      cell(current ? 'Deuda actual' : 'Deuda final', s.finalDebt, 'warn') +
      cell('Dinero disponible', s.available, s.available < 0 ? 'neg' : 'pos', true) +
      '</div>';
  }

  function renderMonth() {
    const p = data.period;
    const s = F.summarize(p);
    let html = '<p class="muted small" style="margin:-8px 6px 14px">Período iniciado el ' + esc(F.formatDate(p.startDate, { long: true })) + ' · ' + s.count + ' movimientos</p>';
    html += summaryGrid(s, true);
    html += '<div class="stack" style="margin-bottom:26px">' +
      '<button class="btn btn-primary" data-action="close-month">' + icon('i-cal') + 'Cierre mensual / Nuevo mes</button>' +
      '<div class="btn-row"><button class="btn" data-action="edit-initial">' + icon('i-edit') + 'Saldos iniciales</button>' +
      '<button class="btn" data-action="export-csv">' + icon('i-down') + 'CSV del mes</button></div></div>';
    html += '<div class="set-group"><h2>Períodos anteriores</h2>';
    if (!data.history.length) {
      html += '<div class="set-card muted small">Cuando hagas el cierre mensual, los meses anteriores aparecerán aquí con su resumen.</div>';
    } else {
      html += '<div class="day-group"><ul class="mlist">' + data.history.map((h, i) =>
        '<li><button type="button" class="mrow t-payment" data-action="archived" data-index="' + i + '">' +
        '<span class="m-ico">' + icon('i-archive') + '</span>' +
        '<span class="m-main"><span class="m-title">' + esc(F.formatDate(h.startDate) + ' – ' + F.formatDate(h.endDate)) + '</span>' +
        '<span class="m-sub">' + h.movements.length + ' movimientos · gasto neto ' + esc(fmt(h.summary.spent)) + '</span></span>' +
        '<span class="m-amount" style="color:var(--muted)">' + icon('i-chev') + '</span></button></li>').join('') + '</ul></div>';
    }
    html += '</div>';
    $('#monthContent').innerHTML = html;
  }

  function renderSettings() {
    const st = data.settings;
    const seg = (name, value, opts) => '<div class="seg" role="group">' + opts.map((o) =>
      '<button type="button" data-action="' + name + '" data-value="' + o[0] + '" aria-pressed="' + (o[0] === value) + '">' + o[1] + '</button>').join('') + '</div>';
    const backupTxt = st.lastBackup ? dateTime(st.lastBackup) + ' (hace ' + daysSince(st.lastBackup) + ' días)' : 'Nunca';
    let install;
    if (isStandalone()) install = '<div class="set-desc" style="margin:0">✅ La aplicación está instalada y funciona sin conexión.</div>';
    else if (ui.installPrompt) install = '<div class="set-desc">Instálala para abrirla desde tu pantalla de inicio y usarla sin conexión.</div><button class="btn btn-primary" data-action="install">' + icon('i-phone') + 'Instalar aplicación</button>';
    else if (isIOS) install = '<div class="set-desc" style="margin:0">En <b>Safari</b>: toca <b>Compartir</b> (cuadro con flecha) → <b>Agregar a inicio</b> → <b>Agregar</b>.<br><br>⚠️ Los datos de Safari y de la app instalada son independientes: si ya registraste datos aquí, exporta un respaldo e impórtalo dentro de la app instalada.</div>';
    else install = '<div class="set-desc" style="margin:0">En <b>Chrome</b> (Android/Samsung): menú <b>⋮</b> → <b>Instalar aplicación</b> o <b>Agregar a pantalla principal</b>.<br>En <b>Samsung Internet</b>: menú → <b>Añadir página a</b> → <b>Pantalla de inicio</b>.<br>En un computador con Chrome o Edge: icono de instalar en la barra de direcciones.</div>';

    $('#settingsContent').innerHTML =
      '<div class="set-group"><h2>Apariencia</h2><div class="set-card">' +
        '<div class="label" style="margin-bottom:8px">Tema</div>' +
        seg('theme', st.theme, [['auto', 'Automático'], ['light', 'Claro'], ['dark', 'Oscuro']]) +
        '<div class="label" style="margin:16px 0 8px">Nombre de la aplicación</div>' +
        '<form class="inline-form" data-form="appname"><input class="input" name="appName" maxlength="30" value="' + esc(st.appName) + '" aria-label="Nombre de la aplicación"><button class="btn btn-sm btn-primary" type="submit">Guardar</button></form>' +
      '</div></div>' +

      '<div class="set-group"><h2>Moneda</h2><div class="set-card">' +
        seg('currency', st.currency, [['EUR', 'Euro (€)'], ['CLP', 'Peso chileno ($)']]) +
        '<div class="set-desc" style="margin-bottom:0">Ejemplo: ' + esc(fmt(125050000)) + '. Cambiar la moneda no convierte importes; solo cambia cómo se muestran.</div>' +
      '</div></div>' +

      '<div class="set-group"><h2>Categorías</h2><div class="set-card">' +
        '<div class="cats">' + st.categories.map((c, i) => '<span class="cat-chip">' + esc(c) + '<button type="button" data-action="del-cat" data-index="' + i + '" aria-label="Eliminar ' + esc(c) + '">' + icon('i-x') + '</button></span>').join('') + '</div>' +
        '<form class="inline-form" data-form="addcat"><input class="input" name="cat" maxlength="40" placeholder="Nueva categoría" aria-label="Nueva categoría"><button class="btn btn-sm btn-primary" type="submit">Añadir</button></form>' +
      '</div></div>' +

      '<div class="set-group"><h2>Respaldos</h2><div class="set-card">' +
        '<div class="set-row"><span class="muted small">Último respaldo</span><b class="small">' + esc(backupTxt) + '</b></div>' +
        '<div class="set-desc">El respaldo JSON contiene todo (ajustes, mes actual y meses cerrados). Guárdalo en Archivos, Google Drive o envíatelo por correo.</div>' +
        '<div class="stack">' +
          '<button class="btn btn-primary" data-action="export-json">' + icon('i-down') + 'Exportar respaldo (JSON)</button>' +
          '<button class="btn" data-action="import">' + icon('i-up') + 'Importar respaldo</button>' +
          '<div class="btn-row"><button class="btn btn-sm" data-action="export-csv">CSV mes actual</button><button class="btn btn-sm" data-action="export-csv-all">CSV todo</button></div>' +
        '</div>' +
      '</div></div>' +

      '<div class="set-group"><h2>Instalación</h2><div class="set-card">' + install + '</div></div>' +

      '<div class="set-group"><h2>Almacenamiento local</h2><div class="set-card">' +
        '<div class="set-row"><span class="muted small">Datos de la app</span><b class="small" id="stUsed">' + esc(formatBytes(S.usedBytes())) + '</b></div>' +
        '<div class="set-row"><span class="muted small">Espacio del navegador</span><b class="small" id="stQuota">…</b></div>' +
        '<div class="set-row"><span class="muted small">Protección contra borrado</span><b class="small" id="stPersist">…</b></div>' +
        '<div class="set-row"><span class="muted small">Movimientos guardados</span><b class="small">' + (data.period.movements.length + data.history.reduce((a, h) => a + h.movements.length, 0)) + '</b></div>' +
        '<div class="set-desc" style="margin-bottom:0">Todo se guarda solo en este navegador de este dispositivo. Si borras los datos de navegación o desinstalas la app, se pierden: por eso conviene exportar respaldos.</div>' +
      '</div></div>' +

      '<div class="set-group"><h2>Privacidad</h2><div class="set-card"><div class="privacy" style="margin:0">' + icon('i-shield') +
        '<span>Sin cuentas, sin contraseñas, sin publicidad ni rastreadores. La app no se conecta a bancos ni envía tus datos a ningún servidor. Cada persona que la instale tiene sus propios datos en su propio teléfono.</span></div></div></div>' +

      '<div class="set-group"><h2>Zona peligrosa</h2><div class="set-card">' +
        '<div class="set-desc" style="margin-top:0">Borra todos los movimientos, períodos y ajustes de este dispositivo. No se puede deshacer.</div>' +
        '<button class="btn btn-ghost-danger" data-action="reset">' + icon('i-trash') + 'Borrar todos los datos</button>' +
      '</div></div>' +
      '<p class="muted small" style="text-align:center">' + esc(st.appName) + ' · versión ' + APP_VERSION + '</p>';

    fillStorageInfo();
  }

  function formatBytes(b) {
    if (b < 1024) return b + ' B';
    if (b < 1048576) return (b / 1024).toFixed(1).replace('.', ',') + ' KB';
    if (b < 1073741824) return (b / 1048576).toFixed(1).replace('.', ',') + ' MB';
    return (b / 1073741824).toFixed(1).replace('.', ',') + ' GB';
  }

  async function fillStorageInfo() {
    const q = $('#stQuota'), p = $('#stPersist');
    if (!q) return;
    try {
      if (navigator.storage && navigator.storage.estimate) {
        const e = await navigator.storage.estimate();
        q.textContent = e.quota ? formatBytes(e.usage || 0) + ' de ' + formatBytes(e.quota) : 'No disponible';
      } else q.textContent = 'No disponible';
    } catch (e) { q.textContent = 'No disponible'; }
    try {
      if (navigator.storage && navigator.storage.persisted) {
        const ok = await navigator.storage.persisted();
        p.innerHTML = ok ? 'Activada' : '<button class="link" data-action="persist">Activar</button>';
      } else p.textContent = isIOS && isStandalone() ? 'Activada (app instalada)' : 'No disponible';
    } catch (e) { p.textContent = 'No disponible'; }
  }

  /* -------------------------------------------------- Hojas y diálogos */
  function openSheet(html) {
    const root = $('#sheetRoot');
    root.innerHTML = '<div class="backdrop" data-action="close-sheet"></div><div class="sheet" role="dialog" aria-modal="true">' + html + '</div>';
    document.body.classList.add('no-scroll');
    if (!ui.sheetHistory) { try { history.pushState({ sheet: true }, ''); ui.sheetHistory = true; } catch (e) { /* ignorar */ } }
    void root.offsetHeight; // fuerza el reflujo para animar
    root.classList.add('open');
    return $('.sheet', root);
  }
  function closeSheet(fromPop) {
    const root = $('#sheetRoot');
    if (!root.classList.contains('open')) return;
    root.classList.remove('open');
    document.body.classList.remove('no-scroll');
    if (ui.sheetHistory && !fromPop) { ui.sheetHistory = false; history.back(); } else ui.sheetHistory = false;
    setTimeout(() => { if (!root.classList.contains('open')) root.innerHTML = ''; }, 320);
  }
  window.addEventListener('popstate', () => { if (ui.sheetHistory) { ui.sheetHistory = false; closeSheet(true); } });
  function sheetHead(title) {
    return '<div class="grabber"></div><div class="sheet-head"><h2>' + esc(title) + '</h2><button type="button" class="icon-btn" data-action="close-sheet" aria-label="Cerrar">' + icon('i-x') + '</button></div>';
  }

  /** Diálogo de confirmación. message es HTML ya escapado. Devuelve Promise<boolean>. */
  function ask(o) {
    return new Promise((resolve) => {
      const root = $('#dialogRoot');
      const needs = o.typeToConfirm;
      root.innerHTML = '<div class="backdrop" data-dlg="cancel"></div>' +
        '<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dlgT">' +
        '<div class="d-icon ' + (o.danger ? 'danger' : '') + '">' + icon(o.icon || 'i-alert') + '</div>' +
        '<h2 id="dlgT">' + esc(o.title) + '</h2><p>' + (o.message || '') + '</p>' +
        (needs ? '<label class="field"><span>Escribe ' + esc(needs) + ' para confirmar</span><input id="dlgInput" autocomplete="off" autocapitalize="characters" spellcheck="false"></label>' : '') +
        '<div class="' + (o.cancel === null ? '' : 'btn-row') + '">' +
        (o.cancel === null ? '' : '<button type="button" class="btn" data-dlg="cancel">' + esc(o.cancel || 'Cancelar') + '</button>') +
        '<button type="button" class="btn ' + (o.danger ? 'btn-danger' : 'btn-primary') + '" data-dlg="ok"' + (needs ? ' disabled' : '') + '>' + esc(o.confirm || 'Aceptar') + '</button>' +
        '</div></div>';
      void root.offsetHeight;
      root.classList.add('open');
      const okBtn = $('[data-dlg="ok"]', root);
      if (needs) {
        const inp = $('#dlgInput', root);
        inp.addEventListener('input', () => { okBtn.disabled = inp.value.trim().toUpperCase() !== needs; });
        setTimeout(() => inp.focus(), 50);
      } else setTimeout(() => okBtn.focus({ preventScroll: true }), 50);
      const done = (v) => {
        root.classList.remove('open');
        root.removeEventListener('click', onClick);
        document.removeEventListener('keydown', onKey, true);
        setTimeout(() => { if (!root.classList.contains('open')) root.innerHTML = ''; }, 250);
        resolve(v);
      };
      const onClick = (e) => { const b = e.target.closest('[data-dlg]'); if (b && !b.disabled) done(b.dataset.dlg === 'ok'); };
      const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } };
      root.addEventListener('click', onClick);
      document.addEventListener('keydown', onKey, true);
    });
  }
  const info = (title, message) => ask({ title, message, cancel: null, icon: 'i-alert' });

  let toastTimer;
  function toast(msg, kind, action) {
    const t = $('#toast');
    t.className = 'toast' + (kind === 'error' ? ' error' : '');
    t.innerHTML = '<span>' + esc(msg) + '</span>' + (action ? '<button type="button">' + esc(action.label) + '</button>' : '');
    if (action) $('button', t).addEventListener('click', () => { t.classList.remove('show'); action.run(); }, { once: true });
    void t.offsetHeight;
    t.classList.add('show');
    clearTimeout(toastTimer);
    if (!(action && action.sticky)) toastTimer = setTimeout(() => t.classList.remove('show'), kind === 'error' ? 5200 : 2600);
  }
  function bump() {
    const el = $('#availAmount');
    el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
    if (navigator.vibrate) { try { navigator.vibrate(8); } catch (e) { /* ignorar */ } }
  }

  /* --------------------------------------------- Formulario de movimiento */
  function openMovementForm(opts) {
    const o = opts || {};
    const p = data.period;
    const editing = o.edit ? p.movements.find((x) => x.id === o.edit) : null;
    const st = {
      type: editing ? editing.type : (o.type || (o.refundOf ? 'refund' : 'debit')),
      refundOf: editing ? editing.refundOf : (o.refundOf || null),
      method: editing && editing.type === 'refund' ? editing.method : 'debit',
    };
    const catDefault = (t) => {
      const cats = data.settings.categories;
      if (t === 'income') return cats.find((c) => /sueldo|ingreso/i.test(c)) || cats[cats.length - 1];
      if (t === 'refund') return cats.find((c) => /^otros$/i.test(c)) || cats[0];
      return cats[0];
    };

    const sheet = openSheet(
      sheetHead(editing ? 'Editar movimiento' : 'Nuevo movimiento') +
      '<form id="mForm" novalidate autocomplete="off">' +
        '<div class="types" role="group" aria-label="Tipo de operación">' +
          FORM_ORDER.map((t) => '<button type="button" class="type-btn tb-' + t + '" data-type="' + t + '" aria-pressed="false">' + icon(ICON[t]) + TYPE_BTN[t] + '</button>').join('') +
        '</div>' +
        '<div id="refundBox">' +
          '<label class="field"><span>Compra original</span><select id="fRefundOf"></select></label>' +
          '<div class="field" id="methodField"><span class="label">La compra devuelta se pagó con</span>' +
            '<div class="seg" id="fMethod"><button type="button" data-m="debit">Débito</button><button type="button" data-m="credit">Crédito</button></div></div>' +
        '</div>' +
        '<div id="debtBox" class="effect"></div>' +
        '<div class="field"><label class="label" for="fAmount">Importe</label>' +
          '<div class="money-input"><span class="cur">' + esc(sym()) + '</span><input id="fAmount" inputmode="decimal" enterkeyhint="done" placeholder="' + amountPlaceholder() + '"></div>' +
          '<span class="hint" id="amtHint"></span></div>' +
        '<label class="field"><span>Descripción</span><input id="fDesc" maxlength="140" placeholder="Ej.: compra semanal" enterkeyhint="done"></label>' +
        '<div class="row2">' +
          '<label class="field"><span>Fecha</span><input id="fDate" type="date" required></label>' +
          '<label class="field" id="catField"><span>Categoría</span><select id="fCatSel"></select></label>' +
        '</div>' +
        '<div class="effect" id="effectBox"></div>' +
        '<div class="form-error" id="formError" hidden></div>' +
        '<button class="btn btn-primary" type="submit" id="saveBtn">' + (editing ? 'Guardar cambios' : 'Registrar') + '</button>' +
      '</form>');

    const form = $('#mForm', sheet);
    const amountEl = $('#fAmount', sheet), descEl = $('#fDesc', sheet), dateEl = $('#fDate', sheet), catEl = $('#fCatSel', sheet), refEl = $('#fRefundOf', sheet);
    const errEl = $('#formError', sheet);

    // Valores iniciales
    dateEl.value = editing ? editing.date : F.todayISO();
    if (editing) { amountEl.value = F.toInputValue(editing.amount, cur()); descEl.value = editing.description; }
    const cats = data.settings.categories.slice();
    if (editing && editing.category && !cats.includes(editing.category) && editing.type !== 'payment') cats.push(editing.category);
    catEl.innerHTML = cats.map((c) => '<option>' + esc(c) + '</option>').join('');
    catEl.value = editing && editing.type !== 'payment' ? editing.category : catDefault(st.type);

    function fillRefundOptions() {
      const purchases = F.sortMovements(p.movements).filter((m) => (m.type === 'debit' || m.type === 'credit') &&
        (F.refundableAmount(p, m.id, editing && editing.id) > 0 || m.id === st.refundOf));
      refEl.innerHTML = '<option value="">Sin vincular (compra de un mes anterior)</option>' + purchases.map((m) => {
        const left = F.refundableAmount(p, m.id, editing && editing.id);
        return '<option value="' + esc(m.id) + '">' + esc(shortDate(m.date) + ' · ' + (m.description || m.category) + ' · ' + F.TYPES[m.type].short + ' · ' + fmt(m.amount) + (left !== m.amount ? ' (quedan ' + fmt(left) + ')' : '')) + '</option>';
      }).join('');
      refEl.value = st.refundOf || '';
    }
    fillRefundOptions();

    function original() { return st.refundOf ? p.movements.find((m) => m.id === st.refundOf) : null; }

    function currentInput() {
      const r = F.parseMoney(amountEl.value, cur());
      return r;
    }

    function update() {
      const t = st.type;
      $$('.type-btn', sheet).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.type === t)));
      $('#refundBox', sheet).hidden = t !== 'refund';
      const orig = original();
      $('#methodField', sheet).hidden = t !== 'refund' || !!orig;
      $$('#fMethod button', sheet).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.m === st.method)));
      $('#catField', sheet).hidden = t === 'payment';
      catEl.disabled = t === 'refund' && !!orig;
      if (t === 'refund' && orig) {
        if (!Array.from(catEl.options).some((op) => op.value === orig.category)) catEl.insertAdjacentHTML('beforeend', '<option>' + esc(orig.category) + '</option>');
        catEl.value = orig.category;
      }

      // Deuda disponible para pagar (al editar un pago, se suma el importe anterior)
      const base = { ...p, movements: p.movements.filter((m) => !editing || m.id !== editing.id) };
      const baseBal = F.computeBalances(base);
      const debtBox = $('#debtBox', sheet);
      debtBox.hidden = t !== 'payment';
      if (t === 'payment') {
        debtBox.innerHTML = baseBal.debt > 0
          ? 'Deuda pendiente de la tarjeta: <b>' + esc(fmt(baseBal.debt)) + '</b> &nbsp;<button type="button" class="link" id="payAll">Pagar el total</button>'
          : '<b>No tienes deuda de tarjeta pendiente.</b> No hay nada que pagar.';
        const pa = $('#payAll', sheet);
        if (pa) pa.onclick = () => { amountEl.value = F.toInputValue(baseBal.debt, cur()); update(); };
      }

      // Vista previa del importe
      const hint = $('#amtHint', sheet);
      const r = currentInput();
      const has = amountEl.value.trim() !== '';
      if (has && r.error) { hint.textContent = r.error; hint.className = 'hint err'; }
      else if (has) { hint.textContent = '= ' + fmt(r.value); hint.className = 'hint'; }
      else { hint.textContent = t === 'refund' && orig ? 'Máximo ' + fmt(F.refundableAmount(p, orig.id, editing && editing.id)) : ''; hint.className = 'hint'; }

      // Efecto sobre los saldos
      const a = has && !r.error ? r.value : 0;
      const method = t === 'refund' ? (orig ? orig.type : st.method) : null;
      const e = a ? F.effect({ type: t, amount: a, method }) : { bank: 0, debt: 0 };
      const rules = {
        debit: 'Se descuenta del <b>saldo bancario</b> y del <b>dinero disponible</b>. La deuda no cambia.',
        credit: 'Aumenta la <b>deuda de la tarjeta</b> y se descuenta ya del <b>dinero disponible</b>. El saldo bancario no cambia hasta que pagues la tarjeta.',
        payment: 'Se descuenta del <b>saldo bancario</b> y reduce la <b>deuda</b>. El dinero disponible no cambia (ya se descontó al comprar).',
        income: 'Aumenta el <b>saldo bancario</b> y el <b>dinero disponible</b>.',
        refund: method === 'credit'
          ? 'Reduce la <b>deuda de la tarjeta</b> y aumenta el <b>dinero disponible</b>.'
          : 'Aumenta el <b>saldo bancario</b> y el <b>dinero disponible</b>.',
      };
      let fx = rules[t];
      if (a) {
        const after = baseBal.available + e.bank - e.debt;
        fx += '<br>Disponible después: <b class="' + (after < 0 ? 'neg' : '') + '">' + esc(fmt(after)) + '</b>';
      }
      $('#effectBox', sheet).innerHTML = fx;
      $('#saveBtn', sheet).disabled = t === 'payment' && baseBal.debt <= 0;
      errEl.hidden = true;
    }

    // Eventos del formulario
    $('.types', sheet).addEventListener('click', (ev) => {
      const b = ev.target.closest('.type-btn'); if (!b) return;
      const prevType = st.type;
      st.type = b.dataset.type;
      if (prevType !== st.type && !editing) {
        if (['income', 'refund'].includes(st.type) || ['income', 'refund'].includes(prevType)) catEl.value = catDefault(st.type);
      }
      update();
    });
    $('#fMethod', sheet).addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (!b) return; st.method = b.dataset.m; update(); });
    refEl.addEventListener('change', () => {
      st.refundOf = refEl.value || null;
      const orig = original();
      if (orig) {
        if (!amountEl.value.trim()) amountEl.value = F.toInputValue(F.refundableAmount(p, orig.id, editing && editing.id), cur());
        if (!descEl.value.trim()) descEl.value = 'Devolución: ' + (orig.description || orig.category);
      } else if (!editing) {
        catEl.disabled = false;
      }
      update();
    });
    amountEl.addEventListener('input', update);
    amountEl.addEventListener('blur', () => { const r = currentInput(); if (!r.error && amountEl.value.trim()) amountEl.value = F.toInputValue(r.value, cur()); });

    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const r = currentInput();
      const showErr = (msg) => { errEl.textContent = msg; errEl.hidden = false; errEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
      if (r.error) { showErr(r.error); amountEl.focus(); return; }
      if (!F.isValidDate(dateEl.value)) { showErr('Indica una fecha válida.'); return; }
      const t = st.type;
      const orig = original();
      const input = {
        type: t,
        amount: r.value,
        date: dateEl.value,
        description: descEl.value,
        category: t === 'payment' ? F.PAYMENT_CATEGORY : (t === 'refund' && orig ? orig.category : catEl.value),
        method: t === 'refund' ? (orig ? orig.type : st.method) : null,
        refundOf: t === 'refund' ? st.refundOf : null,
      };
      try {
        const res = editing ? F.updateMovement(p, editing.id, input, fmt) : F.addMovement(p, input, fmt);
        if (commit({ ...data, period: res.period })) {
          closeSheet();
          toast(editing ? 'Movimiento actualizado' : SAVED_MSG[t]);
          bump();
        }
      } catch (e) {
        if (e && e.name === 'FinanceError') showErr(e.message); else { console.error(e); showErr('Error inesperado: ' + e.message); }
      }
    });

    update();
    if (!editing && !o.refundOf) setTimeout(() => amountEl.focus({ preventScroll: true }), 320);
    if (o.refundOf && !editing) refEl.dispatchEvent(new Event('change'));
  }

  /* ------------------------------------------------------ Detalle */
  function openDetail(id) {
    const p = data.period;
    const m = p.movements.find((x) => x.id === id);
    if (!m) return;
    const e = F.effect(m);
    const refunds = p.movements.filter((x) => x.type === 'refund' && x.refundOf === m.id);
    const orig = m.refundOf ? p.movements.find((x) => x.id === m.refundOf) : null;
    const left = (m.type === 'debit' || m.type === 'credit') ? F.refundableAmount(p, m.id) : 0;
    const row = (k, v, cls) => '<div><span class="k">' + k + '</span><span class="v ' + (cls || '') + '">' + v + '</span></div>';
    const deltaCls = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : 'muted');
    const g = F.TYPES[m.type].group;
    openSheet(sheetHead('Detalle del movimiento') +
      '<div class="detail-amount ' + (g === 'expense' ? 'neg' : g === 'income' ? 'pos' : '') + '">' + esc(signed(m)) + '</div>' +
      '<div class="detail-type">' + esc(F.TYPES[m.type].label) + '</div>' +
      '<div class="kv">' +
        row('Descripción', esc(m.description || '—')) +
        row('Fecha', esc(F.formatDate(m.date, { long: true }))) +
        row('Categoría', esc(F.effectiveCategory(p, m))) +
        row('Método de pago', esc(methodLabel(m))) +
        (orig ? row('Devolución de', '<button class="link" data-action="detail" data-id="' + esc(orig.id) + '">' + esc((orig.description || orig.category) + ' · ' + fmt(orig.amount)) + '</button>') : '') +
        (m.type === 'refund' && !orig ? row('Compra original', 'De un período anterior') : '') +
        (refunds.length ? row('Devuelto', esc(fmt(m.amount - left)) + ' en ' + refunds.length + (refunds.length === 1 ? ' devolución' : ' devoluciones')) : '') +
      '</div>' +
      '<div class="kv">' +
        row('Saldo bancario', esc(deltaText(e.bank)), deltaCls(e.bank)) +
        row('Deuda tarjeta', esc(deltaText(e.debt)), e.debt > 0 ? 'warn' : e.debt < 0 ? 'pos' : 'muted') +
        row('Dinero disponible', esc(deltaText(e.bank - e.debt)), deltaCls(e.bank - e.debt)) +
      '</div>' +
      '<div class="kv">' +
        row('Registrado', esc(dateTime(m.createdAt))) +
        (m.updatedAt ? row('Modificado', esc(dateTime(m.updatedAt))) : '') +
      '</div>' +
      '<div class="stack">' +
        (left > 0 ? '<button class="btn" data-action="new-refund" data-id="' + esc(m.id) + '">' + icon('i-refund') + 'Registrar devolución</button>' : '') +
        '<div class="btn-row"><button class="btn" data-action="edit" data-id="' + esc(m.id) + '">' + icon('i-edit') + 'Editar</button>' +
        '<button class="btn btn-ghost-danger" data-action="delete" data-id="' + esc(m.id) + '">' + icon('i-trash') + 'Eliminar</button></div>' +
      '</div>');
  }

  async function deleteMovement(id) {
    const m = data.period.movements.find((x) => x.id === id);
    if (!m) return;
    const ok = await ask({
      title: '¿Eliminar movimiento?',
      message: '<b>' + esc(m.description || F.TYPES[m.type].label) + '</b> · ' + esc(signed(m)) + '<br>Los saldos se recalcularán automáticamente.',
      confirm: 'Eliminar', danger: true, icon: 'i-trash',
    });
    if (!ok) return;
    try {
      const r = F.deleteMovement(data.period, id, fmt);
      if (commit({ ...data, period: r.period })) { closeSheet(); toast('Movimiento eliminado'); bump(); }
    } catch (e) {
      if (e.name === 'FinanceError') info('No se puede eliminar', esc(e.message)); else throw e;
    }
  }

  /* --------------------------------------------- Saldos iniciales */
  function openInitialForm() {
    const p = data.period;
    const sheet = openSheet(sheetHead('Saldos iniciales del período') +
      '<p class="muted small" style="margin-top:-6px">Corrige los saldos con los que empezó este período (por ejemplo, si te equivocaste al configurarlo). Los movimientos se mantienen y todo se recalcula.</p>' +
      moneyField('iBank', 'Saldo bancario inicial', F.toInputValue(p.initialBank, cur())) +
      moneyField('iDebt', 'Deuda inicial de la tarjeta', F.toInputValue(p.initialDebt, cur())) +
      '<div class="form-error" id="iErr" hidden></div>' +
      '<button class="btn btn-primary" id="iSave">Guardar</button>');
    wireMoneyHint(sheet, 'iBank', { allowNegative: true, allowZero: true });
    wireMoneyHint(sheet, 'iDebt', { allowZero: true });
    $('#iSave', sheet).addEventListener('click', () => {
      const b = F.parseMoney($('#iBank', sheet).value, cur(), { allowNegative: true, allowZero: true });
      const d = F.parseMoney($('#iDebt', sheet).value, cur(), { allowZero: true });
      const err = $('#iErr', sheet);
      if (b.error || d.error) { err.textContent = b.error || d.error; err.hidden = false; return; }
      try {
        const np = F.setInitialBalances(p, b.value, d.value, fmt);
        if (commit({ ...data, period: np })) { closeSheet(); toast('Saldos iniciales actualizados'); bump(); }
      } catch (e) { err.textContent = e.message; err.hidden = false; }
    });
  }

  function moneyField(id, label, value, hint) {
    return '<div class="field"><label class="label" for="' + id + '">' + esc(label) + '</label>' +
      '<div class="money-input sm"><span class="cur">' + esc(sym()) + '</span><input id="' + id + '" inputmode="decimal" placeholder="' + amountPlaceholder() + '" value="' + esc(value || '') + '"></div>' +
      '<span class="hint" id="' + id + 'Hint">' + (hint || '') + '</span></div>';
  }
  function wireMoneyHint(scope, id, opts, onChange) {
    const el = $('#' + id, scope), h = $('#' + id + 'Hint', scope), base = h.innerHTML;
    const run = () => {
      const v = el.value.trim();
      if (!v) { h.innerHTML = base; h.className = 'hint'; }
      else {
        const r = F.parseMoney(v, cur(), opts);
        if (r.error) { h.textContent = r.error; h.className = 'hint err'; } else { h.textContent = '= ' + fmt(r.value); h.className = 'hint'; }
      }
      if (onChange) onChange();
    };
    el.addEventListener('input', run);
    run();
  }

  /* --------------------------------------------- Cierre mensual */
  function openCloseMonth() {
    const p = data.period;
    const s = F.summarize(p);
    const row = (k, v, cls) => '<div><span class="k">' + k + '</span><span class="v ' + (cls || '') + '">' + esc(v) + '</span></div>';
    const sheet = openSheet(sheetHead('Cierre mensual') +
      '<div id="step1">' +
        '<p class="muted small" style="margin-top:-6px">Resumen del período del ' + esc(F.formatDate(p.startDate, { long: true })) + ' a hoy (' + s.count + ' movimientos).</p>' +
        '<div class="kv">' +
          row('Ingresos totales', fmt(s.income), 'pos') +
          row('Gastos con débito', fmt(s.debit), 'neg') +
          row('Compras con crédito', fmt(s.credit), 'neg') +
          row('Pagos de tarjeta', fmt(s.payment)) +
          (s.refunds ? row('Devoluciones', fmt(s.refunds), 'pos') : '') +
          row('Deuda final', fmt(s.finalDebt), 'warn') +
          row('Saldo bancario final', fmt(s.finalBank), s.finalBank < 0 ? 'neg' : '') +
          row('Dinero disponible final', fmt(s.available), s.available < 0 ? 'neg' : 'pos') +
        '</div>' +
        '<div class="effect">Antes de cerrar, guarda un respaldo del período. ' +
          (data.settings.lastBackup ? 'Último respaldo: ' + esc(dateTime(data.settings.lastBackup)) + '.' : '<b>Aún no has hecho ningún respaldo.</b>') + '</div>' +
        '<div class="btn-row" style="margin-bottom:10px"><button class="btn btn-sm" data-action="export-json">' + icon('i-down') + 'Respaldo JSON</button><button class="btn btn-sm" data-action="export-csv">' + icon('i-down') + 'CSV del mes</button></div>' +
        '<button class="btn btn-primary" id="toStep2">Continuar</button>' +
      '</div>' +
      '<div id="step2" hidden>' +
        '<p class="muted small" style="margin-top:-6px">Introduce los saldos con los que empieza el nuevo período. Están rellenados con los valores finales, pero puedes ajustarlos según tu banco (por ejemplo, si el cargo real de la tarjeta fue distinto).</p>' +
        moneyField('nBank', 'Nuevo saldo bancario inicial', F.toInputValue(s.finalBank, cur())) +
        moneyField('nDebt', 'Nueva deuda inicial de la tarjeta', F.toInputValue(s.finalDebt, cur()), 'Solo lo que aún no has pagado. No se suma a la deuda anterior: la reemplaza.') +
        '<div class="preview-box"><div class="small">Nuevo dinero disponible</div><div class="num" id="nAvail">—</div></div>' +
        '<div class="effect">Los movimientos de este mes se archivarán en <b>Períodos anteriores</b> y el nuevo mes empezará vacío. No se arrastran gastos.</div>' +
        '<div class="form-error" id="nErr" hidden></div>' +
        '<div class="btn-row"><button class="btn" id="back1">Atrás</button><button class="btn btn-primary" id="doClose">Iniciar nuevo mes</button></div>' +
      '</div>');
    const calc = () => {
      const b = F.parseMoney($('#nBank', sheet).value, cur(), { allowNegative: true, allowZero: true });
      const d = F.parseMoney($('#nDebt', sheet).value, cur(), { allowZero: true });
      $('#nAvail', sheet).textContent = b.error || d.error ? '—' : fmt(b.value - d.value);
      return { b, d };
    };
    wireMoneyHint(sheet, 'nBank', { allowNegative: true, allowZero: true }, calc);
    wireMoneyHint(sheet, 'nDebt', { allowZero: true }, calc);
    $('#toStep2', sheet).addEventListener('click', () => { $('#step1', sheet).hidden = true; $('#step2', sheet).hidden = false; sheet.scrollTop = 0; });
    $('#back1', sheet).addEventListener('click', () => { $('#step2', sheet).hidden = true; $('#step1', sheet).hidden = false; });
    $('#doClose', sheet).addEventListener('click', async () => {
      const { b, d } = calc();
      const err = $('#nErr', sheet);
      if (b.error || d.error) { err.textContent = b.error || d.error; err.hidden = false; return; }
      const ok = await ask({
        title: '¿Cerrar el mes?',
        message: 'Se archivarán ' + s.count + ' movimientos y empezará un período nuevo con saldo bancario <b>' + esc(fmt(b.value)) + '</b> y deuda <b>' + esc(fmt(d.value)) + '</b> (disponible <b>' + esc(fmt(b.value - d.value)) + '</b>).',
        confirm: 'Cerrar mes', icon: 'i-cal',
      });
      if (!ok) return;
      try {
        if (commit(F.closePeriod(data, b.value, d.value))) { closeSheet(); showView('home'); toast('Nuevo mes iniciado'); bump(); }
      } catch (e) { err.textContent = e.message; err.hidden = false; }
    });
  }

  function openArchived(i) {
    const h = data.history[i];
    if (!h) return;
    openSheet(sheetHead(F.formatDate(h.startDate) + ' – ' + F.formatDate(h.endDate)) +
      summaryGrid(h.summary, false) +
      '<div class="btn-row" style="margin-bottom:14px"><button class="btn btn-sm" data-action="export-csv-archived" data-index="' + i + '">' + icon('i-down') + 'Exportar CSV</button>' +
      '<button class="btn btn-sm btn-ghost-danger" data-action="delete-archived" data-index="' + i + '">' + icon('i-trash') + 'Eliminar</button></div>' +
      '<div class="day-group"><ul class="mlist">' +
      (h.movements.length ? F.sortMovements(h.movements).map((m) => movementRow(m, h, { readonly: true })).join('') : '<li class="empty">Sin movimientos</li>') +
      '</ul></div>');
  }

  /* --------------------------------------------- Exportar / importar */
  async function saveFile(name, mime, text) {
    const blob = new Blob([text], { type: mime });
    const mobile = isIOS || isAndroid;
    if (mobile && navigator.canShare && typeof File === 'function') {
      try {
        const file = new File([blob], name, { type: mime });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: name });
          return true;
        }
      } catch (e) {
        if (e && e.name === 'AbortError') return false; // el usuario canceló
        // si compartir falla por otro motivo, se intenta la descarga normal
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return true;
  }

  async function exportJSON() {
    const next = { ...data, settings: { ...data.settings, lastBackup: new Date().toISOString() } };
    const stamp = F.todayISO() + '-' + new Date().toTimeString().slice(0, 5).replace(':', '');
    const ok = await saveFile('respaldo-finanzas-' + stamp + '.json', 'application/json', S.exportJSON(next));
    if (ok && commit(next)) toast('Respaldo exportado');
  }

  function csvNumber(cents) {
    const neg = cents < 0 ? '-' : '';
    const a = Math.abs(cents);
    if (cur() === 'CLP') return neg + Math.round(a / 100);
    return neg + Math.floor(a / 100) + ',' + String(a % 100).padStart(2, '0');
  }
  function csvFor(periods) {
    const q = (v) => { const s = String(v == null ? '' : v); return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const head = ['Período', 'Fecha', 'Tipo', 'Descripción', 'Categoría', 'Método de pago', 'Importe (' + cur() + ')', 'Efecto saldo bancario', 'Efecto deuda tarjeta', 'Efecto dinero disponible', 'Devolución de'];
    const lines = [head.join(';')];
    for (const p of periods) {
      const label = p.startDate + ' a ' + (p.endDate || 'actual');
      const list = F.sortMovements(p.movements).reverse();
      for (const m of list) {
        const e = F.effect(m);
        const o = m.refundOf ? p.movements.find((x) => x.id === m.refundOf) : null;
        lines.push([label, m.date, F.TYPES[m.type].label, m.description, F.effectiveCategory(p, m), methodLabel(m), csvNumber(m.amount),
          csvNumber(e.bank), csvNumber(e.debt), csvNumber(e.bank - e.debt), o ? (o.date + ' ' + (o.description || o.category)) : ''].map(q).join(';'));
      }
    }
    return '﻿' + lines.join('\r\n') + '\r\n';
  }
  async function exportCSV(which, index) {
    let periods, name;
    if (which === 'all') { periods = [data.period].concat(data.history.slice().reverse()); name = 'movimientos-todos-' + F.todayISO() + '.csv'; }
    else if (which === 'archived') { const h = data.history[index]; periods = [h]; name = 'movimientos-' + h.startDate + '-a-' + h.endDate + '.csv'; }
    else { periods = [data.period]; name = 'movimientos-' + data.period.startDate + '-a-' + F.todayISO() + '.csv'; }
    const ok = await saveFile(name, 'text/csv', csvFor(periods));
    if (ok) toast('CSV exportado');
  }

  async function importFile(file) {
    if (!file) return;
    if (file.size > 25 * 1048576) { info('No se pudo importar', 'El archivo es demasiado grande para ser un respaldo de esta app.'); return; }
    let text;
    try { text = await file.text(); } catch (e) { info('No se pudo importar', 'No se pudo leer el archivo.'); return; }
    const r = S.parseBackup(text);
    if (!r.ok) { info('Respaldo no válido', esc(r.error) + '<br><br>No se ha modificado ningún dato.'); return; }
    const d = r.data;
    let exportedAt = null;
    try { exportedAt = JSON.parse(text).exportedAt; } catch (e) { /* ignorar */ }
    const nMov = (d.period ? d.period.movements.length : 0) + d.history.reduce((a, h) => a + h.movements.length, 0);
    const desc = 'Respaldo' + (exportedAt ? ' del <b>' + esc(dateTime(exportedAt)) + '</b>' : '') + ': moneda ' + d.settings.currency + ', ' + nMov + ' movimientos, ' + d.history.length + ' meses cerrados.';
    if (data.period) {
      const ok = await ask({ title: '¿Reemplazar los datos actuales?', message: desc + '<br><br>Se <b>sobrescribirán todos los datos</b> de este dispositivo. Si quieres conservarlos, exporta antes un respaldo.', confirm: 'Reemplazar', danger: true, icon: 'i-up' });
      if (!ok) return;
    }
    loadError = null;
    if (commit(d)) { closeSheet(); showView('home'); toast('Respaldo restaurado'); requestPersist(); }
  }

  /* --------------------------------------------- Ajustes */
  async function changeCurrency(c) {
    if (c === cur()) return;
    const all = [data.period].concat(data.history).filter(Boolean);
    const hasCents = c === 'CLP' && all.some((p) => p.initialBank % 100 || p.initialDebt % 100 || p.movements.some((m) => m.amount % 100));
    const sample = F.computeBalances(data.period).available;
    const ok = await ask({
      title: 'Cambiar moneda a ' + F.CURRENCIES[c].name,
      message: '<b>No se hará ninguna conversión.</b> Los importes conservan su valor y solo cambia el símbolo y el formato. Por ejemplo, tu disponible ' + esc(fmt(sample)) + ' se mostrará como ' + esc(F.formatMoney(sample, c)) + '.' +
        (hasCents ? '<br><br>Algunos importes tienen céntimos: en pesos se verán redondeados, pero se guardan intactos por si vuelves a euros.' : ''),
      confirm: 'Cambiar moneda',
      icon: 'i-coin',
    });
    if (ok && commit({ ...data, settings: { ...data.settings, currency: c } })) toast('Moneda cambiada a ' + c);
  }

  async function deleteCategory(i) {
    const name = data.settings.categories[i];
    if (data.settings.categories.length <= 1) { info('No se puede eliminar', 'Debe quedar al menos una categoría.'); return; }
    const used = data.period.movements.filter((m) => m.category === name).length;
    const ok = await ask({
      title: '¿Eliminar "' + name + '"?',
      message: used ? 'Hay ' + used + ' movimientos con esta categoría. Los movimientos no cambian (conservan el nombre), pero ya no podrás elegirla para nuevos.' : 'Dejará de aparecer en la lista de categorías.',
      confirm: 'Eliminar', danger: true, icon: 'i-tag',
    });
    if (!ok) return;
    const categories = data.settings.categories.filter((_, k) => k !== i);
    if (commit({ ...data, settings: { ...data.settings, categories } })) toast('Categoría eliminada');
  }

  async function resetAll() {
    const ok = await ask({
      title: '¿Borrar todos los datos?',
      message: 'Se eliminarán de este dispositivo el mes actual, los meses cerrados y los ajustes. <b>No se puede deshacer.</b> Exporta un respaldo antes si quieres conservarlos.',
      confirm: 'Borrar todo', danger: true, icon: 'i-trash', typeToConfirm: 'BORRAR',
    });
    if (!ok) return;
    try { S.clearAll(); } catch (e) { /* ignorar */ }
    data = S.defaultData();
    loadError = null;
    ui.view = 'home';
    ui.filters = { type: 'all', category: 'all', q: '' };
    closeSheet();
    applyTheme();
    render();
    toast('Datos borrados');
  }

  function requestPersist() {
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().then(() => fillStorageInfo()); } catch (e) { /* ignorar */ }
  }

  function applyTheme() {
    const t = data.settings.theme;
    if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
    const dark = t === 'dark' || (t === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    $$('meta[name="theme-color"]').forEach((m) => {
      const isDarkMeta = (m.getAttribute('media') || '').includes('dark');
      m.setAttribute('content', t === 'auto' ? (isDarkMeta ? '#0b0d17' : '#f4f5fb') : (dark ? '#0b0d17' : '#f4f5fb'));
    });
  }

  /* --------------------------------------------- Bienvenida */
  function showSetup() {
    $('#app').hidden = true;
    const el = $('#setup');
    el.hidden = false;
    const showIosHint = isIOS && !isStandalone();
    el.innerHTML = '<div class="setup-card">' +
      '<img class="setup-logo" src="icons/icon-192.png" alt="">' +
      '<h1>Bienvenido</h1>' +
      '<p class="lead">Controla el dinero que realmente puedes gastar. Tus compras con débito y con crédito se descuentan al instante.</p>' +
      (showIosHint ? banner('i-phone', 'Primero, instálala', 'En Safari toca <b>Compartir</b> → <b>Agregar a inicio</b> y abre la app desde ahí. Los datos que pongas en Safari no pasan a la app instalada.', '', 'info') : '') +
      (loadError ? banner('i-alert', 'Atención', esc(loadError), '') : '') +
      '<div class="label" style="margin-bottom:8px">Moneda</div>' +
      '<div class="cur-pick">' +
        '<button type="button" class="cur-opt" data-cur="EUR"><b>€</b><span>Euro · €1.250,50</span></button>' +
        '<button type="button" class="cur-opt" data-cur="CLP"><b>$</b><span>Peso chileno · $1.250.500</span></button>' +
      '</div>' +
      '<div id="setupFields"></div>' +
      '<div class="preview-box"><div class="small">Dinero disponible</div><div class="num" id="sAvail">—</div></div>' +
      '<div class="form-error" id="sErr" hidden></div>' +
      '<button class="btn btn-primary" id="sStart">Comenzar</button>' +
      '<button class="btn" id="sImport" style="margin-top:10px">' + icon('i-up') + 'Restaurar desde un respaldo</button>' +
      '<div class="privacy">' + icon('i-shield') + '<span>Sin cuentas ni contraseñas. Tus datos se guardan solo en este dispositivo y nunca se envían a ningún servidor.</span></div>' +
      '</div>';

    const vals = { bank: '', debt: '' };
    function drawFields() {
      $$('.cur-opt', el).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cur === cur())));
      $('#setupFields', el).innerHTML =
        moneyField('sBank', 'Saldo actual de tu cuenta bancaria', vals.bank) +
        moneyField('sDebt', 'Deuda actual de tu tarjeta de crédito', vals.debt, 'Lo comprado con crédito que aún no has pagado. Si no tienes, deja 0.');
      const calc = () => {
        vals.bank = $('#sBank', el).value; vals.debt = $('#sDebt', el).value;
        const b = F.parseMoney(vals.bank || '0', cur(), { allowNegative: true, allowZero: true });
        const d = F.parseMoney(vals.debt || '0', cur(), { allowZero: true });
        $('#sAvail', el).textContent = b.error || d.error ? '—' : fmt(b.value - d.value);
      };
      wireMoneyHint(el, 'sBank', { allowNegative: true, allowZero: true }, calc);
      wireMoneyHint(el, 'sDebt', { allowZero: true }, calc);
    }
    $('.cur-pick', el).addEventListener('click', (e) => {
      const b = e.target.closest('.cur-opt'); if (!b) return;
      data.settings.currency = b.dataset.cur; // aún no se guarda: solo cambia la vista previa
      drawFields();
    });
    drawFields();
    $('#sStart', el).addEventListener('click', () => {
      const err = $('#sErr', el);
      const b = F.parseMoney($('#sBank', el).value || '', cur(), { allowNegative: true, allowZero: true });
      const d = F.parseMoney($('#sDebt', el).value || '0', cur(), { allowZero: true });
      if (b.error) { err.textContent = 'Saldo bancario: ' + b.error; err.hidden = false; return; }
      if (d.error) { err.textContent = 'Deuda: ' + d.error; err.hidden = false; return; }
      const next = { ...data, settings: { ...data.settings }, period: F.newPeriod(b.value, d.value), history: data.history || [] };
      loadError = null;
      ui.view = 'home';
      if (commit(next)) { toast('¡Listo! Ya puedes registrar movimientos'); requestPersist(); }
    });
    $('#sImport', el).addEventListener('click', () => $('#importFile').click());
  }

  /* --------------------------------------------- Eventos globales */
  const actions = {
    go: (el) => { closeSheet(); showView(el.dataset.view); },
    new: (el) => openMovementForm({ type: el.dataset.type }),
    detail: (el) => openDetail(el.dataset.id),
    edit: (el) => openMovementForm({ edit: el.dataset.id }),
    delete: (el) => deleteMovement(el.dataset.id),
    'new-refund': (el) => openMovementForm({ type: 'refund', refundOf: el.dataset.id }),
    'close-sheet': () => closeSheet(),
    'close-month': () => openCloseMonth(),
    'edit-initial': () => openInitialForm(),
    archived: (el) => openArchived(Number(el.dataset.index)),
    'delete-archived': async (el) => {
      const i = Number(el.dataset.index);
      const h = data.history[i];
      const ok = await ask({ title: '¿Eliminar este mes cerrado?', message: 'Se borrarán del dispositivo los ' + h.movements.length + ' movimientos del ' + esc(F.formatDate(h.startDate)) + ' al ' + esc(F.formatDate(h.endDate)) + '. El mes actual no cambia.', confirm: 'Eliminar', danger: true, icon: 'i-trash' });
      if (ok && commit({ ...data, history: data.history.filter((_, k) => k !== i) })) { closeSheet(); toast('Período eliminado'); }
    },
    'export-json': () => exportJSON(),
    'export-csv': () => exportCSV('current'),
    'export-csv-all': () => exportCSV('all'),
    'export-csv-archived': (el) => exportCSV('archived', Number(el.dataset.index)),
    import: () => $('#importFile').click(),
    theme: (el) => commit({ ...data, settings: { ...data.settings, theme: el.dataset.value } }),
    currency: (el) => changeCurrency(el.dataset.value),
    'del-cat': (el) => deleteCategory(Number(el.dataset.index)),
    reset: () => resetAll(),
    persist: () => requestPersist(),
    dismiss: (el) => dismiss(el.dataset.key),
    'dismiss-error': () => { loadError = null; renderBanners(); },
    install: async () => {
      const p = ui.installPrompt;
      if (!p) return;
      ui.installPrompt = null;
      p.prompt();
      try { await p.userChoice; } catch (e) { /* ignorar */ }
      render();
    },
  };

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el || el.disabled) return;
    const fn = actions[el.dataset.action];
    if (fn) { e.preventDefault(); fn(el); }
  });

  document.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-form]');
    if (!f) return;
    e.preventDefault();
    if (f.dataset.form === 'appname') {
      const v = f.appName.value.trim().slice(0, 30);
      if (!v) { toast('Escribe un nombre', 'error'); return; }
      if (commit({ ...data, settings: { ...data.settings, appName: v } })) toast('Nombre guardado');
    } else if (f.dataset.form === 'addcat') {
      const v = f.cat.value.trim().slice(0, 40);
      if (!v) return;
      if (data.settings.categories.some((c) => c.toLowerCase() === v.toLowerCase())) { toast('Esa categoría ya existe', 'error'); return; }
      if (v === F.PAYMENT_CATEGORY) { toast('Ese nombre está reservado', 'error'); return; }
      if (commit({ ...data, settings: { ...data.settings, categories: data.settings.categories.concat(v) } })) toast('Categoría añadida');
    }
  });

  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#sheetRoot').classList.contains('open')) closeSheet(); });

  $('#fType').addEventListener('change', (e) => { ui.filters.type = e.target.value; renderHistoryList(); });
  $('#fCat').addEventListener('change', (e) => { ui.filters.category = e.target.value; renderHistoryList(); });
  $('#fQuery').addEventListener('input', (e) => { ui.filters.q = e.target.value; renderHistoryList(); });
  $('#importFile').addEventListener('change', (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; importFile(f); });

  window.matchMedia('(prefers-color-scheme: dark)').addEventListener && window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

  // Si los datos cambian en otra pestaña, se recargan para no sobrescribirlos.
  window.addEventListener('storage', (e) => {
    if (e.key !== S.KEY) return;
    const r = S.load();
    data = r.data;
    closeSheet();
    applyTheme();
    render();
    toast('Datos actualizados desde otra ventana');
  });

  // Instalación (Android / escritorio)
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ui.installPrompt = e; if (data.period) { renderBanners(); renderSettings(); } });
  window.addEventListener('appinstalled', () => { ui.installPrompt = null; toast('Aplicación instalada'); if (data.period) render(); });

  // Al volver a la app tras días, refresca "Hoy/Ayer"
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && data.period && !$('#sheetRoot').classList.contains('open')) render(); });

  /* --------------------------------------------- Service worker */
  function registerSW() {
    if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('service-worker.js').then((reg) => {
        const offer = (w) => {
          if (!navigator.serviceWorker.controller) return;
          toast('Hay una versión nueva de la app.', 'info', { label: 'Actualizar', sticky: true, run: () => { ui.updating = true; w.postMessage({ type: 'SKIP_WAITING' }); } });
        };
        if (reg.waiting) offer(reg.waiting);
        reg.addEventListener('updatefound', () => {
          const w = reg.installing;
          if (w) w.addEventListener('statechange', () => { if (w.state === 'installed') offer(w); });
        });
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
      }).catch((err) => console.warn('Service worker no registrado:', err));
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (ui.updating) { ui.updating = false; location.reload(); } });
    });
  }

  /* --------------------------------------------- Inicio */
  const loaded = S.load();
  data = loaded.data;
  loadError = loaded.error || null;
  applyTheme();
  render();
  registerSW();
  if (isStandalone() && data.period) requestPersist();

  // Acceso para pruebas automáticas (no expone nada fuera del dispositivo).
  window.__finanzas = { get data() { return data; }, version: APP_VERSION };
})();
