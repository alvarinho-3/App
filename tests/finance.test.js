// Pruebas de la lógica financiera. Ejecutar con:  node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../js/finance.js');

const eur = (c) => F.formatMoney(c, 'EUR');
const E = (n) => Math.round(n * 100); // euros → céntimos (solo para escribir las pruebas)
let seq = 0;
const mv = (type, euros, extra) => ({ type, amount: E(euros), date: '2026-12-0' + ((seq++ % 9) + 1), description: type + ' ' + euros, category: 'Otros', ...extra });
function bal(p) { const b = F.computeBalances(p); return { bank: b.bank / 100, debt: b.debt / 100, available: b.available / 100 }; }
function add(p, m) { return F.addMovement(p, m, eur).period; }

test('Escenario obligatorio del enunciado', () => {
  let p = F.newPeriod(E(1500), E(300));
  assert.deepEqual(bal(p), { bank: 1500, debt: 300, available: 1200 });
  p = add(p, mv('debit', 50));
  assert.deepEqual(bal(p), { bank: 1450, debt: 300, available: 1150 });
  p = add(p, mv('credit', 100));
  assert.deepEqual(bal(p), { bank: 1450, debt: 400, available: 1050 });
  p = add(p, mv('credit', 30));
  assert.deepEqual(bal(p), { bank: 1450, debt: 430, available: 1020 });
  p = add(p, mv('income', 500));
  assert.deepEqual(bal(p), { bank: 1950, debt: 430, available: 1520 });
  p = add(p, mv('payment', 130));
  assert.deepEqual(bal(p), { bank: 1820, debt: 300, available: 1520 });
});

test('Ejemplos individuales de cada regla (secciones 4.2 a 4.5)', () => {
  const base = () => F.newPeriod(E(1500), E(300));
  assert.deepEqual(bal(add(base(), mv('debit', 50))), { bank: 1450, debt: 300, available: 1150 });
  assert.deepEqual(bal(add(base(), mv('credit', 100))), { bank: 1500, debt: 400, available: 1100 });
  const p400 = F.newPeriod(E(1500), E(400));
  assert.deepEqual(bal(add(p400, mv('payment', 200))), { bank: 1300, debt: 200, available: 1100 });
  assert.deepEqual(bal(add(base(), mv('income', 500))), { bank: 2000, debt: 300, available: 1700 });
});

test('Pago de tarjeta: no cambia el disponible y no puede superar la deuda', () => {
  let p = F.newPeriod(E(1500), E(300));
  const before = bal(p).available;
  p = add(p, mv('payment', 300));
  assert.equal(bal(p).available, before);
  assert.equal(bal(p).debt, 0);
  assert.throws(() => add(p, mv('payment', 1)), /No hay deuda/);
  const q = F.newPeriod(E(1500), E(300));
  assert.throws(() => add(q, mv('payment', 300.01)), (e) => e.code === 'payment-exceeds' && /€300,01.*€300,00/.test(e.message));
});

test('Devoluciones: débito y crédito, vinculadas a la compra original', () => {
  let p = F.newPeriod(E(1000), E(100));
  let r = F.addMovement(p, mv('debit', 80), eur); p = r.period; const d = r.movement;
  r = F.addMovement(p, mv('credit', 60), eur); p = r.period; const c = r.movement;
  assert.deepEqual(bal(p), { bank: 920, debt: 160, available: 760 });
  // devolución parcial de débito
  p = add(p, { ...mv('refund', 30), refundOf: d.id });
  assert.deepEqual(bal(p), { bank: 950, debt: 160, available: 790 });
  // devolución de crédito: baja la deuda, no toca el banco
  p = add(p, { ...mv('refund', 60), refundOf: c.id, method: 'debit' /* se ignora: hereda crédito */ });
  assert.deepEqual(bal(p), { bank: 950, debt: 100, available: 850 });
  assert.equal(p.movements.at(-1).method, 'credit');
  // no se puede devolver más de lo comprado
  assert.throws(() => add(p, { ...mv('refund', 50.01), refundOf: d.id }), (e) => e.code === 'refund-exceeds');
  assert.equal(F.refundableAmount(p, d.id), E(50));
  // devolución sin vincular (compra de un mes anterior) indicando el método
  p = add(p, { ...mv('refund', 10), method: 'credit' });
  assert.deepEqual(bal(p), { bank: 950, debt: 90, available: 860 });
  assert.throws(() => add(p, mv('refund', 10)), /débito o crédito/);
  // la categoría de la devolución vinculada es la de la compra
  const s = F.summarize(p);
  assert.equal(s.refunds, E(100));
  assert.equal(s.spent, E(80 + 60 - 100));
});

