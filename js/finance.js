/*
 * finance.js — Lógica financiera pura (sin acceso al DOM ni al almacenamiento).
 *
 * Reglas clave:
 *  - Todos los importes se guardan como ENTEROS en céntimos (1/100 de la unidad),
 *    tanto para EUR como para CLP. Así nunca se usan decimales de coma flotante
 *    en los cálculos (0,1 + 0,2 siempre da 0,3). En CLP los importes introducidos
 *    son siempre múltiplos de 100 (pesos enteros).
 *  - Los saldos NUNCA se guardan: se recalculan siempre a partir de los saldos
 *    iniciales del período + la lista de movimientos. Por eso editar o eliminar
 *    un movimiento recalcula todo automáticamente y no puede "descuadrar" nada.
 *
 *  Dinero disponible = Saldo bancario − Deuda tarjeta de crédito
 */
(function (root) {
  'use strict';

  const TYPES = {
    debit:   { label: 'Compra con débito',  short: 'Débito',       group: 'expense' },
    credit:  { label: 'Compra con crédito', short: 'Crédito',      group: 'expense' },
    payment: { label: 'Pago de tarjeta',    short: 'Pago tarjeta', group: 'transfer' },
    income:  { label: 'Ingreso',            short: 'Ingreso',      group: 'income' },
    refund:  { label: 'Devolución',         short: 'Devolución',   group: 'income' },
  };
  const TYPE_KEYS = Object.keys(TYPES);

  const DEFAULT_CATEGORIES = [
    'Supermercado', 'Alimentación', 'Transporte', 'Vivienda', 'Servicios',
    'Salud', 'Entretenimiento', 'Compras', 'Viajes', 'Sueldo', 'Otros',
  ];
  const PAYMENT_CATEGORY = 'Pago de tarjeta';

  const CURRENCIES = {
    EUR: { code: 'EUR', symbol: '€', decimals: 2, name: 'Euro' },
    CLP: { code: 'CLP', symbol: '$', decimals: 0, name: 'Peso chileno' },
  };

  // Máximo admitido: 99.999.999.999,99 (cabe holgadamente en un entero seguro)
  const MAX_CENTS = 9999999999999;

  class FinanceError extends Error {
    constructor(code, message) { super(message); this.name = 'FinanceError'; this.code = code; }
  }

  /* ---------------------------------------------------------------- Formato */

  function groupThousands(intStr) {
    return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  /** Formatea céntimos: EUR → €1.250,50 · CLP → $1.250.500 */
  function formatMoney(cents, currency, opts) {
    const o = opts || {};
    const c = CURRENCIES[currency] || CURRENCIES.EUR;
    const abs = Math.abs(cents);
    let intPart, dec = '';
    if (c.decimals === 2) {
      intPart = Math.floor(abs / 100);
      dec = ',' + String(abs % 100).padStart(2, '0');
    } else {
      intPart = Math.round(abs / 100); // solo afecta a importes heredados de EUR con céntimos
    }
    const isZero = intPart === 0 && (dec === '' || dec === ',00');
    let sign = '';
    if (cents < 0 && !isZero) sign = '-';
    else if (o.plus && cents > 0) sign = '+';
    return sign + c.symbol + groupThousands(String(intPart)) + dec;
  }

  /** Valor para rellenar un campo de importe al editar (sin símbolo ni miles). */
  function toInputValue(cents, currency) {
    const c = CURRENCIES[currency] || CURRENCIES.EUR;
    const neg = cents < 0 ? '-' : '';
    const abs = Math.abs(cents);
    if (c.decimals === 0) return neg + String(Math.round(abs / 100));
    const d = abs % 100;
    return neg + Math.floor(abs / 100) + (d ? ',' + String(d).padStart(2, '0') : '');
  }

  /**
   * Interpreta lo que escribe el usuario y devuelve { value } en céntimos o { error }.
   * Acepta: 1250 · 1.250 · 1250,5 · 1.250,50 · 1250.50 · €1.250,50 · $1.250.500
   */
  function parseMoney(input, currency, opts) {
    const o = opts || {};
    let s = String(input == null ? '' : input).replace(/[\s €$]/g, '');
    let neg = false;
    if (s.startsWith('-')) {
      if (!o.allowNegative) return { error: 'El importe no puede ser negativo.' };
      neg = true; s = s.slice(1);
    }
    if (!s) return { error: 'Introduce un importe.' };
    if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return { error: 'Importe no válido. Usa solo números.' };

    const lastComma = s.lastIndexOf(','), lastDot = s.lastIndexOf('.');
    const nComma = (s.match(/,/g) || []).length, nDot = (s.match(/\./g) || []).length;
    let decSep = null;
    if (lastComma >= 0 && lastDot >= 0) {
      decSep = lastComma > lastDot ? ',' : '.';
      if ((decSep === ',' && nComma > 1) || (decSep === '.' && nDot > 1)) return { error: 'Importe no válido.' };
    } else if (lastComma >= 0) {
      const after = s.length - lastComma - 1;
      // En euros la coma es siempre decimal; en pesos "1,250" se interpreta como miles.
      if (nComma === 1 && (currency !== 'CLP' || after !== 3)) decSep = ',';
    } else if (lastDot >= 0) {
      const after = s.length - lastDot - 1;
      // "1.250" = mil doscientos cincuenta; "12.5" o "12.50" = decimales (teclado con punto).
      if (nDot === 1 && after !== 3) decSep = '.';
    }

    let intPart = s, decPart = '';
    if (decSep) {
      const i = s.lastIndexOf(decSep);
      intPart = s.slice(0, i); decPart = s.slice(i + 1);
    }
    if (intPart === '') intPart = '0';
    if (/[.,]/.test(intPart) && !/^\d{1,3}([.,]\d{3})+$/.test(intPart)) {
      return { error: 'Separador de miles mal colocado.' };
    }
    if (decSep && decPart === '') decPart = '0';
    if (!/^\d*$/.test(decPart)) return { error: 'Importe no válido.' };
    if (decPart.length > 2) return { error: 'Máximo dos decimales.' };
    if (currency === 'CLP' && /[1-9]/.test(decPart)) return { error: 'Los pesos chilenos no llevan decimales.' };

    const digits = intPart.replace(/[.,]/g, '').replace(/^0+(?=\d)/, '');
    if (digits.length > 14) return { error: 'Importe demasiado grande.' };
    const cents = Number(digits) * 100 + (currency === 'CLP' ? 0 : Number((decPart + '00').slice(0, 2)));
    if (!Number.isSafeInteger(cents) || cents > MAX_CENTS) return { error: 'Importe demasiado grande.' };
    if (cents === 0 && !o.allowZero) return { error: 'El importe debe ser mayor que cero.' };
    return { value: neg ? -cents : cents };
  }

  /* ------------------------------------------------------------------ Fechas */

  function todayISO(d) {
    const x = d || new Date();
    return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
  }
  function isValidDate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const [y, m, d] = s.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  }
  const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];
  const MONTHS_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  function formatDate(iso, opts) {
    if (!isValidDate(iso)) return iso || '';
    const [y, m, d] = iso.split('-').map(Number);
    if (opts && opts.long) return d + ' de ' + MONTHS_LONG[m - 1] + ' de ' + y;
    return d + ' ' + MONTHS[m - 1] + ' ' + y;
  }

  function uid() {
    if (root.crypto && typeof root.crypto.randomUUID === 'function') return root.crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  /* --------------------------------------------------------------- Cálculos */

  /** Efecto de un movimiento sobre { bank, debt }. */
  function effect(m) {
    switch (m.type) {
      case 'debit':   return { bank: -m.amount, debt: 0 };
      case 'credit':  return { bank: 0, debt: m.amount };
      case 'payment': return { bank: -m.amount, debt: -m.amount };
      case 'income':  return { bank: m.amount, debt: 0 };
      case 'refund':  return m.method === 'credit' ? { bank: 0, debt: -m.amount } : { bank: m.amount, debt: 0 };
      default: throw new FinanceError('type', 'Tipo de movimiento desconocido: ' + m.type);
    }
  }

  /** Efecto sobre el dinero disponible (bank − debt). */
  function availableEffect(m) { const e = effect(m); return e.bank - e.debt; }

  function computeBalances(period) {
    let bank = period.initialBank, debt = period.initialDebt;
    for (const m of period.movements) {
      const e = effect(m);
      bank += e.bank; debt += e.debt;
    }
    return { bank, debt, available: bank - debt };
  }

  function refundedAmount(period, originalId, excludeId) {
    let sum = 0;
    for (const m of period.movements) {
      if (m.type === 'refund' && m.refundOf === originalId && m.id !== excludeId) sum += m.amount;
    }
    return sum;
  }

  /** Cuánto queda por devolver de una compra. */
  function refundableAmount(period, originalId, excludeId) {
    const o = period.movements.find((x) => x.id === originalId);
    if (!o || (o.type !== 'debit' && o.type !== 'credit')) return 0;
    return o.amount - refundedAmount(period, originalId, excludeId);
  }

  /** Categoría efectiva (las devoluciones vinculadas heredan la de la compra). */
  function effectiveCategory(period, m) {
    if (m.type === 'refund' && m.refundOf) {
      const o = period.movements.find((x) => x.id === m.refundOf);
      if (o) return o.category;
    }
    return m.category;
  }

  function summarize(period) {
    const s = { income: 0, debit: 0, credit: 0, payment: 0, refundDebit: 0, refundCredit: 0, count: period.movements.length };
    const cat = {};
    const addCat = (name, v) => { const k = name || 'Otros'; cat[k] = (cat[k] || 0) + v; };
    for (const m of period.movements) {
      switch (m.type) {
        case 'income': s.income += m.amount; break;
        case 'debit': s.debit += m.amount; addCat(m.category, m.amount); break;
        case 'credit': s.credit += m.amount; addCat(m.category, m.amount); break;
        case 'payment': s.payment += m.amount; break;
        case 'refund':
          if (m.method === 'credit') s.refundCredit += m.amount; else s.refundDebit += m.amount;
          addCat(effectiveCategory(period, m), -m.amount);
          break;
      }
    }
    s.refunds = s.refundDebit + s.refundCredit;
    s.spent = s.debit + s.credit - s.refunds; // gasto neto del período
    const b = computeBalances(period);
    s.initialBank = period.initialBank;
    s.initialDebt = period.initialDebt;
    s.initialAvailable = period.initialBank - period.initialDebt;
    s.finalBank = b.bank;
    s.finalDebt = b.debt;
    s.available = b.available;
    s.categories = Object.keys(cat).map((k) => ({ name: k, amount: cat[k] }))
      .filter((x) => x.amount > 0).sort((a, b2) => b2.amount - a.amount);
    return s;
  }

  function sortMovements(list) {
    return list.slice().sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return (b.createdAt || '') < (a.createdAt || '') ? -1 : (b.createdAt || '') > (a.createdAt || '') ? 1 : 0;
    });
  }

  /* -------------------------------------------------------------- Validación */

  function validateMovement(m) {
    if (!m || typeof m !== 'object') return 'Movimiento no válido.';
    if (typeof m.id !== 'string' || !m.id) return 'Movimiento sin identificador.';
    if (!TYPE_KEYS.includes(m.type)) return 'Tipo de movimiento no válido.';
    if (!Number.isSafeInteger(m.amount) || m.amount <= 0 || m.amount > MAX_CENTS) return 'El importe debe ser mayor que cero.';
    if (!isValidDate(m.date)) return 'Fecha no válida.';
    if (typeof m.description !== 'string' || m.description.length > 140) return 'Descripción no válida (máx. 140 caracteres).';
    if (typeof m.category !== 'string' || m.category.length > 40) return 'Categoría no válida.';
    if (m.type === 'refund' && m.method !== 'debit' && m.method !== 'credit') return 'Indica si la compra devuelta fue con débito o crédito.';
    if (m.refundOf != null && (m.type !== 'refund' || typeof m.refundOf !== 'string')) return 'Vínculo de devolución no válido.';
    return null;
  }

  /** Comprueba todas las reglas del período. Devuelve null si es correcto o el mensaje de error. */
  function validatePeriod(period, fmt) {
    const f = fmt || ((c) => String(c / 100));
    if (!period || typeof period !== 'object') return 'Período no válido.';
    if (!Number.isSafeInteger(period.initialBank) || Math.abs(period.initialBank) > MAX_CENTS) return 'Saldo bancario inicial no válido.';
    if (!Number.isSafeInteger(period.initialDebt) || period.initialDebt < 0 || period.initialDebt > MAX_CENTS) return 'La deuda inicial no puede ser negativa.';
    if (!Array.isArray(period.movements)) return 'Lista de movimientos no válida.';
    const ids = new Set();
    for (const m of period.movements) {
      const err = validateMovement(m);
      if (err) return err;
      if (ids.has(m.id)) return 'Hay movimientos duplicados.';
      ids.add(m.id);
    }
    for (const m of period.movements) {
      if (m.type !== 'refund' || !m.refundOf) continue;
      const o = period.movements.find((x) => x.id === m.refundOf);
      if (!o) return 'Una devolución apunta a una compra que no existe.';
      if (o.type !== 'debit' && o.type !== 'credit') {
        return 'La compra "' + (o.description || o.category) + '" tiene devoluciones asociadas y debe seguir siendo una compra con débito o crédito.';
      }
      if (m.method !== o.type) {
        return 'La compra "' + (o.description || o.category) + '" tiene devoluciones asociadas: no se puede cambiar entre débito y crédito.';
      }
    }
    for (const o of period.movements) {
      if (o.type !== 'debit' && o.type !== 'credit') continue;
      const r = refundedAmount(period, o.id);
      if (r > o.amount) {
        return 'Las devoluciones de "' + (o.description || o.category) + '" (' + f(r) + ') superarían el importe de la compra (' + f(o.amount) + ').';
      }
    }
    const b = computeBalances(period);
    if (b.debt < 0) {
      return 'La operación dejaría la deuda de la tarjeta en negativo (' + f(b.debt) + '). Revisa los pagos o devoluciones con crédito registrados.';
    }
    return null;
  }

  /* --------------------------------------------- Operaciones (inmutables) */

  function check(next, fmt) {
    const err = validatePeriod(next, fmt);
    if (err) throw new FinanceError('invalid', err);
    return next;
  }

  /** Normaliza los campos de un movimiento según su tipo. */
  function normalizeMovement(m) {
    const n = {
      id: m.id || uid(),
      type: m.type,
      description: String(m.description || '').trim().slice(0, 140),
      amount: m.amount,
      date: m.date,
      category: String(m.category || '').trim().slice(0, 40),
      method: null,
      refundOf: null,
      createdAt: m.createdAt || new Date().toISOString(),
      updatedAt: m.updatedAt || null,
    };
    if (n.type === 'debit') n.method = 'debit';
    else if (n.type === 'credit') n.method = 'credit';
    else if (n.type === 'payment' || n.type === 'income') n.method = 'bank';
    else if (n.type === 'refund') { n.method = m.method; n.refundOf = m.refundOf || null; }
    if (n.type === 'payment') n.category = PAYMENT_CATEGORY;
    if (!n.category) n.category = 'Otros';
    return n;
  }

  function paymentGuard(period, m, excludeId, fmt) {
    if (m.type !== 'payment') return;
    const others = { ...period, movements: period.movements.filter((x) => x.id !== excludeId) };
    const debt = computeBalances(others).debt;
    if (debt <= 0) throw new FinanceError('no-debt', 'No hay deuda de tarjeta pendiente: no se puede registrar un pago.');
    if (m.amount > debt) {
      throw new FinanceError('payment-exceeds', 'El pago (' + fmt(m.amount) + ') supera la deuda actual de la tarjeta (' + fmt(debt) + ').');
    }
  }

  function refundGuard(period, m, excludeId, fmt) {
    if (m.type !== 'refund' || !m.refundOf) return;
    const o = period.movements.find((x) => x.id === m.refundOf);
    if (!o || (o.type !== 'debit' && o.type !== 'credit')) throw new FinanceError('refund-orphan', 'La compra original no existe.');
    const max = refundableAmount(period, o.id, excludeId);
    if (m.amount > max) {
      throw new FinanceError('refund-exceeds', 'La devolución (' + fmt(m.amount) + ') supera lo pendiente de devolver de esa compra (' + fmt(max) + ').');
    }
  }

  /** Una devolución vinculada usa siempre el método (débito/crédito) de la compra original. */
  function inheritRefundMethod(period, m) {
    if (m.type === 'refund' && m.refundOf) {
      const o = period.movements.find((x) => x.id === m.refundOf);
      if (o && (o.type === 'debit' || o.type === 'credit')) m.method = o.type;
    }
    return m;
  }

  function addMovement(period, input, fmt) {
    const f = fmt || ((c) => String(c / 100));
    const m = inheritRefundMethod(period, normalizeMovement(input));
    const err = validateMovement(m);
    if (err) throw new FinanceError('invalid', err);
    paymentGuard(period, m, null, f);
    refundGuard(period, m, null, f);
    return { period: check({ ...period, movements: [...period.movements, m] }, f), movement: m };
  }

  function updateMovement(period, id, input, fmt) {
    const f = fmt || ((c) => String(c / 100));
    const idx = period.movements.findIndex((x) => x.id === id);
    if (idx < 0) throw new FinanceError('not-found', 'El movimiento ya no existe.');
    const old = period.movements[idx];
    const m = inheritRefundMethod(period, normalizeMovement({ ...input, id: old.id, createdAt: old.createdAt, updatedAt: new Date().toISOString() }));
    if (m.refundOf === m.id) throw new FinanceError('invalid', 'Una devolución no puede apuntar a sí misma.');
    const err = validateMovement(m);
    if (err) throw new FinanceError('invalid', err);
    paymentGuard(period, m, id, f);
    refundGuard(period, m, id, f);
    const movements = period.movements.slice();
    movements[idx] = m; // se reemplaza el registro original (sin duplicar)
    return { period: check({ ...period, movements }, f), movement: m };
  }

  function deleteMovement(period, id, fmt) {
    const f = fmt || ((c) => String(c / 100));
    const m = period.movements.find((x) => x.id === id);
    if (!m) throw new FinanceError('not-found', 'El movimiento ya no existe.');
    if (period.movements.some((x) => x.type === 'refund' && x.refundOf === id)) {
      throw new FinanceError('has-refunds', 'Esta compra tiene devoluciones asociadas. Elimina primero esas devoluciones.');
    }
    return { period: check({ ...period, movements: period.movements.filter((x) => x.id !== id) }, f) };
  }

  function setInitialBalances(period, initialBank, initialDebt, fmt) {
    return check({ ...period, initialBank, initialDebt }, fmt);
  }

  function newPeriod(initialBank, initialDebt, startDate) {
    const p = { id: uid(), startDate: startDate || todayISO(), initialBank, initialDebt, movements: [] };
    const err = validatePeriod(p);
    if (err) throw new FinanceError('invalid', err);
    return p;
  }

  /** Cierra el período actual: lo archiva con su resumen y abre uno nuevo con los saldos indicados. */
  function closePeriod(data, newBank, newDebt, today) {
    const day = today || todayISO();
    const closed = { ...data.period, endDate: day, closedAt: new Date().toISOString(), summary: summarize(data.period) };
    const period = newPeriod(newBank, newDebt, day);
    return { ...data, period, history: [closed, ...(data.history || [])] };
  }

  const api = {
    TYPES, TYPE_KEYS, DEFAULT_CATEGORIES, PAYMENT_CATEGORY, CURRENCIES, MAX_CENTS, FinanceError,
    formatMoney, toInputValue, parseMoney, todayISO, isValidDate, formatDate, uid,
    effect, availableEffect, computeBalances, refundedAmount, refundableAmount, effectiveCategory,
    summarize, sortMovements, validateMovement, validatePeriod, normalizeMovement,
    addMovement, updateMovement, deleteMovement, setInitialBalances, newPeriod, closePeriod,
  };

  root.Finance = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
