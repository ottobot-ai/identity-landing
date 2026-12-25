// Runs the definitions in machines.js with json-logic-js and draws them.
// This is a browser illustration, not the OttoChain engine: signature and hash checks are simulated.
(() => {
  const defs = window.OTTO_MACHINES;
  const logic = window.jsonLogic;
  const $ = (s, r = document) => r.querySelector(s);
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const words = s => s.toLowerCase().replace(/_/g, ' ');

  /* ---------- rules ---------- */

  // Operators OttoChain adds to JSON Logic.
  logic.add_operation('typeof', v => Number.isInteger(v) ? 'int' : typeof v);
  logic.add_operation('poseidon', v => 'hash:' + v);
  logic.add_operation('schnorr_verify', (key, msg, sig) => sig === 'signed:' + key + ':' + msg);

  const OPS = new Set(['var', 'and', 'or', 'in', 'map', '+', '-', '*', '===', '!==', '<', '>', '<=', '>=', '!!', 'typeof', 'poseidon', 'schnorr_verify']);

  function value(x, data) {
    if (Array.isArray(x)) return x.map(v => value(v, data));
    if (x === null || typeof x !== 'object') return x;
    const keys = Object.keys(x);
    if (keys.length === 1 && OPS.has(keys[0])) return logic.apply(x, data);
    return Object.fromEntries(keys.map(k => [k, value(x[k], data)]));
  }

  function changes(effect, data) {
    if (Array.isArray(effect)) return Object.fromEntries(effect.map(([k, v]) => [k, value(v, data)]));
    if (effect.merge) return Object.assign({}, ...effect.merge.map(p => value(p, data)));
    return value(effect, data);
  }

  const clausesOf = g => (g && g.and) || [g];

  function check(t, data) {
    const clauses = clausesOf(t.guard).map(rule => ({ rule, ok: logic.truthy(logic.apply(rule, data)), text: say(rule, data) }));
    return { clauses, ok: clauses.every(c => c.ok) };
  }

  function dataFor(world, id, msg) {
    return {
      state: world[id].data, event: msg.data || {}, machineId: id, $ordinal: msg.at || 42,
      proofs: (msg.by || ['sender']).map(address => ({ address })),
    };
  }

  // Sends one event. Returns every step taken and the resulting world; on failure the original world is returned.
  function send(world, id, msg) {
    const next = structuredClone(world);
    const steps = [];
    const visit = (target, m, depth) => {
      const machine = next[target];
      const def = defs[target];
      const data = dataFor(next, target, m);
      let last = null;
      for (const [index, t] of def.transitions.entries()) {
        if (t.from !== machine.state || t.eventName !== m.ev) continue;
        last = { id: target, index, t, ev: m.ev, from: machine.state, ...check(t, data) };
        if (last.ok) break;
      }
      if (!last) last = { id: target, index: -1, ev: m.ev, from: machine.state, clauses: [], ok: false };
      steps.push(last);
      if (!last.ok) return false;
      const { _triggers = [], _emit = [], ...set } = changes(last.t.effect, data);
      last.set = set;
      last.emit = _emit;
      last.outside = _triggers.filter(x => !next[x.targetMachineId]);
      machine.state = last.t.to;
      Object.assign(machine.data, set);
      return depth < 10 && _triggers.filter(x => next[x.targetMachineId])
        .every(x => visit(x.targetMachineId, { ev: x.eventName, data: x.payload, at: m.at }, depth + 1));
    };
    const ok = visit(id, msg, 0);
    return { ok, steps, world: ok ? next : world };
  }

  // Puts a guard into words, with the live values filled in.
  function say(e, d) {
    if (e === null || typeof e !== 'object') return String(e);
    const op = Object.keys(e)[0];
    const a = [].concat(e[op]);
    const s = i => say(a[i], d);
    const infix = { '>=': '≥', '<=': '≤', '>': '>', '<': '<', '===': '=', '!==': 'is not', '+': '+', '-': '−', '*': '×', in: 'is one of' };
    if (op === 'var') {
      const v = logic.apply(e, d);
      const name = a[0] === '$ordinal' ? 'ledger position' : words(a[0].split('.').pop().replace(/([A-Z])/g, '_$1'));
      return `${name} (${v == null || v === '' ? 'missing' : [].concat(v).join(', ')})`;
    }
    if (op === 'map') return `signers (${logic.apply(e, d).join(', ')})`;
    if (op === '!!') return `${s(0)} is given`;
    if (op === 'typeof') return `type of ${s(0)}`;
    if (op === 'poseidon') return 'hash of the secret';
    if (op === 'schnorr_verify') return 'the ruling carries the adjudicator’s signature';
    if (op === 'and' || op === 'or') return a.map(x => say(x, d)).join(op === 'or' ? ', or ' : ' and ');
    return `${s(0)} ${infix[op] || op} ${s(1)}`;
  }

  /* ---------- JSON view ---------- */

  function print(x, pad, marks, width) {
    const flat = JSON.stringify(x);
    let out;
    if (x === null || typeof x !== 'object' || flat.length + pad.length <= width) {
      out = esc(flat.replace(/":/g, '": ').replace(/,(?=["{[\d])/g, ', '));
    } else {
      const inner = pad + '  ';
      const arr = Array.isArray(x);
      const rows = arr ? x.map(v => inner + print(v, inner, marks, width))
        : Object.entries(x).map(([k, v]) => `${inner}<i>"${esc(k)}"</i>: ${print(v, inner, marks, width)}`);
      out = (arr ? '[' : '{') + '\n' + rows.join(',\n') + '\n' + pad + (arr ? ']' : '}');
    }
    const cls = marks.get(x);
    return cls ? out.replace(/^( *)(.+)$/gm, `$1<mark class="${cls}">$2</mark>`) : out;
  }

  /* ---------- drawing ---------- */

  const NS = 'http://www.w3.org/2000/svg';
  const W = 148, H = 42;

  class Graph {
    constructor(svg, id, layout) {
      this.svg = svg;
      const def = defs[id];
      const tip = `tip-${svg.id}`;
      svg.setAttribute('viewBox', `0 0 400 ${layout.h}`);
      svg.innerHTML = `<defs><marker id="${tip}" viewBox="0 0 8 8" refX="7" refY="4" markerUnits="userSpaceOnUse" markerWidth="12" markerHeight="12" orient="auto"><path d="M0 0L8 4L0 8z"/></marker></defs>` +
        def.transitions.map((t, i) => `<path class="edge" data-i="${i}" d="${layout.edges[i][0]}" marker-end="url(#${tip})"/>`).join('') +
        def.transitions.map((t, i) => {
          const [, x, y] = layout.edges[i];
          const parts = t.eventName.split('_');
          return `<text class="ev" data-i="${i}" x="${x}" y="${y - (parts.length - 1) * 6}">` +
            parts.map((p, j) => `<tspan x="${x}" dy="${j ? 12 : 0}">${p}</tspan>`).join('') + '</text>';
        }).join('') +
        Object.entries(layout.nodes).map(([s, [x, y]]) =>
          `<g class="node${def.states[s].isFinal ? ' final' : ''}" data-s="${s}"><rect x="${x - W / 2}" y="${y - H / 2}" width="${W}" height="${H}" rx="${H / 2}"/><text x="${x}" y="${y + 5}">${words(s)}</text></g>`).join('') +
        '<circle class="token" r="8"/>';
      this.token = $('.token', svg);
    }
    at(state) {
      this.svg.classList.remove('moving');
      this.svg.querySelectorAll('.node').forEach(n => n.classList.toggle('on', n.dataset.s === state));
      this.svg.querySelectorAll('.hot,.bad').forEach(n => n.classList.remove('hot', 'bad'));
      this.svg.setAttribute('aria-label', `State machine diagram. Current state: ${words(state)}.`);
    }
    mark(index, cls) {
      this.svg.querySelectorAll('.hot,.bad').forEach(n => n.classList.remove('hot', 'bad'));
      this.svg.querySelectorAll(`[data-i="${index}"]`).forEach(n => n.classList.add(cls));
    }
    // Moves the token along an edge; a refused event gets a third of the way and turns back.
    travel(step, alive) {
      if (step.index < 0) return pause(calm.matches ? 0 : 250);
      this.mark(step.index, step.ok ? 'hot' : 'bad');
      if (calm.matches) return Promise.resolve();
      const path = $(`path.edge[data-i="${step.index}"]`, this.svg);
      const len = path.getTotalLength();
      const ms = step.ok ? 750 : 650;
      this.svg.classList.add('moving');
      return new Promise(done => {
        const t0 = performance.now();
        const frame = now => {
          const p = Math.min(1, (now - t0) / ms);
          const k = step.ok ? (p < .5 ? 2 * p * p : 1 - 2 * (1 - p) ** 2) : Math.sin(p * Math.PI) * .34;
          const pt = path.getPointAtLength(len * k);
          this.token.setAttribute('cx', pt.x);
          this.token.setAttribute('cy', pt.y);
          if (p < 1 && alive()) requestAnimationFrame(frame);
          else { this.svg.classList.remove('moving'); done(); }
        };
        requestAnimationFrame(frame);
      });
    }
  }
  const pause = ms => new Promise(r => setTimeout(r, ms));

  /* ---------- machines on show ---------- */

  const FACTORY = {
    h: 440,
    nodes: { supply_shortage: [85, 40], idle: [85, 165], production_scheduled: [315, 165], producing: [315, 285], inventory_full: [315, 400], shipping: [85, 400] },
    edges: [
      ['M159 165H239', 199, 151], ['M330 186V262', 296, 228], ['M330 306V377', 296, 345], ['M241 400H161', 201, 386],
      ['M60 379V188', 100, 316], ['M118 379L282 188', 190, 302], ['M85 144V63', 128, 107],
    ],
  };
  const SHOP = {
    h: 440,
    nodes: { open: [200, 60], inventory_low: [200, 220], stocking: [200, 380] },
    edges: [['M200 81V197', 243, 142], ['M200 241V357', 243, 302], ['M126 380C30 380 30 60 124 60', 56, 224]],
  };
  const FACTORY_DATA = { rawMaterials: 1000, inventory: 420, maxInventory: 500, requiredMaterials: 50, batchSize: 0, totalProduced: 0, shipmentCount: 0 };

  const SHOWS = {
    factory: {
      about: 'A factory that can only make what it has materials for, and only ship what it has in stock.',
      layout: FACTORY, data: FACTORY_DATA, watch: ['rawMaterials', 'inventory', 'shipmentCount'],
      events: {
        idle: [['Schedule a batch of 100', { ev: 'schedule_production', data: { batchSize: 100 } }], ['Report a shortage', { ev: 'check_materials' }]],
        production_scheduled: [['Start production', { ev: 'start_production' }], ['Ship 100 units early', { ev: 'fulfill_order', data: { orderQuantity: 100 } }]],
        producing: [['Complete the batch', { ev: 'complete_batch' }]],
        inventory_full: [['Ship 9,000 units', { ev: 'fulfill_order', data: { orderQuantity: 9000, retailerId: 'the shop' } }], ['Ship 100 units', { ev: 'fulfill_order', data: { orderQuantity: 100, retailerId: 'the shop' } }]],
        shipping: [['Complete the shipment', { ev: 'complete_shipment' }], ['Schedule another batch', { ev: 'schedule_production', data: { batchSize: 100 } }]],
        supply_shortage: [],
      },
      tour: [0, 0, 0, 0, 1, 0],
    },
    title: {
      about: 'A property title that cannot change hands until the search is clear and the title is insured.',
      layout: {
        h: 400,
        nodes: { PENDING: [85, 50], searching: [315, 50], issues_found: [85, 200], clear: [315, 200], insured: [315, 350], transferred: [85, 350] },
        edges: [['M159 50H239', 199, 41], ['M330 71V177', 292, 132], ['M270 71L132 177', 180, 118], ['M159 200H239', 199, 186], ['M315 221V327', 292, 280], ['M241 350H161', 201, 341]],
      },
      data: {}, watch: ['issues', 'fromOwner', 'toOwner'],
      events: {
        PENDING: [['Start the title search', { ev: 'search' }], ['Transfer now', { ev: 'transfer', data: { fromOwner: 'Ana', toOwner: 'Ben' } }]],
        searching: [['Finish: 2 issues found', { ev: 'complete_search', data: { issuesFound: 2 } }], ['Finish: no issues', { ev: 'complete_search', data: { issuesFound: 0 } }]],
        issues_found: [['Transfer anyway', { ev: 'transfer', data: { fromOwner: 'Ana', toOwner: 'Ben' } }], ['Resolve the issues', { ev: 'resolve_issues' }]],
        clear: [['Insure the title', { ev: 'insure' }]],
        insured: [['Transfer from Ana to Ben', { ev: 'transfer', data: { fromOwner: 'Ana', toOwner: 'Ben' } }]],
        transferred: [],
      },
      tour: [0, 0, 0, 1, 0, 0],
    },
    payment: {
      about: 'A payment agreement with a secret, a deadline, and a named adjudicator if the two sides disagree.',
      layout: {
        h: 400,
        nodes: { LOCKED: [200, 45], DISPUTED: [200, 200], CLAIMED: [85, 355], REFUNDED: [315, 355] },
        edges: [['M126 50C40 70 30 200 62 332', 44, 190], ['M274 50C360 70 370 200 338 332', 356, 190], ['M200 66V177', 200, 126], ['M170 221L112 332', 128, 268], ['M230 221L288 332', 272, 268]],
      },
      data: { hashLock: 'hash:otter-47', timeoutOrdinal: 100, adjudicatorPubKey: 'adjudicator' }, watch: ['timeoutOrdinal', 'disputeReason', 'resolution'],
      events: {
        LOCKED: [['Claim with a wrong secret', { ev: 'claim', data: { secret: 'guess' } }], ['Claim with the secret', { ev: 'claim', data: { secret: 'otter-47' } }], ['Refund before the deadline', { ev: 'refund' }], ['Refund after the deadline', { ev: 'refund', at: 120 }], ['Raise a dispute', { ev: 'dispute', data: { reason: 'Goods damaged' } }]],
        DISPUTED: [['Forge a release ruling', { ev: 'adjudicate_release', data: { ruling: 'forged' } }],
          ['Adjudicator releases', { ev: 'adjudicate_release', data: { ruling: 'signed:adjudicator:0x72656c656173653a48544c432d41444a2d303031' } }],
          ['Adjudicator refunds', { ev: 'adjudicate_refund', data: { ruling: 'signed:adjudicator:0x726566756e643a48544c432d41444a2d303031' } }]],
        CLAIMED: [], REFUNDED: [],
      },
      tour: [0, 4, 0, 1],
    },
    agent: {
      about: 'A budget for a software agent. It can spend alone up to a limit, only with approved suppliers, until its owner says stop.',
      layout: {
        h: 360,
        nodes: { active: [200, 130], revoked: [200, 290] },
        edges: [['M160 109C120 20 280 20 242 107', 200, 34], ['M200 151V267', 236, 212], ['M126 296C50 330 50 250 124 284', 30, 293]],
      },
      data: { owner: 'owner', agent: 'agent', cosigner: 'co-signer', soloLimitCents: 2500, remainingCents: 10000, suppliers: ['supplier-a', 'supplier-b'], expiresAt: 100000, lastRequestNumber: 0 },
      watch: ['remainingCents', 'soloLimitCents', 'lastRequestNumber'],
      events: {
        active: [
          ['Agent spends $20', { ev: 'authorize', by: ['agent'], data: { amountCents: 2000, payee: 'supplier-a' } }],
          ['$20, unknown supplier', { ev: 'authorize', by: ['agent'], data: { amountCents: 2000, payee: 'other' } }],
          ['Agent spends $40 alone', { ev: 'authorize', by: ['agent'], data: { amountCents: 4000, payee: 'supplier-a' } }],
          ['$40 with a co-signer', { ev: 'authorize', by: ['agent', 'co-signer'], data: { amountCents: 4000, payee: 'supplier-a' } }],
          ['Owner revokes', { ev: 'revoke', by: ['owner'] }],
        ],
        revoked: [['Agent spends $10', { ev: 'authorize', by: ['agent'], data: { amountCents: 1000, payee: 'supplier-b' } }]],
      },
      tour: [0, 1, 2, 3, 4, 0],
    },
  };

  // Request numbers must count up by one, so they are filled in from the current state.
  const ready = (msg, m) => msg.ev === 'authorize' ? { ...msg, data: { ...msg.data, requestNumber: m.data.lastRequestNumber + 1 } } : msg;

  /* ---------- main demo ---------- */

  const ui = { tabs: $('#tabs'), about: $('#about'), graph: $('#graph'), facts: $('#facts'), events: $('#events'), verdict: $('#verdict'), checks: $('#checks'), code: $('#code'), play: $('#play'), reset: $('#reset') };
  let id, show, graph, world, run = 0, busy = false, playing = false, beat = 0, timer = 0, visible = true;

  const money = (k, v) => /Cents$/.test(k) ? '$' + v / 100 : v;
  const label = k => { const s = words(k.replace(/Cents$/, '').replace('timeoutOrdinal', 'deadline').replace(/([A-Z])/g, '_$1')); return s[0].toUpperCase() + s.slice(1); };

  function facts(changed = {}) {
    ui.facts.innerHTML = show.watch.map(k => {
      const v = world[id].data[k];
      return `<div class="${k in changed ? 'new' : ''}"><dt>${label(k)}</dt><dd>${v == null ? 'None yet' : esc(money(k, v))}</dd></div>`;
    }).join('');
  }

  function buttons() {
    const list = show.events[world[id].state];
    ui.events.innerHTML = list.map(([text], i) => `<button type="button" data-n="${i}">${esc(text)}</button>`).join('') ||
      '<p>No further events from this state. Start over to try another path.</p>';
  }

  function rule(step, verdict, tone) {
    ui.verdict.textContent = verdict;
    ui.verdict.dataset.tone = tone;
    if (!step.t) {
      ui.checks.innerHTML = '';
      ui.code.innerHTML = esc(`// No transition for "${step.ev}"\n// starts from "${step.from}".`);
      return;
    }
    ui.checks.innerHTML = step.t.guard === true ? '<li class="ok">This step has no extra condition</li>'
      : step.t.guard === false ? '<li class="no">This step is always refused</li>'
      : step.clauses.map(c => `<li class="${c.ok ? 'ok' : 'no'}"><span class="sr">${c.ok ? 'Passed: ' : 'Failed: '}</span>${esc(c.text)}</li>`).join('');
    const marks = new Map(step.clauses.filter(c => typeof c.rule === 'object').map(c => [c.rule, c.ok ? 'ok' : 'no']));
    ui.code.innerHTML = print(step.t, '', marks, Math.max(34, Math.min(58, Math.floor(ui.code.clientWidth / 7.9))));
    const bad = $('mark.no', ui.code);
    ui.code.parentElement.scrollTop = bad ? Math.max(0, bad.offsetTop - 60) : 0;
  }

  function preview() {
    const first = show.events[world[id].state][0];
    const { steps } = send(world, id, ready(first[1], world[id]));
    rule(steps[0], 'Pick an event. This is the first rule it would meet.', 'idle');
  }

  function start(next, keepPlaying) {
    run++; busy = false; beat = 0;
    id = next; show = SHOWS[id];
    world = { [id]: { state: defs[id].initialState, data: structuredClone(show.data) } };
    ui.tabs.querySelectorAll('button').forEach(b => {
      const on = b.dataset.id === id;
      b.setAttribute('aria-selected', on);
      b.tabIndex = on ? 0 : -1;
      if (on) $('#machine').setAttribute('aria-labelledby', b.id);
    });
    ui.about.textContent = show.about;
    graph = new Graph(ui.graph, id, show.layout);
    graph.at(world[id].state);
    facts(); buttons(); preview();
    if (!keepPlaying) play(false);
  }

  async function press(n) {
    const entry = show.events[world[id].state][n];
    if (!entry || busy) return;
    busy = true;
    const mine = run;
    const result = send(world, id, ready(entry[1], world[id]));
    const step = result.steps[0];
    ui.events.querySelectorAll('button').forEach((b, i) => b.classList.toggle('sent', i === n));
    if (step.ok) rule(step, `Accepted. ${words(step.from)} → ${words(step.t.to)}.` +
      (step.outside.length ? ` It also sends “${step.outside[0].eventName}” to ${step.outside[0].targetMachineId}.` : ''), 'ok');
    else rule(step, step.t ? 'Refused. A condition failed, so nothing changed.' : `Refused. There is no “${step.ev}” step from ${words(step.from)}.`, 'no');
    await graph.travel(step, () => mine === run);
    if (mine !== run) return;
    world = result.world;
    if (step.ok) { graph.at(world[id].state); facts(step.set); }
    const hadFocus = ui.events.contains(document.activeElement);
    if (step.ok) buttons();
    if (hadFocus && step.ok) ($('button', ui.events) || ui.reset).focus({ preventScroll: true });
    busy = false;
  }

  function play(on) {
    playing = on;
    clearTimeout(timer);
    ui.play.textContent = on ? 'Pause' : 'Play';
    ui.verdict.setAttribute('aria-live', on ? 'off' : 'polite');
    if (on) timer = setTimeout(tick, 1600);
  }

  async function tick() {
    if (!playing) return;
    if (visible && !document.hidden) {
      if (beat >= show.tour.length) start(id, true);
      else await press(show.tour[beat++]);
    }
    if (playing) { clearTimeout(timer); timer = setTimeout(tick, 2600); }
  }

  ui.tabs.addEventListener('click', e => { const b = e.target.closest('button'); if (b) start(b.dataset.id); });
  ui.tabs.addEventListener('keydown', e => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const all = [...ui.tabs.querySelectorAll('button')];
    const b = all[(all.findIndex(x => x.dataset.id === id) + step + all.length) % all.length];
    start(b.dataset.id); b.focus();
  });
  ui.events.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { play(false); press(+b.dataset.n); } });
  ui.reset.addEventListener('click', () => start(id));
  ui.play.addEventListener('click', () => { if (playing) play(false); else { start(id, true); play(true); } });
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(ui.graph);

  start('factory', true);
  play(!calm.matches);

  /* ---------- two machines, one event ---------- */

  const shopG = new Graph($('#shop-graph'), 'shop', SHOP);
  const factG = new Graph($('#factory-graph'), 'factory', FACTORY);
  const log = $('#log'), go = $('#restock'), box = $('#pair');
  let pairRun = 0;

  function pairWorld() {
    const units = +$('input[name=units]:checked').value;
    return {
      shop: { state: 'open', data: { stock: 15, reorderThreshold: 20, reorderQuantity: 100 } },
      factory: { state: 'inventory_full', data: { ...FACTORY_DATA, inventory: units } },
    };
  }
  function pairShow(w) {
    shopG.at(w.shop.state); factG.at(w.factory.state);
    $('#shop-stock').textContent = w.shop.data.stock;
    $('#factory-stock').textContent = w.factory.data.inventory;
  }
  function pairReset() { pairRun++; pairShow(pairWorld()); log.innerHTML = '<li>Waiting for the shop to check its shelves.</li>'; box.dataset.tone = ''; go.disabled = false; }

  go.addEventListener('click', async () => {
    pairReset();
    const mine = pairRun, before = pairWorld();
    const result = send(before, 'shop', { ev: 'check_inventory', data: { shipmentId: 'SHIP-001' } });
    go.disabled = true;
    log.innerHTML = '';
    const names = { shop: 'Shop', factory: 'Factory' };
    for (const s of result.steps) {
      const g = s.id === 'shop' ? shopG : factG;
      await g.travel(s, () => mine === pairRun);
      if (mine !== pairRun) return;
      if (s.ok) g.at(s.t.to);
      log.insertAdjacentHTML('beforeend', `<li class="${s.ok ? 'ok' : 'no'}"><b>${names[s.id]}</b> ${esc(words(s.ev))}: ${esc(s.clauses[0].text)}</li>`);
      if (!calm.matches) await pause(450);
      if (mine !== pairRun) return;
    }
    pairShow(result.world);
    box.dataset.tone = result.ok ? 'ok' : 'no';
    log.insertAdjacentHTML('beforeend', `<li class="end">${result.ok ? 'All three steps are recorded together.' : 'The factory can’t fill the order, so the shop’s step is undone too. Nothing changed.'}</li>`);
    go.disabled = false;
  });
  document.querySelectorAll('input[name=units]').forEach(r => r.addEventListener('change', pairReset));
  pairReset();
})();