test('Devolución de crédito que dejaría la deuda negativa se rechaza', () => {
  let p = F.newPeriod(E(1000), E(0));
  const r = F.addMovement(p, mv('credit', 50), eur); p = r.period;
  p = add(p, mv('payment', 50)); // ya pagada
  assert.throws(() => add(p, { ...mv('refund', 50), refundOf: r.movement.id }), /negativo/);
});

test('Editar reemplaza el registro original y recalcula', () => {
  let p = F.newPeriod(E(1500), E(300));
  const r = F.addMovement(p, mv('debit', 50), eur); p = r.period;
  const n = p.movements.length;
  p = F.updateMovement(p, r.movement.id, { ...r.movement, amount: E(75.25) }, eur).period;
  assert.equal(p.movements.length, n);
  assert.deepEqual(bal(p), { bank: 1424.75, debt: 300, available: 1124.75 });
  // cambiar de débito a crédito
  p = F.updateMovement(p, r.movement.id, { ...p.movements[0], type: 'credit' }, eur).period;
  assert.deepEqual(bal(p), { bank: 1500, debt: 375.25, available: 1124.75 });
  assert.equal(p.movements[0].method, 'credit');
  assert.equal(p.movements[0].createdAt, r.movement.createdAt);
  assert.ok(p.movements[0].updatedAt);
});

test('Editar un pago: el límite incluye el importe anterior del propio pago', () => {
  let p = F.newPeriod(E(1000), E(300));
  const r = F.addMovement(p, mv('payment', 100), eur); p = r.period;
  p = F.updateMovement(p, r.movement.id, { ...r.movement, amount: E(300) }, eur).period;
  assert.equal(bal(p).debt, 0);
  assert.throws(() => F.updateMovement(p, r.movement.id, { ...r.movement, amount: E(300.5) }, eur), /supera la deuda/);
});

test('Eliminar recalcula y protege la coherencia', () => {
  let p = F.newPeriod(E(1500), E(300));
  let r = F.addMovement(p, mv('credit', 100), eur); p = r.period; const c = r.movement;
  r = F.addMovement(p, mv('debit', 20), eur); p = r.period; const d = r.movement;
  p = F.deleteMovement(p, d.id, eur).period;
  assert.deepEqual(bal(p), { bank: 1500, debt: 400, available: 1100 });
  // pagar 400 y luego intentar borrar la compra de crédito → deuda negativa
  p = add(p, mv('payment', 400));
  assert.throws(() => F.deleteMovement(p, c.id, eur), /negativo/);
  // compra con devoluciones no se puede borrar sin borrar antes la devolución
  let q = F.newPeriod(E(100), 0);
  r = F.addMovement(q, mv('debit', 10), eur); q = r.period;
  q = add(q, { ...mv('refund', 5), refundOf: r.movement.id });
  assert.throws(() => F.deleteMovement(q, r.movement.id, eur), (e) => e.code === 'has-refunds');
  // ni cambiar su tipo
  assert.throws(() => F.updateMovement(q, r.movement.id, { ...r.movement, type: 'credit' }, eur), /no se puede cambiar/);
  assert.throws(() => F.updateMovement(q, r.movement.id, { ...r.movement, amount: E(4) }, eur), /superarían/);
});

test('Cierre mensual: archiva, no arrastra movimientos ni duplica deuda', () => {
  let p = F.newPeriod(E(1500), E(300), '2026-11-01');
  p = add(p, mv('debit', 50)); p = add(p, mv('credit', 100)); p = add(p, mv('payment', 200)); p = add(p, mv('income', 1000));
  const data = { settings: {}, period: p, history: [] };
  const s = F.summarize(p);
  assert.equal(s.finalBank, E(2250)); assert.equal(s.finalDebt, E(200));
  const next = F.closePeriod(data, s.finalBank, s.finalDebt, '2026-12-01');
  assert.equal(next.period.movements.length, 0);
  assert.equal(next.period.initialDebt, E(200));
  assert.equal(next.period.startDate, '2026-12-01');
  assert.deepEqual(bal(next.period), { bank: 2250, debt: 200, available: 2050 });
  assert.equal(next.history.length, 1);
  assert.equal(next.history[0].movements.length, 4);
  assert.equal(next.history[0].summary.payment, E(200));
  assert.equal(next.history[0].endDate, '2026-12-01');
  assert.throws(() => F.closePeriod(data, 0, -1), /negativa/);
});

test('Precisión: sin errores de coma flotante', () => {
  let p = F.newPeriod(0, 0);
  for (let i = 0; i < 1000; i++) p = { ...p, movements: [...p.movements, F.normalizeMovement({ type: 'income', amount: 10, date: '2026-12-01' })] };
  for (let i = 0; i < 3; i++) p = add(p, { type: 'debit', amount: F.parseMoney('0,10', 'EUR').value, date: '2026-12-01' });
  assert.equal(F.computeBalances(p).bank, 10000 - 30);
  assert.equal(eur(F.computeBalances(p).bank), '€99,70');
  assert.equal(F.parseMoney('0,1', 'EUR').value + F.parseMoney('0,2', 'EUR').value, F.parseMoney('0,3', 'EUR').value);
});

