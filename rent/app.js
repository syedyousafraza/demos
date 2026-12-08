/* Rent Tracker for Small Landlords — offline app, no server, no account.
   Data lives in the browser's localStorage only.
   Pure logic (testable in Node) is defined first; the browser UI follows.
   en-GB copy. Currency is a setting: USD / GBP / PKR / EUR. */
(function (root) {
  'use strict';

  /* ---------- pure helpers ---------- */
  function daysInMonth(year, month0) { return new Date(year, month0 + 1, 0).getDate(); }
  function dueDateFor(year, month0, dueDay) {
    var d = Math.max(1, Math.min(31, dueDay || 1));
    return new Date(year, month0, Math.min(d, daysInMonth(year, month0)));
  }
  function parseDate(s) { // 'YYYY-MM-DD' -> local Date, null if invalid
    if (!s) return null;
    var p = String(s).split('-'); if (p.length !== 3) return null;
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    return isNaN(d.getTime()) ? null : d;
  }
  function isoDate(d) {
    function z(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate());
  }
  function monthKey(year, month0) { return year + '-' + (month0 < 9 ? '0' : '') + (month0 + 1); }
  function diffDays(a, b) { // whole days from b to a
    return Math.round((new Date(a.getFullYear(), a.getMonth(), a.getDate()) -
      new Date(b.getFullYear(), b.getMonth(), b.getDate())) / 86400000);
  }
  function round2(n) { return Math.round((+n || 0) * 100) / 100; }

  var SYMBOLS = { USD: '$', GBP: '\u00A3', PKR: 'Rs ', EUR: '\u20AC' };
  function currencySymbol(code) { return SYMBOLS[code] || '$'; }
  function formatMoney(amount, code) {
    var n = round2(amount);
    return currencySymbol(code) + n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  /* Late fee for one month's rent.
     rent: monthly rent. dueDate: Date rent was due. paidDate: Date paid, or null if unpaid.
     graceDays: days after the due date before a fee applies. feeType: 'fixed' | 'percent'.
     feeValue: fixed amount, or % of rent when feeType is 'percent'. asOf: Date used when unpaid.
     Returns { fee, daysLate, late } — fee is 0 when paid within grace, or not yet past grace. */
  function calcLateFee(opts) {
    var rent = +opts.rent || 0;
    var due = opts.dueDate instanceof Date ? opts.dueDate : parseDate(opts.dueDate);
    var paid = opts.paidDate ? (opts.paidDate instanceof Date ? opts.paidDate : parseDate(opts.paidDate)) : null;
    var asOf = opts.asOf ? (opts.asOf instanceof Date ? opts.asOf : parseDate(opts.asOf)) : new Date();
    if (!due || rent <= 0) return { fee: 0, daysLate: 0, late: false };
    var ref = paid || asOf;
    var daysLate = Math.max(0, diffDays(ref, due) - (+opts.graceDays || 0));
    if (daysLate <= 0) return { fee: 0, daysLate: 0, late: false };
    var fee = opts.feeType === 'percent' ? round2(rent * (+opts.feeValue || 0) / 100) : round2(+opts.feeValue || 0);
    return { fee: fee, daysLate: daysLate, late: true };
  }

  /* One month's ledger row for one tenant.
     payments: all payments; only those dated in this month count towards this month.
     A payment dated in a later month does not clear an earlier month. */
  function monthLedger(tenant, payments, year, month0, settings, asOf) {
    asOf = asOf ? (asOf instanceof Date ? asOf : parseDate(asOf)) : new Date();
    var due = dueDateFor(year, month0, tenant.dueDay);
    var inMonth = (payments || []).filter(function (p) {
      if (p.tenantId !== tenant.id) return false;
      var d = parseDate(p.date); if (!d) return false;
      return d.getFullYear() === year && d.getMonth() === month0;
    });
    var paid = round2(inMonth.reduce(function (s, p) { return s + (+p.amount || 0); }, 0));
    var firstPaid = inMonth.length ? parseDate(inMonth.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; })[0].date) : null;
    var feeInfo = calcLateFee({ rent: tenant.monthlyRent, dueDate: due, paidDate: firstPaid, graceDays: settings.graceDays, feeType: settings.feeType, feeValue: settings.feeValue, asOf: asOf });
    // No fee on a month that has not yet fallen due.
    if (diffDays(asOf, due) <= 0 && !firstPaid) feeInfo = { fee: 0, daysLate: 0, late: false };
    var rent = round2(+tenant.monthlyRent || 0);
    var dueTotal = round2(rent + feeInfo.fee);
    var balance = round2(dueTotal - paid);
    var status = paid >= dueTotal ? (feeInfo.late ? 'Paid late' : 'Paid')
      : paid >= rent ? (feeInfo.late ? 'Paid late' : 'Part-paid')
      : paid > 0 ? 'Part-paid'
      : (diffDays(asOf, due) > (+settings.graceDays || 0) ? 'Late' : 'Due');
    return { tenantId: tenant.id, year: year, month: month0, key: monthKey(year, month0), dueDate: isoDate(due), rent: rent, fee: feeInfo.fee, daysLate: feeInfo.daysLate, dueTotal: dueTotal, paid: paid, balance: balance, status: status, paidDate: firstPaid ? isoDate(firstPaid) : null };
  }

  function firstMonth(tenant) {
    var d = parseDate(tenant.moveIn) || new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  }
  function monthsBetween(a, b) { // inclusive list of {year, month} from a to b
    var out = [], y = a.year, m = a.month;
    while (y < b.year || (y === b.year && m <= b.month)) { out.push({ year: y, month: m }); m++; if (m > 11) { m = 0; y++; } }
    return out;
  }

  /* Full balance for a tenant: every month from move-in to the asOf month. */
  function tenantBalance(tenant, payments, settings, asOf) {
    asOf = asOf ? (asOf instanceof Date ? asOf : parseDate(asOf)) : new Date();
    var rows = monthsBetween(firstMonth(tenant), { year: asOf.getFullYear(), month: asOf.getMonth() })
      .map(function (mm) { return monthLedger(tenant, payments, mm.year, mm.month, settings, asOf); });
    var totalPaid = round2((payments || []).filter(function (p) { return p.tenantId === tenant.id; })
      .reduce(function (s, p) { return s + (+p.amount || 0); }, 0));
    var totalDue = round2(rows.reduce(function (s, r) { return s + r.dueTotal; }, 0));
    return { tenantId: tenant.id, rows: rows, totalDue: totalDue, totalPaid: totalPaid, balance: round2(totalDue - totalPaid), months: rows.length };
  }

  /* Monthly dashboard totals for one calendar month. */
  function monthlyTotals(tenants, payments, settings, year, month0, asOf) {
    var rows = (tenants || []).filter(function (t) { return t.active !== false; })
      .map(function (t) { return monthLedger(t, payments, year, month0, settings, asOf); });
    var expected = round2(rows.reduce(function (s, r) { return s + r.dueTotal; }, 0));
    var collected = round2(rows.reduce(function (s, r) { return s + r.paid; }, 0));
    var fees = round2(rows.reduce(function (s, r) { return s + r.fee; }, 0));
    var outstanding = round2(rows.reduce(function (s, r) { return s + Math.max(0, r.balance); }, 0));
    return { year: year, month: month0, key: monthKey(year, month0), expected: expected, collected: collected, fees: fees, outstanding: outstanding, paidCount: rows.filter(function (r) { return r.status === 'Paid' || r.status === 'Paid late'; }).length, tenantCount: rows.length, rows: rows };
  }

  /* Who owes what right now: tenants with a positive balance, largest first. */
  function arrearsList(tenants, payments, settings, asOf) {
    asOf = asOf ? (asOf instanceof Date ? asOf : parseDate(asOf)) : new Date();
    return (tenants || []).filter(function (t) { return t.active !== false; })
      .map(function (t) { var b = tenantBalance(t, payments, settings, asOf); return { tenant: t, balance: b.balance, totalPaid: b.totalPaid, months: b.rows.filter(function (r) { return r.balance > 0; }).map(function (r) { return r.key; }) }; })
      .filter(function (x) { return x.balance > 0; })
      .sort(function (a, b) { return b.balance - a.balance; });
  }

  function escapeCsv(v) {
    var s = String(v == null ? '' : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  /* CSV of the full ledger: one row per tenant per month, plus payment rows. */
  function ledgerCSV(tenants, payments, settings, asOf) {
    asOf = asOf ? (asOf instanceof Date ? asOf : parseDate(asOf)) : new Date();
    var lines = [['Tenant', 'Unit', 'Month', 'Due date', 'Rent', 'Late fee', 'Total due', 'Paid', 'Balance', 'Status', 'Paid date'].map(escapeCsv).join(',')];
    (tenants || []).forEach(function (t) {
      tenantBalance(t, payments, settings, asOf).rows.forEach(function (r) {
        lines.push([t.name, t.unitLabel || '', r.key, r.dueDate, r.rent.toFixed(2), r.fee.toFixed(2), r.dueTotal.toFixed(2), r.paid.toFixed(2), r.balance.toFixed(2), r.status, r.paidDate || ''].map(escapeCsv).join(','));
      });
    });
    lines.push('');
    lines.push(['Payments', '', '', '', '', '', '', '', '', '', ''].map(escapeCsv).join(','));
    lines.push(['Tenant', 'Date', 'Amount', 'Method', 'Note', '', '', '', '', '', ''].map(escapeCsv).join(','));
    (payments || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).forEach(function (p) {
      var t = (tenants || []).find(function (x) { return x.id === p.tenantId; });
      lines.push([(t ? t.name : p.tenantId), p.date, (+p.amount || 0).toFixed(2), p.method || '', p.note || '', '', '', '', '', '', ''].map(escapeCsv).join(','));
    });
    return lines.join('\n');
  }

  var pure = { daysInMonth: daysInMonth, dueDateFor: dueDateFor, parseDate: parseDate, isoDate: isoDate, monthKey: monthKey, diffDays: diffDays, round2: round2, currencySymbol: currencySymbol, formatMoney: formatMoney, calcLateFee: calcLateFee, monthLedger: monthLedger, tenantBalance: tenantBalance, monthlyTotals: monthlyTotals, arrearsList: arrearsList, ledgerCSV: ledgerCSV, escapeCsv: escapeCsv };
  root.RentTracker = pure;

  /* ---------- browser UI (only runs in a browser) ---------- */
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    if (typeof module !== 'undefined' && module.exports) module.exports = pure;
    return;
  }

  var LIMIT = window.RENT_TRACKER_LIMIT || null; // lite version: {properties:1, tenants:2}
  var DEMO = !!window.RENT_TRACKER_DEMO;
  var STORE_KEY = DEMO ? 'rentTrackerDemoV1' : 'rentTrackerV1';
  var uid = function () { return 'id' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); };
  function todayIso() { return isoDate(new Date()); }

  function defaultState() {
    return {
      settings: { landlordName: '', currency: 'USD', graceDays: 5, feeType: 'fixed', feeValue: 25 },
      properties: [], units: [], tenants: [], payments: []
    };
  }
  function demoState() {
    var s = defaultState();
    s.settings.landlordName = 'Demo Landlord';
    s.properties = [
      { id: 'p1', name: '12 Maple Street', address: '12 Maple Street' },
      { id: 'p2', name: '8 Oak Avenue, Flat B', address: '8 Oak Avenue' }
    ];
    s.units = [
      { id: 'u1', propertyId: 'p1', label: 'Flat 1 — 12 Maple Street' },
      { id: 'u2', propertyId: 'p1', label: 'Flat 2 — 12 Maple Street' },
      { id: 'u3', propertyId: 'p2', label: 'Flat B — 8 Oak Avenue' }
    ];
    s.tenants = [
      { id: 't1', name: 'Amina Khan', unitId: 'u1', unitLabel: 'Flat 1 — 12 Maple Street', monthlyRent: 500, dueDay: 1, contact: 'amina@example.com · 07123 456789', moveIn: '2026-01-01', active: true },
      { id: 't2', name: 'James Osei', unitId: 'u3', unitLabel: 'Flat B — 8 Oak Avenue', monthlyRent: 650, dueDay: 5, contact: 'james@example.com · 07234 567890', moveIn: '2026-02-01', active: true }
    ];
    var now = new Date(), y = now.getFullYear(), m = now.getMonth();
    function iso(y2, m2, d) { return isoDate(new Date(y2, m2, d)); }
    s.payments = [
      { id: 'pay1', tenantId: 't1', date: iso(y, m - 1, 1), amount: 500, method: 'bank', note: 'November rent — on time' },
      { id: 'pay2', tenantId: 't2', date: iso(y, m - 1, 10), amount: 650, method: 'transfer', note: 'November rent — 5 days late, fee applies' },
      { id: 'pay3', tenantId: 't1', date: iso(y, m, 1), amount: 500, method: 'bank', note: 'December rent — on time' }
    ];
    return s;
  }

  var state = load();
  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) { var s = JSON.parse(raw); if (s && s.tenants) return s; }
    } catch (e) { /* corrupted storage: start fresh */ }
    if (DEMO) return demoState();
    return defaultState();
  }
  function save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { alert('Could not save — browser storage is full or blocked.'); } }
  function money(n) { return formatMoney(n, state.settings.currency); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function propName(id) { var p = state.properties.find(function (x) { return x.id === id; }); return p ? p.name : ''; }
  function unitLabel(id) { var u = state.units.find(function (x) { return x.id === id; }); return u ? u.label : ''; }
  function occupiedUnitIds() { return new Set(state.tenants.filter(function (t) { return t.active !== false; }).map(function (t) { return t.unitId; })); }

  /* ----- rendering ----- */
  var viewMonth = { year: new Date().getFullYear(), month: new Date().getMonth() };
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  function render() {
    renderDashboard(); renderProperties(); renderTenants(); renderLedger(); renderSettings(); renderPaymentForm();
  }
  function renderDashboard() {
    var t = monthlyTotals(state.tenants, state.payments, state.settings, viewMonth.year, viewMonth.month, new Date());
    var occ = occupiedUnitIds();
    var vacant = state.units.filter(function (u) { return !occ.has(u.id); });
    var el = document.getElementById('dashboard');
    if (!el) return;
    var arrears = arrearsList(state.tenants, state.payments, state.settings, new Date());
    el.innerHTML =
      '<div class="month-nav"><button type="button" onclick="RT.prevMonth()">← Prev</button><h2>' + MONTHS[viewMonth.month] + ' ' + viewMonth.year + '</h2><button type="button" onclick="RT.nextMonth()">Next →</button></div>' +
      '<div class="cards">' +
      card('Expected this month', money(t.expected)) +
      card('Collected this month', money(t.collected)) +
      card('Still outstanding', money(t.outstanding), t.outstanding > 0 ? 'bad' : 'good') +
      card('Late fees charged', money(t.fees)) +
      card('Tenants paid', t.paidCount + ' of ' + t.tenantCount) +
      card('Occupancy', (state.units.length ? Math.round(occ.size / state.units.length * 100) : 0) + '% · ' + occ.size + '/' + state.units.length + ' units let') +
      '</div>' +
      '<h3>Arrears — who owes what</h3>' +
      (arrears.length ? '<table><tr><th>Tenant</th><th>Unit</th><th>Months owing</th><th>Balance due</th></tr>' +
        arrears.map(function (a) { return '<tr><td>' + esc(a.tenant.name) + '</td><td>' + esc(a.tenant.unitLabel || '') + '</td><td>' + esc(a.months.join(', ')) + '</td><td class="bad"><strong>' + money(a.balance) + '</strong></td></tr>'; }).join('') + '</table>'
        : '<p class="good">No arrears. Everybody is up to date.</p>') +
      (vacant.length ? '<h3>Vacant units</h3><p>' + vacant.map(function (u) { return esc(u.label) + ' (' + esc(propName(u.propertyId)) + ')'; }).join(' · ') + '</p>' : '');
    function card(label, value, cls) { return '<div class="card ' + (cls || '') + '"><div class="card-label">' + label + '</div><div class="card-value">' + value + '</div></div>'; }
  }
  function renderProperties() {
    var el = document.getElementById('properties-list'); if (!el) return;
    el.innerHTML = state.properties.length ? state.properties.map(function (p) {
      var units = state.units.filter(function (u) { return u.propertyId === p.id; });
      return '<div class="item"><strong>' + esc(p.name) + '</strong> — ' + esc(p.address || '') +
        '<br><span class="muted">' + units.map(function (u) { return esc(u.label) + (occupiedUnitIds().has(u.id) ? ' · let' : ' · vacant'); }).join(' | ') + '</span> ' +
        '<button type="button" class="link" onclick="RT.deleteProperty(\'' + p.id + '\')">Delete</button></div>';
    }).join('') : '<p class="muted">No properties yet. Add your first one below.</p>';
    var sel = document.getElementById('unit-property'); if (sel) sel.innerHTML = state.properties.map(function (p) { return '<option value="' + p.id + '">' + esc(p.name) + '</option>'; }).join('');
  }
  function renderTenants() {
    var el = document.getElementById('tenants-list'); if (!el) return;
    el.innerHTML = state.tenants.length ? '<table><tr><th>Tenant</th><th>Unit</th><th>Rent / month</th><th>Due day</th><th>Contact</th><th>Balance due</th><th></th></tr>' +
      state.tenants.map(function (t) {
        var b = tenantBalance(t, state.payments, state.settings, new Date());
        return '<tr><td><strong>' + esc(t.name) + '</strong>' + (t.active === false ? ' (left)' : '') + '</td><td>' + esc(t.unitLabel || '') + '</td><td>' + money(t.monthlyRent) + '</td><td>' + t.dueDay + '</td><td>' + esc(t.contact || '') + '</td><td class="' + (b.balance > 0 ? 'bad' : 'good') + '"><strong>' + money(b.balance) + '</strong></td><td><button type="button" class="link" onclick="RT.deleteTenant(\'' + t.id + '\')">Delete</button></td></tr>';
      }).join('') + '</table>' : '<p class="muted">No tenants yet.</p>';
    var sel = document.getElementById('tenant-unit'); if (sel) sel.innerHTML = state.units.map(function (u) { return '<option value="' + u.id + '">' + esc(u.label) + '</option>'; }).join('');
    var psel = document.getElementById('pay-tenant'); if (psel) psel.innerHTML = state.tenants.filter(function (t) { return t.active !== false; }).map(function (t) { return '<option value="' + t.id + '">' + esc(t.name) + ' — ' + money(t.monthlyRent) + '/month</option>'; }).join('');
  }
  function renderLedger() {
    var el = document.getElementById('ledger'); if (!el) return;
    var asOf = new Date();
    el.innerHTML = state.tenants.length ? state.tenants.map(function (t) {
      var b = tenantBalance(t, state.payments, state.settings, asOf);
      var rows = b.rows.slice(-6).reverse().map(function (r) {
        return '<tr><td>' + r.key + '</td><td>' + r.dueDate + '</td><td>' + money(r.rent) + '</td><td>' + money(r.fee) + '</td><td>' + money(r.paid) + '</td><td class="' + (r.balance > 0 ? 'bad' : 'good') + '">' + money(r.balance) + '</td><td>' + r.status + '</td><td><button type="button" class="link" onclick="RT.statement(\'' + t.id + '\')">Statement</button></td></tr>';
      }).join('');
      return '<h3>' + esc(t.name) + ' — ' + esc(t.unitLabel || '') + ' · Total paid: ' + money(b.totalPaid) + ' · Balance due: <span class="' + (b.balance > 0 ? 'bad' : 'good') + '">' + money(b.balance) + '</span></h3>' +
        '<table><tr><th>Month</th><th>Due</th><th>Rent</th><th>Late fee</th><th>Paid</th><th>Balance</th><th>Status</th><th></th></tr>' + rows + '</table>';
    }).join('') : '<p class="muted">Add a tenant to see their ledger.</p>';
  }
  function renderSettings() {
    var s = state.settings;
    var set = function (id, v) { var e = document.getElementById(id); if (e) e.value = v; };
    set('set-landlord', s.landlordName); set('set-currency', s.currency); set('set-grace', s.graceDays); set('set-feetype', s.feeType); set('set-feevalue', s.feeValue);
    var note = document.getElementById('limit-note');
    if (note) note.textContent = LIMIT ? 'Free sample: limited to ' + LIMIT.properties + ' property and ' + LIMIT.tenants + ' tenants. The full version has no limits.' : '';
  }
  function renderPaymentForm() {
    var d = document.getElementById('pay-date'); if (d && !d.value) d.value = todayIso();
  }

  /* ----- actions (exposed as window.RT) ----- */
  function checkLimit(kind) {
    if (!LIMIT) return true;
    if (kind === 'property' && state.properties.length >= LIMIT.properties) { alert('Free sample limit: 1 property. The full version has no limits.'); return false; }
    if (kind === 'tenant' && state.tenants.length >= LIMIT.tenants) { alert('Free sample limit: 2 tenants. The full version has no limits.'); return false; }
    return true;
  }
  window.RT = {
    prevMonth: function () { viewMonth.month--; if (viewMonth.month < 0) { viewMonth.month = 11; viewMonth.year--; } renderDashboard(); },
    nextMonth: function () { viewMonth.month++; if (viewMonth.month > 11) { viewMonth.month = 0; viewMonth.year++; } renderDashboard(); },
    addProperty: function () {
      if (!checkLimit('property')) return;
      var name = document.getElementById('prop-name').value.trim(), addr = document.getElementById('prop-address').value.trim();
      if (!name) { alert('Give the property a name.'); return; }
      state.properties.push({ id: uid(), name: name, address: addr }); save(); render();
      document.getElementById('prop-name').value = ''; document.getElementById('prop-address').value = '';
    },
    addUnit: function () {
      var pid = document.getElementById('unit-property').value, label = document.getElementById('unit-label').value.trim();
      if (!pid) { alert('Add a property first.'); return; }
      if (!label) { alert('Give the unit a label, e.g. Flat 1.'); return; }
      state.units.push({ id: uid(), propertyId: pid, label: label }); save(); render();
      document.getElementById('unit-label').value = '';
    },
    deleteProperty: function (id) {
      if (!confirm('Delete this property and its units? Tenants in those units keep their records but lose the unit link.')) return;
      state.properties = state.properties.filter(function (p) { return p.id !== id; });
      state.units = state.units.filter(function (u) { return u.propertyId !== id; });
      save(); render();
    },
    addTenant: function () {
      if (!checkLimit('tenant')) return;
      var name = document.getElementById('tenant-name').value.trim();
      var unitId = document.getElementById('tenant-unit').value;
      var rent = +document.getElementById('tenant-rent').value;
      var dueDay = +document.getElementById('tenant-dueday').value;
      if (!name || !unitId || !(rent > 0) || !(dueDay >= 1 && dueDay <= 31)) { alert('Fill in name, unit, a rent above 0 and a due day from 1 to 31.'); return; }
      state.tenants.push({ id: uid(), name: name, unitId: unitId, unitLabel: unitLabel(unitId), monthlyRent: rent, dueDay: dueDay, contact: document.getElementById('tenant-contact').value.trim(), moveIn: document.getElementById('tenant-movein').value || todayIso().slice(0, 7) + '-01', active: true });
      save(); render();
      document.getElementById('tenant-name').value = ''; document.getElementById('tenant-contact').value = '';
    },
    deleteTenant: function (id) {
      if (!confirm('Delete this tenant? Their payment records are deleted too.')) return;
      state.tenants = state.tenants.filter(function (t) { return t.id !== id; });
      state.payments = state.payments.filter(function (p) { return p.tenantId !== id; });
      save(); render();
    },
    addPayment: function () {
      var tid = document.getElementById('pay-tenant').value;
      var date = document.getElementById('pay-date').value, amount = +document.getElementById('pay-amount').value;
      var method = document.getElementById('pay-method').value, note = document.getElementById('pay-note').value.trim();
      if (!tid || !date || !(amount > 0)) { alert('Pick a tenant, a date and an amount above 0.'); return; }
      state.payments.push({ id: uid(), tenantId: tid, date: date, amount: amount, method: method, note: note });
      save(); render();
      document.getElementById('pay-amount').value = ''; document.getElementById('pay-note').value = '';
      var t = state.tenants.find(function (x) { return x.id === tid; });
      if (t) { var d = parseDate(date); var row = monthLedger(t, state.payments, d.getFullYear(), d.getMonth(), state.settings, new Date()); if (row.fee > 0) alert('Late fee of ' + money(row.fee) + ' applies to this month (' + row.daysLate + ' days late after the grace period).'); }
    },
    saveSettings: function () {
      state.settings.landlordName = document.getElementById('set-landlord').value.trim();
      state.settings.currency = document.getElementById('set-currency').value;
      state.settings.graceDays = Math.max(0, +document.getElementById('set-grace').value || 0);
      state.settings.feeType = document.getElementById('set-feetype').value;
      state.settings.feeValue = Math.max(0, +document.getElementById('set-feevalue').value || 0);
      save(); render(); alert('Settings saved.');
    },
    exportCSV: function () {
      var csv = ledgerCSV(state.tenants, state.payments, state.settings, new Date());
      download(new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'rent-ledger.csv');
    },
    receipt: function () {
      var tid = document.getElementById('pay-tenant').value;
      var t = state.tenants.find(function (x) { return x.id === tid; }); if (!t) { alert('Pick a tenant first.'); return; }
      var pays = state.payments.filter(function (p) { return p.tenantId === tid; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      var last = pays[pays.length - 1]; if (!last) { alert('No payments recorded for this tenant yet.'); return; }
      showPrint('<h1>Rent Receipt</h1><p><strong>' + esc(state.settings.landlordName || 'Landlord') + '</strong></p><p>Received from <strong>' + esc(t.name) + '</strong> (' + esc(t.unitLabel || '') + ') the sum of <strong>' + money(last.amount) + '</strong> on ' + esc(last.date) + ' by ' + esc(last.method) + '.</p><p>' + esc(last.note || '') + '</p><p>Thank you.</p><p class="muted">Rent Tracker for Small Landlords</p>');
    },
    statement: function (tid) {
      var t = state.tenants.find(function (x) { return x.id === tid; }); if (!t) return;
      var b = tenantBalance(t, state.payments, state.settings, new Date());
      var rows = b.rows.map(function (r) { return '<tr><td>' + r.key + '</td><td>' + money(r.rent) + '</td><td>' + money(r.fee) + '</td><td>' + money(r.paid) + '</td><td>' + money(r.balance) + '</td><td>' + r.status + '</td></tr>'; }).join('');
      showPrint('<h1>Monthly Statement — ' + esc(t.name) + '</h1><p>' + esc(t.unitLabel || '') + ' · Rent ' + money(t.monthlyRent) + '/month, due day ' + t.dueDay + '</p><table><tr><th>Month</th><th>Rent</th><th>Late fee</th><th>Paid</th><th>Balance</th><th>Status</th></tr>' + rows + '</table><p><strong>Total paid:</strong> ' + money(b.totalPaid) + ' &nbsp; <strong>Balance due:</strong> ' + money(b.balance) + '</p><p class="muted">' + esc(state.settings.landlordName || '') + '</p>');
    },
    resetDemo: function () { if (confirm('Reset all data back to the sample tenants?')) { localStorage.removeItem(STORE_KEY); state = DEMO ? demoState() : defaultState(); save(); render(); } },
    wipe: function () { if (confirm('Delete ALL data in this app? This cannot be undone.')) { state = defaultState(); save(); render(); } }
  };

  function download(blob, name) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function showPrint(html) {
    var area = document.getElementById('print-area'); if (!area) return;
    area.innerHTML = html; document.body.classList.add('printing'); window.print();
    setTimeout(function () { document.body.classList.remove('printing'); }, 500);
  }
  document.addEventListener('DOMContentLoaded', render);
  if (document.readyState !== 'loading') render();
})(typeof window !== 'undefined' ? window : globalThis);
