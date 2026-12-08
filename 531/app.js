/* 5/3/1 Strength Program Tracker — core logic
 *
 * Pure calculation functions live here with no DOM dependency, so they can
 * be tested with node (see test.js). The browser UI code is at the bottom
 * and only runs when `document` exists.
 *
 * The percentages and structure below are the standard, widely published
 * 5/3/1 layout (Jim Wendler's programme): training max = 90% of 1RM,
 * Week 1 5/5/5+ at 65/75/85%, Week 2 3/3/3+ at 70/80/90%,
 * Week 3 5/3/1+ at 75/85/95%, Week 4 deload 5/5/5 at 40/50/60%.
 * All wording in this file and the app is original.
 */

'use strict';

/* ------------------------------------------------------------------ */
/* Programme definition                                                */
/* ------------------------------------------------------------------ */

var WEEKS = [
  { week: 1, name: 'Week 1 — 5s', sets: [
    { reps: 5, pct: 65, amrap: false },
    { reps: 5, pct: 75, amrap: false },
    { reps: 5, pct: 85, amrap: true  }
  ]},
  { week: 2, name: 'Week 2 — 3s', sets: [
    { reps: 3, pct: 70, amrap: false },
    { reps: 3, pct: 80, amrap: false },
    { reps: 3, pct: 90, amrap: true  }
  ]},
  { week: 3, name: 'Week 3 — 5/3/1', sets: [
    { reps: 5, pct: 75, amrap: false },
    { reps: 3, pct: 85, amrap: false },
    { reps: 1, pct: 95, amrap: true  }
  ]},
  { week: 4, name: 'Week 4 — Deload', sets: [
    { reps: 5, pct: 40, amrap: false },
    { reps: 5, pct: 50, amrap: false },
    { reps: 5, pct: 60, amrap: false }
  ]}
];

var LIFTS = [
  { key: 'squat',    label: 'Squat',          upper: false },
  { key: 'bench',    label: 'Bench Press',    upper: true  },
  { key: 'deadlift', label: 'Deadlift',       upper: false },
  { key: 'ohp',      label: 'Overhead Press', upper: true  }
];

/* Standard plates, heaviest first. Two of each — plates come in pairs,
   and the calculator works out what goes on ONE side. */
var DEFAULT_PLATES = {
  kg: [25, 25, 20, 20, 15, 15, 10, 10, 5, 5, 2.5, 2.5, 1.25, 1.25],
  lb: [45, 45, 35, 35, 25, 25, 10, 10, 5, 5, 2.5, 2.5]
};

var DEFAULT_BAR = { kg: 20, lb: 45 };

/* Smallest plate increment used for rounding working weights. */
var ROUND_STEP = { kg: 2.5, lb: 5 };

/* Training-max bump applied when starting the next cycle. */
var CYCLE_BUMP = {
  kg: { upper: 2.5, lower: 5 },
  lb: { upper: 5,   lower: 10 }
};

/* ------------------------------------------------------------------ */
/* Pure functions                                                      */
/* ------------------------------------------------------------------ */

/** Round a weight to the nearest increment (2.5 kg or 5 lb). */
function roundWeight(weight, unit) {
  var step = ROUND_STEP[unit] || ROUND_STEP.kg;
  return Math.round(weight / step) * step;
}

/** Training max = 90% of the 1-rep max. */
function trainingMax(oneRepMax) {
  return oneRepMax * 0.9;
}

/**
 * One working set: reps, percentage of training max, AMRAP flag,
 * and the rounded weight to load.
 */
function computeSet(trainingMaxKg, setDef, unit) {
  var raw = trainingMaxKg * setDef.pct / 100;
  return {
    reps: setDef.reps,
    pct: setDef.pct,
    amrap: !!setDef.amrap,
    weight: roundWeight(raw, unit)
  };
}

/**
 * Full 4-week cycle for one lift.
 * Returns { lift, oneRepMax, trainingMax, unit, weeks: [...] }
 * where each week is { week, name, sets: [{reps, pct, amrap, weight}] }.
 */
function computeCycleForLift(oneRepMax, unit) {
  var tm = trainingMax(oneRepMax);
  return {
    oneRepMax: oneRepMax,
    /* Training max itself is NOT rounded to the plate step — only the
       working weights are. Rounded to 2 decimals for clean display. */
    trainingMax: Math.round(tm * 100) / 100,
    unit: unit,
    weeks: WEEKS.map(function (w) {
      return {
        week: w.week,
        name: w.name,
        sets: w.sets.map(function (s) { return computeSet(tm, s, unit); })
      };
    })
  };
}