test('Formato de moneda', () => {
  assert.equal(F.formatMoney(125050, 'EUR'), '€1.250,50');
  assert.equal(F.formatMoney(125050000, 'CLP'), '$1.250.500');
  assert.equal(F.formatMoney(0, 'EUR'), '€0,00');
  assert.equal(F.formatMoney(-5, 'EUR'), '-€0,05');
  assert.equal(F.formatMoney(-150000, 'CLP'), '-$1.500');
  assert.equal(F.formatMoney(5000, 'EUR', { plus: true }), '+€50,00');
  assert.equal(F.formatMoney(999999999999900, 'CLP'), '$9.999.999.999.999');
  assert.equal(F.formatMoney(-40, 'CLP'), '$0');
});

test('Lectura de importes escritos por el usuario', () => {
  const v = (s, c, o) => F.parseMoney(s, c, o).value;
  const e = (s, c, o) => F.parseMoney(s, c, o).error;
  assert.equal(v('1250', 'EUR'), 125000);
  assert.equal(v('1.250', 'EUR'), 125000);
  assert.equal(v('1.250,50', 'EUR'), 125050);
  assert.equal(v('1250,5', 'EUR'), 125050);
  assert.equal(v('1250.50', 'EUR'), 125050);
  assert.equal(v('€ 1.250,50', 'EUR'), 125050);
  assert.equal(v('1,250.50', 'EUR'), 125050);
  assert.equal(v(',99', 'EUR'), 99);
  assert.equal(v('1.250.500', 'CLP'), 125050000);
  assert.equal(v('$1.250.500', 'CLP'), 125050000);
  assert.equal(v('1250500', 'CLP'), 125050000);
  assert.equal(v('1,250', 'CLP'), 125000);
  assert.equal(v('1500,00', 'CLP'), 150000);
  assert.match(e('1250,5', 'CLP'), /decimales/);
  assert.match(e('1,234', 'EUR'), /dos decimales/);
  assert.match(e('12.34.5', 'EUR'), /miles/);
  assert.match(e('abc', 'EUR'), /no válido/);
  assert.match(e('', 'EUR'), /Introduce/);
  assert.match(e('0', 'EUR'), /mayor que cero/);
  assert.equal(v('0', 'EUR', { allowZero: true }), 0);
  assert.match(e('-5', 'EUR'), /negativo/);
  assert.equal(v('-5', 'EUR', { allowNegative: true }), -500);
  assert.match(e('999999999999999', 'EUR'), /grande/);
  assert.equal(F.toInputValue(125050, 'EUR'), '1250,50');
  assert.equal(F.toInputValue(125000, 'EUR'), '1250');
  assert.equal(F.toInputValue(125050000, 'CLP'), '1250500');
});

test('Cambio de moneda: los valores guardados no se alteran', () => {
  let p = F.newPeriod(150000, 30000);
  p = add(p, { type: 'debit', amount: 5050, date: '2026-12-01' });
  const before = JSON.stringify(p);
  F.formatMoney(F.computeBalances(p).available, 'CLP'); // mostrar en otra moneda no modifica nada
  assert.equal(JSON.stringify(p), before);
  assert.equal(F.formatMoney(F.computeBalances(p).available, 'EUR'), '€1.149,50');
  assert.equal(F.formatMoney(F.computeBalances(p).available, 'CLP'), '$1.150');
});

test('Validación de datos corruptos', () => {
  const ok = F.newPeriod(100, 0);
  assert.equal(F.validatePeriod(ok), null);
  assert.ok(F.validatePeriod({ ...ok, initialBank: 1.5 }));
  assert.ok(F.validatePeriod({ ...ok, initialDebt: -1 }));
  assert.ok(F.validatePeriod({ ...ok, movements: [{ id: 'a', type: 'robo', amount: 1, date: '2026-12-01', description: '', category: '' }] }));
  assert.ok(F.validatePeriod({ ...ok, movements: [{ id: 'a', type: 'debit', amount: -1, date: '2026-12-01', description: '', category: '' }] }));
  assert.ok(F.validatePeriod({ ...ok, movements: [{ id: 'a', type: 'debit', amount: 1, date: '2026-02-30', description: '', category: '' }] }));
  const m = F.normalizeMovement({ type: 'debit', amount: 1, date: '2026-12-01', id: 'x' });
  assert.match(F.validatePeriod({ ...ok, movements: [m, m] }), /duplicados/);
});
