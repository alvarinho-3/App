/*
 * storage.js — Guardado local (localStorage), validación e importación de respaldos.
 * Nada sale del dispositivo.
 */
(function (root) {
  'use strict';
  const F = root.Finance;
  const KEY = 'finanzas-pwa:data';
  const SCHEMA = 1;
  const APP_ID = 'finanzas-pwa';

  function defaultData() {
    return {
      app: APP_ID,
      version: SCHEMA,
      settings: {
        currency: 'EUR',
        theme: 'auto',
        appName: 'Mis Finanzas',
        categories: F.DEFAULT_CATEGORIES.slice(),
        lastBackup: null,
      },
      period: null,
      history: [],
    };
  }

  function cleanCategories(list) {
    const out = [];
    for (const c of Array.isArray(list) ? list : []) {
      if (typeof c !== 'string') continue;
      const t = c.trim().slice(0, 40);
      if (t && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t);
    }
    if (!out.length) return F.DEFAULT_CATEGORIES.slice();
    return out;
  }

  function checkPeriod(p, label) {
    if (!p || typeof p !== 'object') return label + ': estructura no válida.';
    if (typeof p.id !== 'string' || !F.isValidDate(p.startDate)) return label + ': falta el identificador o la fecha de inicio.';
    const err = F.validatePeriod(p);
    return err ? label + ': ' + err : null;
  }

  /** Valida y normaliza un objeto de datos completo (propio o importado). */
  function validateData(d) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) return { ok: false, error: 'El archivo no contiene datos válidos.' };
    if (d.app !== APP_ID) return { ok: false, error: 'El archivo no es un respaldo de esta aplicación.' };
    if (typeof d.version !== 'number' || d.version > SCHEMA) return { ok: false, error: 'El respaldo es de una versión más nueva de la aplicación.' };
    const s = d.settings;
    if (!s || typeof s !== 'object') return { ok: false, error: 'Faltan los ajustes en el respaldo.' };
    if (!F.CURRENCIES[s.currency]) return { ok: false, error: 'Moneda no válida en el respaldo.' };
    const settings = {
      currency: s.currency,
      theme: ['auto', 'light', 'dark'].includes(s.theme) ? s.theme : 'auto',
      appName: typeof s.appName === 'string' && s.appName.trim() ? s.appName.trim().slice(0, 30) : 'Mis Finanzas',
      categories: cleanCategories(s.categories),
      lastBackup: typeof s.lastBackup === 'string' ? s.lastBackup : null,
    };
    if (d.period !== null && d.period !== undefined) {
      const err = checkPeriod(d.period, 'Período actual');
      if (err) return { ok: false, error: err };
    }
    if (d.history !== undefined && !Array.isArray(d.history)) return { ok: false, error: 'Historial de períodos no válido.' };
    const history = d.history || [];
    for (let i = 0; i < history.length; i++) {
      const err = checkPeriod(history[i], 'Período archivado ' + (i + 1));
      if (err) return { ok: false, error: err };
      if (!F.isValidDate(history[i].endDate)) return { ok: false, error: 'Período archivado ' + (i + 1) + ': fecha de cierre no válida.' };
    }
    // Se reconstruyen los objetos con solo los campos conocidos (y se recalculan los resúmenes).
    const pick = (p) => ({
      id: p.id, startDate: p.startDate, initialBank: p.initialBank, initialDebt: p.initialDebt,
      movements: p.movements.map((m) => ({
        id: m.id, type: m.type, description: m.description, amount: m.amount, date: m.date,
        category: m.category, method: m.method || null, refundOf: m.refundOf || null,
        createdAt: typeof m.createdAt === 'string' ? m.createdAt : null,
        updatedAt: typeof m.updatedAt === 'string' ? m.updatedAt : null,
      })),
    });
    const data = {
      app: APP_ID,
      version: SCHEMA,
      settings,
      period: d.period ? pick(d.period) : null,
      history: history.map((h) => {
        const p = pick(h);
        return { ...p, endDate: h.endDate, closedAt: typeof h.closedAt === 'string' ? h.closedAt : null, summary: F.summarize(p) };
      }),
    };
    return { ok: true, data };
  }

  function load() {
    let raw = null;
    try { raw = root.localStorage.getItem(KEY); } catch (e) { return { data: defaultData(), error: 'El navegador no permite guardar datos (¿modo privado?).' }; }
    if (!raw) return { data: defaultData() };
    try {
      const r = validateData(JSON.parse(raw));
      if (r.ok) return { data: r.data };
      throw new Error(r.error);
    } catch (e) {
      // No se pierde nada: se aparta la copia dañada para poder recuperarla.
      try { root.localStorage.setItem(KEY + ':danado-' + Date.now(), raw); } catch (_) { /* sin espacio */ }
      return { data: defaultData(), error: 'Los datos guardados estaban dañados (' + e.message + '). Se apartó una copia; puedes importar tu último respaldo.' };
    }
  }

  /** Guarda. Lanza una excepción si no hay espacio (la app la captura y revierte). */
  function save(data) {
    root.localStorage.setItem(KEY, JSON.stringify(data));
  }

  function clearAll() {
    const keys = [];
    for (let i = 0; i < root.localStorage.length; i++) {
      const k = root.localStorage.key(i);
      if (k && k.startsWith('finanzas-pwa:')) keys.push(k);
    }
    keys.forEach((k) => root.localStorage.removeItem(k));
  }

  function usedBytes() {
    let total = 0;
    try {
      for (let i = 0; i < root.localStorage.length; i++) {
        const k = root.localStorage.key(i);
        if (k && k.startsWith('finanzas-pwa:')) total += (k.length + (root.localStorage.getItem(k) || '').length) * 2;
      }
    } catch (_) { /* ignorar */ }
    return total;
  }

  /** Texto JSON del respaldo completo. */
  function exportJSON(data) {
    return JSON.stringify({ ...data, exportedAt: new Date().toISOString() }, null, 2);
  }

  /** Lee el texto de un archivo de respaldo. Devuelve { ok, data } o { ok:false, error }. */
  function parseBackup(text) {
    let obj;
    try { obj = JSON.parse(text); } catch (e) { return { ok: false, error: 'El archivo no es un JSON válido.' }; }
    return validateData(obj);
  }

  root.Store = { KEY, SCHEMA, APP_ID, defaultData, validateData, load, save, clearAll, usedBytes, exportJSON, parseBackup, cleanCategories };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.Store;
})(typeof globalThis !== 'undefined' ? globalThis : this);