/**
 * Full 4-week cycle for all four lifts.
 * oneRepMaxes: { squat, bench, deadlift, ohp } in the chosen unit.
 */
function computeCycle(oneRepMaxes, unit) {
  var out = { unit: unit, lifts: {} };
  LIFTS.forEach(function (lift) {
    var v = Number(oneRepMaxes[lift.key]);
    out.lifts[lift.key] = (isFinite(v) && v > 0)
      ? computeCycleForLift(v, unit)
      : null;
  });
  return out;
}

/**
 * Next-cycle training maxes: add the standard bump to each lift's
 * training max (upper-body lifts get the smaller bump).
 * Input/output: { squat, bench, deadlift, ohp } as training maxes.
 */
function nextCycleTrainingMaxes(trainingMaxes, unit) {
  var bump = CYCLE_BUMP[unit] || CYCLE_BUMP.kg;
  var out = {};
  LIFTS.forEach(function (lift) {
    var v = Number(trainingMaxes[lift.key]);
    if (isFinite(v) && v > 0) {
      /* Exact bump — the training max is NOT rounded to the plate step;
         only the working weights are. */
      out[lift.key] = Math.round((v + (lift.upper ? bump.upper : bump.lower)) * 100) / 100;
    }
  });
  return out;
}

/**
 * Plate calculator. Given a target bar weight, the bar weight and the
 * plates the lifter owns, work out what goes on EACH side.
 * Returns { perSide, plates: [w, w, ...] heaviest first, loaded,
 *           remainder, exact }.
 * `plates` should be sorted heaviest first; duplicates allowed.
 */
function plateCalculator(targetWeight, barWeight, plates, unit) {
  var perSide = (targetWeight - barWeight) / 2;
  var remaining = perSide;
  var loaded = [];
  var sorted = (plates || []).slice().sort(function (a, b) { return b - a; });
  sorted.forEach(function (p) {
    if (p <= remaining + 1e-9) {
      loaded.push(p);
      remaining -= p;
    }
  });
  /* Remainder kept raw (2dp) so a target that cannot be loaded exactly
     is never reported as exact. */
  var remainder = Math.round(remaining * 100) / 100;
  if (Math.abs(remainder) < 1e-9) remainder = 0;
  return {
    perSide: perSide,
    plates: loaded,
    loaded: loaded.reduce(function (a, b) { return a + b; }, 0),
    remainder: remainder,
    exact: remainder === 0
  };
}

/** Format a weight for display, trimming trailing zeros (e.g. 67.5). */
function formatWeight(weight, unit) {
  var n = Math.round(weight * 100) / 100;
  return String(n) + ' ' + unit;
}

/** Validate a 1RM entry: a finite number in a sane range. */
function validOneRepMax(value, unit) {
  var v = Number(value);
  if (!isFinite(v) || v <= 0) return false;
  var max = unit === 'lb' ? 1500 : 700;
  return v <= max;
}

/* ------------------------------------------------------------------ */
/* Browser-only: persistence + UI                                      */
/* ------------------------------------------------------------------ */

var STORE_KEY = '531-tracker-v1';

function defaultState() {
  return {
    unit: 'kg',
    cycle: 1,
    oneRepMaxes: { squat: '', bench: '', deadlift: '', ohp: '' },
    trainingMaxes: null, /* set once a cycle is generated */
    plates: DEFAULT_PLATES.kg.slice(),
    barWeight: DEFAULT_BAR.kg,
    prs: [],             /* { lift, weight, date } */
    weekView: 1,
    done: {}             /* "week-lift-setIndex" -> true */
  };
}

function loadState() {
  try {
    var raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return defaultState();
    var s = JSON.parse(raw);
    var d = defaultState();
    for (var k in d) { if (s[k] === undefined) s[k] = d[k]; }
    return s;
  } catch (e) {
    return defaultState();
  }
}

function saveState(state) {
  try { window.localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) {}
}

/* Expose the pure API for node tests. */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    WEEKS: WEEKS,
    LIFTS: LIFTS,
    DEFAULT_PLATES: DEFAULT_PLATES,
    DEFAULT_BAR: DEFAULT_BAR,
    ROUND_STEP: ROUND_STEP,
    roundWeight: roundWeight,
    trainingMax: trainingMax,
    computeSet: computeSet,
    computeCycleForLift: computeCycleForLift,
    computeCycle: computeCycle,
    nextCycleTrainingMaxes: nextCycleTrainingMaxes,
    plateCalculator: plateCalculator,
    formatWeight: formatWeight,
    validOneRepMax: validOneRepMax
  };
}

/* Browser UI — only runs in a page. */
if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  (function () {
    var state = loadState();
    var cycle = null;

    function $(id) { return document.getElementById(id); }

    function unitLabel() { return state.unit; }

    function platesForUnit() {
      return state.unit === 'lb' ? DEFAULT_PLATES.lb : DEFAULT_PLATES.kg;
    }

    function refreshCycle() {
      var tms = state.trainingMaxes;
      if (!tms) return;
      cycle = { unit: state.unit, lifts: {} };
      LIFTS.forEach(function (lift) {
        var tm = Number(tms[lift.key]);
        if (isFinite(tm) && tm > 0) {
          /* computeCycleForLift expects a 1RM; feed TM/0.9 so the
             internal 90% step reproduces the stored TM exactly. */
          cycle.lifts[lift.key] = computeCycleForLift(tm / 0.9, state.unit);
          cycle.lifts[lift.key].trainingMax = Math.round(tm * 100) / 100;
        } else {
          cycle.lifts[lift.key] = null;
        }
      });
    }

    function renderCycle() {
      refreshCycle();
      var wrap = $('cycle-output');
      if (!cycle) {
        wrap.innerHTML = '<p class="hint">Enter your four 1-rep maxes above and press ' +
          '<strong>Generate my cycle</strong>. Your training max is 90% of each 1RM, ' +
          'and every working weight is rounded to the nearest ' +
          (state.unit === 'kg' ? '2.5 kg' : '5 lb') + '.</p>';
        return;
      }
      var html = '';
      LIFTS.forEach(function (lift) {
        var c = cycle.lifts[lift.key];
        if (!c) return;
        html += '<section class="lift-block"><h3>' + lift.label +
          ' <span class="tm">Training max ' + formatWeight(c.trainingMax, state.unit) + '</span></h3>';
        html += '<table class="cycle-table"><thead><tr><th>Week</th><th>Set 1</th>' +
          '<th>Set 2</th><th>Set 3 (top set)</th></tr></thead><tbody>';
        c.weeks.forEach(function (w) {
          var cls = (w.week === state.weekView) ? ' class="current-week"' : '';
          html += '<tr' + cls + '><td>' + w.name + '</td>';
          w.sets.forEach(function (s, i) {
            var key = w.week + '-' + lift.key + '-' + i;
            var tick = state.done[key] ? ' ✓' : '';
            html += '<td><button class="set-btn" data-key="' + key + '">' +
              s.reps + (s.amrap ? '+' : '') + ' × ' + formatWeight(s.weight, state.unit) +
              tick + '</button></td>';
          });
          html += '</tr>';
        });
        html += '</tbody></table></section>';
      });
      wrap.innerHTML = html;
      Array.prototype.forEach.call(wrap.querySelectorAll('.set-btn'), function (btn) {
        btn.addEventListener('click', function () {
          var key = btn.getAttribute('data-key');
          state.done[key] = !state.done[key];
          saveState(state);
          renderCycle();
        });
      });
    }

    function renderWeekSheet() {
      var sheet = $('week-sheet');
      if (!cycle) {
        sheet.innerHTML = '<p class="hint">Your printable sheet appears here once a cycle is generated.</p>';
        return;
      }
      var w = state.weekView;
      var weekDef = WEEKS[w - 1];
      var html = '<h3>Week ' + w + ' — ' + weekDef.name.replace(/^Week \d+ — /, '') +
        ' <span class="tm">Cycle ' + state.cycle + '</span></h3>';
      html += '<p class="hint">Tick each set off as you finish it. The top set is AMRAP — ' +
        'as many good reps as you can.</p>';
      html += '<table class="cycle-table"><thead><tr><th>Lift</th><th>Set 1</th>' +
        '<th>Set 2</th><th>Top set</th></tr></thead><tbody>';
      LIFTS.forEach(function (lift) {
        var c = cycle.lifts[lift.key];
        if (!c) return;
        var sets = c.weeks[w - 1].sets;
        html += '<tr><td><strong>' + lift.label + '</strong><br><span class="tm">TM ' +
          formatWeight(c.trainingMax, state.unit) + '</span></td>';
        sets.forEach(function (s, i) {
          var key = w + '-' + lift.key + '-' + i;
          var tick = state.done[key] ? ' ✓' : '';
          html += '<td><button class="set-btn" data-key="' + key + '">' +
            s.reps + (s.amrap ? '+' : '') + ' × ' + formatWeight(s.weight, state.unit) +
            tick + '</button></td>';
        });
        html += '</tr>';
      });
      html += '</tbody></table>';
      sheet.innerHTML = html;
      Array.prototype.forEach.call(sheet.querySelectorAll('.set-btn'), function (btn) {
        btn.addEventListener('click', function () {
          var key = btn.getAttribute('data-key');
          state.done[key] = !state.done[key];
          saveState(state);
          renderCycle();
          renderWeekSheet();
        });
      });
    }

    function renderPlates() {
      var target = Number($('plate-target').value);
      var out = $('plate-result');
      if (!isFinite(target) || target <= 0) {
        out.innerHTML = '<p class="hint">Enter a target weight to see the plates.</p>';
        return;
      }
      var bar = state.barWeight;
      var r = plateCalculator(target, bar, platesForUnit(), state.unit);
      if (target <= bar) {
        out.innerHTML = '<p>That is the empty bar (' + formatWeight(bar, state.unit) + ') or less — no plates needed.</p>';
        return;
      }
      var list = r.plates.length
        ? r.plates.map(function (p) { return formatWeight(p, state.unit); }).join(' + ')
        : 'no plates';
      var html = '<p><strong>Per side:</strong> ' + list +
        ' <span class="tm">(' + formatWeight(r.loaded, state.unit) + ' per side)</span></p>';
      if (r.exact) {
        html += '<p class="ok">Exact — bar + plates = ' + formatWeight(target, state.unit) + '.</p>';
      } else {
        html += '<p class="warn">Closest load is ' +
          formatWeight(bar + r.loaded * 2, state.unit) + ' — ' +
          formatWeight(r.remainder * 2, state.unit) + ' short of target with these plates.</p>';
      }
      out.innerHTML = html;
    }

    function renderPRs() {
      var list = $('pr-list');
      if (!state.prs.length) {
        list.innerHTML = '<p class="hint">No personal records logged yet. Log your best lift ' +
          'after a top set and it stays saved on this device.</p>';
        return;
      }
      var byLift = {};
      state.prs.forEach(function (pr) {
        if (!byLift[pr.lift] || pr.weight > byLift[pr.lift].weight) byLift[pr.lift] = pr;
      });
      var html = '<table class="cycle-table"><thead><tr><th>Lift</th><th>Best</th><th>Date</th></tr></thead><tbody>';
      LIFTS.forEach(function (lift) {
        var pr = byLift[lift.key];
        if (!pr) return;
        html += '<tr><td>' + lift.label + '</td><td><strong>' +
          formatWeight(pr.weight, state.unit) + '</strong></td><td>' + pr.date + '</td></tr>';
      });
      html += '</tbody></table>';
      list.innerHTML = html;
    }

    function fillInputsFromState() {
      LIFTS.forEach(function (lift) {
        var el = $('orm-' + lift.key);
        if (el && state.oneRepMaxes[lift.key] !== undefined) el.value = state.oneRepMaxes[lift.key];
      });
      var unitSel = $('unit-select');
      if (unitSel) unitSel.value = state.unit;
      var barEl = $('bar-weight');
      if (barEl) barEl.value = state.barWeight;
      var weekSel = $('week-select');
      if (weekSel) weekSel.value = String(state.weekView);
      $('cycle-label').textContent = 'Cycle ' + state.cycle;
    }

    function bindEvents() {
      $('unit-select').addEventListener('change', function () {
        state.unit = this.value;
        state.barWeight = DEFAULT_BAR[state.unit];
        state.plates = platesForUnit().slice();
        state.trainingMaxes = null;
        cycle = null;
        saveState(state);
        fillInputsFromState();
        renderCycle();
        renderWeekSheet();
        renderPlates();
      });

      $('generate-btn').addEventListener('click', function () {
        var orms = {};
        var ok = true;
        LIFTS.forEach(function (lift) {
          var v = $('orm-' + lift.key).value;
          if (!validOneRepMax(v, state.unit)) { ok = false; return; }
          orms[lift.key] = Number(v);
        });
        var msg = $('orm-error');
        if (!ok) {
          msg.textContent = 'Enter a 1-rep max above 0 for all four lifts (max ' +
            (state.unit === 'kg' ? '700 kg' : '1,500 lb') + ').';
          return;
        }
        msg.textContent = '';
        state.oneRepMaxes = orms;
        state.trainingMaxes = {};
        LIFTS.forEach(function (lift) {
          /* Training max kept exact — only working weights round. */
          state.trainingMaxes[lift.key] = Math.round(trainingMax(orms[lift.key]) * 100) / 100;
        });
        saveState(state);
        renderCycle();
        renderWeekSheet();
      });

      $('next-cycle-btn').addEventListener('click', function () {
        if (!state.trainingMaxes) return;
        state.trainingMaxes = nextCycleTrainingMaxes(state.trainingMaxes, state.unit);
        state.cycle += 1;
        state.done = {};
        state.weekView = 1;
        saveState(state);
        fillInputsFromState();
        renderCycle();
        renderWeekSheet();
      });

      $('week-select').addEventListener('change', function () {
        state.weekView = Number(this.value);
        saveState(state);
        renderCycle();
        renderWeekSheet();
      });

      $('plate-target').addEventListener('input', renderPlates);
      $('bar-weight').addEventListener('input', function () {
        var v = Number(this.value);
        if (isFinite(v) && v > 0) { state.barWeight = v; saveState(state); }
        renderPlates();
      });
      $('plate-calc-btn').addEventListener('click', renderPlates);

      $('pr-add-btn').addEventListener('click', function () {
        var lift = $('pr-lift').value;
        var weight = Number($('pr-weight').value);
        var date = $('pr-date').value;
        var msg = $('pr-error');
        if (!isFinite(weight) || weight <= 0) { msg.textContent = 'Enter a weight above 0.'; return; }
        if (!date) { msg.textContent = 'Pick the date of the lift.'; return; }
        msg.textContent = '';
        state.prs.push({ lift: lift, weight: weight, date: date });
        saveState(state);
        renderPRs();
      });

      $('print-btn').addEventListener('click', function () { window.print(); });

      $('reset-btn').addEventListener('click', function () {
        if (!window.confirm('Clear all saved data (1RMs, cycle, PRs, ticks)?')) return;
        try { window.localStorage.removeItem(STORE_KEY); } catch (e) {}
        state = defaultState();
        cycle = null;
        saveState(state);
        fillInputsFromState();
        renderCycle();
        renderWeekSheet();
        renderPlates();
        renderPRs();
      });
    }

    /* Demo mode: ?demo=1 or <body data-demo="1"> preloads a sample
       lifter (demo.html uses this). */
    function applyDemo() {
      var viaQuery = window.location.search.indexOf('demo=1') !== -1;
      var viaAttr = document.body && document.body.getAttribute('data-demo') === '1';
      if (!viaQuery && !viaAttr) return;
      if (state.trainingMaxes) return; /* don't overwrite a real user */
      state.oneRepMaxes = { squat: 140, bench: 100, deadlift: 180, ohp: 60 };
      state.trainingMaxes = {};
      LIFTS.forEach(function (lift) {
        state.trainingMaxes[lift.key] =
          Math.round(trainingMax(state.oneRepMaxes[lift.key]) * 100) / 100;
      });
      state.prs = [
        { lift: 'squat', weight: 140, date: '2026-11-28' },
        { lift: 'bench', weight: 100, date: '2026-11-30' },
        { lift: 'deadlift', weight: 180, date: '2026-12-02' },
        { lift: 'ohp', weight: 60, date: '2026-12-01' }
      ];
      saveState(state);
    }

    function init() {
      var today = new Date();
      var iso = today.toISOString().slice(0, 10);
      var dateEl = $('pr-date');
      if (dateEl && !dateEl.value) dateEl.value = iso;
      applyDemo();
      fillInputsFromState();
      bindEvents();
      renderCycle();
      renderWeekSheet();
      renderPlates();
      renderPRs();
    }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  })();
}
