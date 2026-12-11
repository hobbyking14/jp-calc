/* =========================================================
   엔화 · 신면세 리펀드 계산기 — app.js
   - 2026-11-01 시행 일본 소비세 리펀드(출국 환급) 방식 기준
   - innerHTML 사용 금지: 모든 출력은 textContent / DOM API
   - 상태는 localStorage에 저장 (환율·금액·체크리스트)
   ========================================================= */
(function () {
  'use strict';

  /* ---------------- 기준값 ---------------- */
  var JP_MIN_PRE_TAX = 5000;   // 같은 매장·같은 날 세전 5,000엔 이상
  var KR_LIMIT_USD = 800;      // 한국 여행자 1인 기본면세범위
  var FX_DATE = '2026-12-11';  // 환율 조회일
  var STORE_KEY = 'jpcalc.v1';

  var state = {
    mode: 'incl',
    amount: 10000,
    rate: 10,
    fx: 825.6,
    card: 0,
    fee: 0,
    persons: 1,
    usd: 1334,
    splitPersons: 9,
    splitRows: [
      { id: 'stay', name: '숙소', cur: 'jpy', value: 203644 },
      { id: 'car', name: '렌터카', cur: 'jpy', value: 58000 },
      { id: 'food', name: '식비', cur: 'jpy', value: 146000 },
      { id: 'move', name: '교통', cur: 'jpy', value: 38000 },
      { id: 'shop', name: '쇼핑', cur: 'jpy', value: 92000 }
    ],
    checks: {}
  };

  var CHECKLIST = [
    {
      no: '01', title: '매장에서 (구매할 때)', sub: '여권 + 영수증',
      items: [
        '**여권 실물**을 계산대에 낸다 — 사진·사본으로는 구매 기록이 남지 않습니다.',
        '같은 매장·같은 날 **세전 합계 ¥5,000 이상**인지 확인 — 일반물품·소모품 구분이 없어져 함께 합산됩니다.',
        '**세금 포함 가격으로 결제** — 2026.11.1부터 매장 즉시 면세는 없고, 환급은 출국 후에 받습니다.',
        '**영수증·택·상자**를 버리지 않는다 — 영수증(거래) 단위로 확인하고, 한 품목만 없어도 그 거래 전체가 환급 불가입니다.',
        '**환급 수수료**가 붙는 매장인지 확인 — 0%인 곳도 많고 1.5~2.5%를 떼는 대행사도 있습니다.'
      ]
    },
    {
      no: '02', title: '출국 전날', sub: '90일 · 반출',
      items: [
        '식품·음료·화장품은 **일본에서 먹거나 쓰지 않는다** — 쓰면 그 거래 전체가 환급 대상에서 빠집니다.',
        '구매일로부터 **90일 이내** 출국인지 확인한다.',
        '환급 대상 물품은 **세관 확인 전 위탁 불가** — 공항에서 다시 꺼낼 수 있게 짐을 짭니다.',
        '하네다·나리타 등은 **Visit Japan Web** 온라인 세관 확인이 가능합니다(보안검색 전 전용 Wi-Fi 구역).'
      ]
    },
    {
      no: '03', title: '공항에서', sub: '단말기 → 검사',
      items: [
        '체크인·수하물 위탁 **전에** 면세 절차 단말기에 여권을 인식시킨다 — 초록 결과면 절차 완료.',
        '빨간 결과가 나오면 **지정 세관 검사장**에서 물품을 직접 보여줍니다.',
        '환급은 매장·환급대행사가 처리 — **현금 또는 카드 취소** 등 수단과 시점이 다릅니다.',
        '탑승 수속 전까지 끝내야 하니 **2시간 이상** 여유를 둡니다.'
      ]
    },
    {
      no: '04', title: '한국 입국', sub: '$800 · 별도 한도',
      items: [
        '1인 **$800** 초과가 예상되면 자진신고 — 자진신고하면 관세의 30%(20만원 한도)를 감면받습니다.',
        '술 2L·$400, 담배 200개비, 향수 100mL는 **$800과 별도** 한도입니다.',
        '환급받은 물품도 **국내 반입품** — 면세 한도 계산에 그대로 포함됩니다.'
      ]
    }
  ];

  /* ---------------- 유틸 ---------------- */
  function $(sel) { return document.querySelector(sel); }
  function $all(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }
  function num(v) {
    var n = parseFloat(String(v).replace(/[^\d.\-]/g, ''));
    return isFinite(n) ? n : 0;
  }
  function fmtInt(n) {
    if (!isFinite(n)) n = 0;
    return Math.round(n).toLocaleString('ko-KR');
  }
  function fmtKrw(n) { return fmtInt(n) + '원'; }
  function fmtJpy(n) { return '¥' + fmtInt(n); }
  function fmtWonText(n) { return fmtInt(n) + '원'; } // numbers only, unit separate

  function loadState() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      var saved = JSON.parse(raw);
      if (!saved || typeof saved !== 'object') return;
      ['mode', 'rate', 'fx', 'card', 'fee', 'persons', 'usd', 'splitPersons', 'amount'].forEach(function (k) {
        if (typeof saved[k] === typeof state[k] && saved[k] !== null) state[k] = saved[k];
      });
      if (Array.isArray(saved.splitRows) && saved.splitRows.length) {
        state.splitRows = saved.splitRows.filter(function (r) {
          return r && typeof r.name === 'string' && (r.cur === 'jpy' || r.cur === 'krw');
        }).map(function (r, i) {
          return { id: String(r.id || 'row' + i), name: r.name.slice(0, 12), cur: r.cur, value: Math.max(0, num(r.value)) };
        });
      }
      if (saved.checks && typeof saved.checks === 'object') state.checks = saved.checks;
    } catch (e) { /* 저장값이 깨졌으면 기본값으로 */ }
  }

  var saveTimer = null;
  function saveState() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* 저장 불가 환경 무시 */ }
    }, 180);
  }

  var toastTimer = null;
  function toast(msg) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    el.classList.add('is-on');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove('is-on');
      setTimeout(function () { el.hidden = true; }, 200);
    }, 2000);
  }

  function copyText(text, doneLabel, labelEl, btn) {
    function ok() {
      toast('복사했어요 — 붙여넣기 하세요');
      if (labelEl) labelEl.textContent = doneLabel || '복사됨';
      if (btn) {
        btn.classList.add('is-done');
        setTimeout(function () {
          btn.classList.remove('is-done');
          if (labelEl) labelEl.textContent = btn.getAttribute('data-label') || '결과 복사';
        }, 1800);
      }
    }
    function fail() { toast('복사가 막혔어요 — 길게 눌러 직접 복사해 주세요'); }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(ok, function () { legacyCopy(text) ? ok() : fail(); });
    } else {
      legacyCopy(text) ? ok() : fail();
    }
  }
  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      document.body.appendChild(ta);
      ta.select();
      var done = document.execCommand('copy');
      document.body.removeChild(ta);
      return done;
    } catch (e) { return false; }
  }

  /* ---------------- 계산 ---------------- */
  function calc() {
    var rate = state.rate / 100;
    var amount = Math.max(0, state.amount);
    var incl = state.mode === 'incl' ? amount : amount * (1 + rate);
    var excl = state.mode === 'incl' ? amount / (1 + rate) : amount;
    var eligible = excl >= JP_MIN_PRE_TAX - 0.5;
    var tax = eligible ? excl * rate : 0;
    var feeCut = tax * (state.fee / 100);
    var refund = Math.floor(tax - feeCut);
    var fx = state.fx / 100;

    var paidKrw = incl * fx * (1 + state.card / 100);
    var refundKrw = refund * fx;
    var netKrw = paidKrw - refundKrw;
    var goodsKrw = incl * fx; // 세관 신고용 = 물품 가격(카드 수수료 제외)
    var limitKrw = KR_LIMIT_USD * state.persons * state.usd;
    var excess = Math.max(0, goodsKrw - limitKrw);
    var pct = limitKrw > 0 ? (goodsKrw / limitKrw) * 100 : 0;

    return {
      rate: rate, amount: amount, incl: incl, excl: excl, eligible: eligible,
      tax: tax, feeCut: feeCut, refund: refund, fx: fx,
      paidKrw: paidKrw, refundKrw: refundKrw, netKrw: netKrw,
      goodsKrw: goodsKrw, limitKrw: limitKrw, excess: excess, pct: pct,
      vatEst: excess * 0.10,
      dutyEst: excess * 0.188
    };
  }

  /* ---------------- 탭 1 렌더 ---------------- */
  function renderCalc() {
    var c = calc();
    var included = Math.round(c.incl);

    $('#net-krw').textContent = fmtInt(c.netKrw);
    $('#paid-krw').textContent = fmtInt(c.paidKrw);
    $('#refund-jpy').textContent = fmtJpy(c.refund);
    $('#refund-krw').textContent = fmtInt(c.refundKrw);
    $('#ticket-sub').textContent = '¥' + fmtInt(included) + ' 세후 · 100엔 ' + state.fx + '원';

    /* 배지 */
    var badge = $('#state-badge');
    if (c.amount <= 0) {
      badge.textContent = 'WAIT · 금액 입력';
      badge.className = 'stamp-badge is-mute';
    } else if (!c.eligible) {
      badge.textContent = 'STOP · ¥5,000 미만';
      badge.className = 'stamp-badge is-warn';
    } else if (state.fee > 0) {
      badge.textContent = 'PASS · 환급 수수료 ' + state.fee + '%';
      badge.className = 'stamp-badge is-ok';
    } else {
      badge.textContent = 'PASS · 면세 적용';
      badge.className = 'stamp-badge is-ok';
    }

    var limitBadge = $('#limit-badge');
    if (c.excess > 0) {
      limitBadge.textContent = 'CHECK · 한도 초과 주의';
      limitBadge.className = 'stamp-badge is-warn';
    } else {
      limitBadge.textContent = 'OK · 한도 ' + Math.round(c.pct) + '%';
      limitBadge.className = 'stamp-badge is-mute';
    }

    /* 상세 한 줄 */
    var parts = [];
    parts.push('세전 ¥' + fmtInt(c.excl));
    if (state.fee > 0) {
      parts.push('환급 ¥' + fmtInt(c.tax) + ' − 수수료 ' + state.fee + '% = ¥' + fmtInt(c.refund));
    } else {
      parts.push('환급 ¥' + fmtInt(c.refund) + ' (수수료 없음)');
    }
    parts.push('100엔 ' + state.fx + '원');
    if (state.card > 0) parts.push('카드 수수료 ' + state.card + '%');
    $('#refund-detail').textContent = parts.join(' · ');

    /* 경고 */
    $('#alert-min').hidden = !(c.amount > 0 && !c.eligible);

    var limitAlert = $('#alert-limit');
    if (c.excess > 0) {
      limitAlert.hidden = false;
      $('#alert-limit-text').textContent =
        '초과분 약 ' + fmtKrw(c.excess) + ' — 초과분에 세금이 붙고, 자진신고하면 감면됩니다.';
    } else {
      limitAlert.hidden = true;
    }

    /* 한도 카드 */
    var fill = $('#limit-fill');
    fill.style.width = Math.min(100, Math.max(c.pct, c.amount > 0 ? 2 : 0)) + '%';
    fill.classList.toggle('is-over', c.excess > 0);
    $('#limit-text').textContent =
      '한도 $800 × ' + state.persons + '명 = ' + fmtKrw(c.limitKrw) +
      ' · 사용 ' + Math.round(c.pct) + '%';
    $('#limit-total').textContent = fmtKrw(c.limitKrw);
    $('#limit-excess').textContent = fmtKrw(c.excess);
    $('#limit-excess').classList.toggle('is-over', c.excess > 0);
    $('#est-vat').textContent = fmtKrw(c.vatEst);
    $('#est-duty').textContent = fmtKrw(c.dutyEst);
    $('#pers-value').textContent = state.persons;

    /* 미니 바 */
    $('#mini-net').textContent = fmtKrw(c.netKrw);
    $('#mini-refund').textContent = fmtJpy(c.refund);
    $('#mini-fx').textContent = state.fx + '원';

    syncCalcControls();
  }

  function syncCalcControls() {
    $all('[data-mode]').forEach(function (b) {
      var on = b.getAttribute('data-mode') === state.mode;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $all('[data-rate-on]').forEach(function (b) {
      var on = Number(b.getAttribute('data-rate-on')) === state.rate;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $all('[data-card]').forEach(function (b) {
      var on = Number(b.getAttribute('data-card')) === state.card;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $all('[data-fee]').forEach(function (b) {
      var on = Number(b.getAttribute('data-fee')) === state.fee;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $all('[data-set]').forEach(function (b) {
      if (!b.classList.contains('preset-chip')) return;
      var on = Number(b.getAttribute('data-set')) === state.amount;
      b.classList.toggle('is-active', on);
    });
    $('#rate-hint').textContent = '소비세 ' + state.rate + '%';
    $('#fee-note').textContent = state.fee + '%';
    $('#card-note').textContent =
      state.card === 0 ? '트래블카드 0%' : (state.card === 1.5 ? '일반카드 1.5%' : (state.card === 1.75 ? '현찰 1.75%' : '직접 ' + state.card + '%'));
    $('#amount-hint').textContent = state.mode === 'incl' ? '세금 포함 가격' : '세전(면세가)';
  }

  /* ---------------- 탭 2 : 1/N ---------------- */
  function renderSplit() {
    var list = $('#split-rows');
    list.textContent = '';
    state.splitRows.forEach(function (row, idx) {
      var li = document.createElement('li');
      li.className = 'split-row';
      li.setAttribute('data-id', row.id);
      if (idx < 5) li.classList.add('no-del');

      var name = document.createElement('span');
      name.className = 'srow-name';
      name.textContent = row.name;
      name.title = row.name;

      var field = document.createElement('label');
      field.className = 'srow-input';
      var sym = document.createElement('span');
      sym.className = 'sym';
      sym.textContent = row.cur === 'jpy' ? '¥' : '원';
      var input = document.createElement('input');
      input.type = 'text';
      input.inputMode = 'numeric';
      input.autocomplete = 'off';
      input.value = row.value ? fmtInt(row.value) : '';
      input.placeholder = '0';
      input.setAttribute('aria-label', row.name + ' 금액');
      input.addEventListener('input', function () {
        var digits = input.value.replace(/[^\d]/g, '').slice(0, 8);
        var v = digits ? parseInt(digits, 10) : 0;
        row.value = v;
        input.value = v ? fmtInt(v) : '';
        saveState();
        renderSplitTotals();
      });
      field.appendChild(sym);
      field.appendChild(input);

      var cur = document.createElement('div');
      cur.className = 'cur-toggle';
      [['jpy', '¥'], ['krw', '원']].forEach(function (pair) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = pair[1];
        b.setAttribute('aria-label', row.name + ' 금액을 ' + (pair[0] === 'jpy' ? '엔화' : '원화') + '로 입력');
        b.setAttribute('aria-pressed', row.cur === pair[0] ? 'true' : 'false');
        if (row.cur === pair[0]) b.classList.add('is-on');
        b.addEventListener('click', function () {
          if (row.cur === pair[0]) return;
          row.cur = pair[0];
          saveState();
          renderSplit();
        });
        cur.appendChild(b);
      });

      li.appendChild(name);
      li.appendChild(field);
      li.appendChild(cur);

      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'srow-del';
      del.textContent = '✕';
      del.setAttribute('aria-label', row.name + ' 항목 삭제');
      if (idx >= 5) {
        del.addEventListener('click', function () {
          state.splitRows = state.splitRows.filter(function (r) { return r.id !== row.id; });
          saveState();
          renderSplit();
        });
        li.appendChild(del);
      }

      list.appendChild(li);
    });
    renderSplitTotals();
  }

  function splitTotals() {
    var fx = state.fx / 100;
    var totalJpy = 0;
    state.splitRows.forEach(function (r) {
      totalJpy += r.cur === 'jpy' ? r.value : (fx > 0 ? r.value / fx : 0);
    });
    var totalKrw = totalJpy * fx;
    var persons = Math.max(1, state.splitPersons);
    return {
      totalJpy: totalJpy, totalKrw: totalKrw, persons: persons,
      perKrw: totalKrw / persons, perJpy: totalJpy / persons, fx: fx
    };
  }

  function renderSplitTotals() {
    var t = splitTotals();
    $('#split-per-krw').textContent = fmtInt(t.perKrw);
    $('#split-per-jpy').textContent = fmtJpy(t.perJpy);
    $('#split-total-krw').textContent = fmtKrw(t.totalKrw);
    $('#split-total-jpy').textContent = fmtJpy(t.totalJpy);
    $('#sr-pers').textContent = t.persons + '명';
    $('#split-pers-value').textContent = t.persons;
    $('#split-note').textContent =
      '환율 100엔 = ' + state.fx + '원 기준 · 항목별 통화를 바꿔 넣을 수 있어요.';
    $all('[data-pers]').forEach(function (b) {
      var on = Number(b.getAttribute('data-pers')) === t.persons;
      b.classList.toggle('is-active', on);
    });
  }

  function splitCopyText() {
    var t = splitTotals();
    var lines = ['도쿄 경비 정산 (100엔 ' + state.fx + '원)'];
    state.splitRows.forEach(function (r) {
      if (!r.value) return;
      lines.push('- ' + r.name + ' ' + (r.cur === 'jpy' ? fmtJpy(r.value) : fmtKrw(r.value)));
    });
    lines.push('총 ' + fmtJpy(t.totalJpy) + ' (' + fmtKrw(t.totalKrw) + ') ÷ ' + t.persons + '명');
    lines.push('→ 1인당 ' + fmtKrw(t.perKrw) + ' (약 ' + fmtJpy(t.perJpy) + ')');
    return lines.join('\n');
  }

  /* ---------------- 탭 3 : 체크리스트 ---------------- */
  function renderChecklist() {
    var list = $('#check-list');
    list.textContent = '';
    var total = 0;
    var done = 0;

    CHECKLIST.forEach(function (group) {
      var sec = document.createElement('section');
      sec.className = 'check-group';

      var head = document.createElement('div');
      head.className = 'cg-head';
      var no = document.createElement('span');
      no.className = 'cg-no';
      no.textContent = group.no;
      var title = document.createElement('h3');
      title.className = 'cg-title';
      title.textContent = group.title;
      var sub = document.createElement('span');
      sub.className = 'cg-sub';
      sub.textContent = group.sub;
      head.appendChild(no);
      head.appendChild(title);
      head.appendChild(sub);
      sec.appendChild(head);

      group.items.forEach(function (text, i) {
        var key = group.no + '-' + i;
        total += 1;
        var label = document.createElement('label');
        label.className = 'check-item';

        var input = document.createElement('input');
        input.type = 'checkbox';
        input.checked = !!state.checks[key];
        if (input.checked) done += 1;
        input.addEventListener('change', function () {
          state.checks[key] = input.checked;
          saveState();
          updateCheckProgress();
        });

        var box = document.createElement('span');
        box.className = 'ci-box';
        box.setAttribute('aria-hidden', 'true');

        var span = document.createElement('span');
        span.className = 'ci-text';
        appendRichText(span, text);

        label.appendChild(input);
        label.appendChild(box);
        label.appendChild(span);
        sec.appendChild(label);
      });

      list.appendChild(sec);
    });

    updateCheckProgress(total, done);
  }

  /* **강조** 를 <b>로 바꾸되 innerHTML은 쓰지 않는다 */
  function appendRichText(parent, text) {
    var parts = String(text).split('**');
    parts.forEach(function (part, i) {
      if (!part) return;
      if (i % 2 === 1) {
        var b = document.createElement('b');
        b.textContent = part;
        parent.appendChild(b);
      } else {
        parent.appendChild(document.createTextNode(part));
      }
    });
  }

  function updateCheckProgress(total, done) {
    var t = total;
    var d = done;
    if (typeof t !== 'number') {
      t = 0;
      d = 0;
      CHECKLIST.forEach(function (g) {
        g.items.forEach(function (_, i) {
          t += 1;
          if (state.checks[g.no + '-' + i]) d += 1;
        });
      });
    }
    $('#check-progress').textContent = d + ' / ' + t;
    $('#check-fill').style.width = (t ? (d / t) * 100 : 0) + '%';
    $('#check-note').textContent = d === t && t > 0
      ? '모두 확인했어요. 좋은 여행 되세요 ✈️'
      : '체크 상태는 이 기기에 저장됩니다.';
  }

  /* ---------------- 탭 전환 ---------------- */
  function activateTab(name) {
    $all('.tab').forEach(function (b) {
      var on = b.id === 'tab-' + name;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
      var panel = document.getElementById('panel-' + name);
      if (on && panel) panel.removeAttribute('hidden');
    });
    ['calc', 'split', 'check'].forEach(function (n) {
      var p = document.getElementById('panel-' + n);
      if (!p) return;
      if (n === name) p.removeAttribute('hidden');
      else p.setAttribute('hidden', '');
      p.classList.toggle('is-active', n === name);
    });
    document.body.setAttribute('data-tab', name);
    updateMini();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  /* ---------------- 미니 요약 바 ---------------- */
  var miniOn = false;
  function updateMini() {
    var bar = $('#mini-summary');
    var ticket = $('#ticket');
    if (!bar || !ticket) return;
    var isCalc = document.body.getAttribute('data-tab') === 'calc';
    var rect = ticket.getBoundingClientRect();
    var on = isCalc && rect.bottom < 70;
    if (on !== miniOn) {
      miniOn = on;
      bar.classList.toggle('is-on', on);
      bar.setAttribute('aria-hidden', on ? 'false' : 'true');
    }
  }

  /* ---------------- 이벤트 연결 ---------------- */
  function bindCalc() {
    var amountInput = $('#in-amount');
    amountInput.addEventListener('input', function () {
      var digits = amountInput.value.replace(/[^\d]/g, '').slice(0, 7);
      var v = digits ? parseInt(digits, 10) : 0;
      state.amount = v;
      amountInput.value = v ? fmtInt(v) : '';
      $all('.rchip').forEach(function (c) { c.classList.remove('is-active'); });
      saveState();
      renderCalc();
    });
    amountInput.addEventListener('focus', function () { amountInput.select(); });

    $all('[data-mode]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.mode = b.getAttribute('data-mode');
        saveState();
        renderCalc();
      });
    });

    $all('[data-set]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.mode = 'incl';
        state.amount = Number(b.getAttribute('data-set'));
        var r = b.getAttribute('data-rate');
        if (r) state.rate = Number(r);
        amountInput.value = fmtInt(state.amount);
        $all('.rchip').forEach(function (c) { c.classList.toggle('is-active', c === b); });
        saveState();
        renderCalc();
      });
    });
    $all('.preset-row button[data-set]').forEach(function (b) { b.classList.add('preset-chip'); });

    $all('[data-rate-on]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.rate = Number(b.getAttribute('data-rate-on'));
        saveState();
        renderCalc();
      });
    });

    var fxInput = $('#in-fx');
    fxInput.addEventListener('input', function () {
      state.fx = clamp(num(fxInput.value), 1, 3000);
      $all('[data-fx]').forEach(function (x) {
        x.classList.toggle('is-active', Number(x.getAttribute('data-fx')) === state.fx);
      });
      saveState();
      renderCalc();
      renderSplitTotals();
    });
    $all('[data-fx]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.fx = Number(b.getAttribute('data-fx'));
        fxInput.value = state.fx;
        $all('[data-fx]').forEach(function (x) { x.classList.toggle('is-active', x === b); });
        saveState();
        renderCalc();
        renderSplitTotals();
      });
    });

    $all('[data-card]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.card = Number(b.getAttribute('data-card'));
        saveState();
        renderCalc();
      });
    });

    var feeInput = $('#in-fee');
    feeInput.addEventListener('input', function () {
      state.fee = clamp(num(feeInput.value), 0, 20);
      saveState();
      renderCalc();
    });
    $all('[data-fee]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.fee = Number(b.getAttribute('data-fee'));
        feeInput.value = state.fee;
        saveState();
        renderCalc();
      });
    });

    $('#pers-minus').addEventListener('click', function () {
      state.persons = clamp(state.persons - 1, 1, 20);
      saveState();
      renderCalc();
    });
    $('#pers-plus').addEventListener('click', function () {
      state.persons = clamp(state.persons + 1, 1, 20);
      saveState();
      renderCalc();
    });

    var usdInput = $('#in-usd');
    usdInput.addEventListener('input', function () {
      state.usd = clamp(num(usdInput.value), 500, 3000);
      saveState();
      renderCalc();
    });

    var copyBtn = $('#copy-main');
    copyBtn.setAttribute('data-label', '결과 복사');
    copyBtn.addEventListener('click', function () {
      var c = calc();
      var text = '엔화·신면세 계산 — ¥' + fmtInt(c.incl) + ' 결제(100엔 ' + state.fx + '원)' +
        ' → 환급 ¥' + fmtInt(c.refund) + '(' + fmtKrw(c.refundKrw) + ')' +
        ' → 실질 ' + fmtKrw(c.netKrw) +
        (c.eligible ? '' : ' [¥5,000 미만, 환급 대상 아님]') +
        (c.excess > 0 ? ' · 한국 입국 $800 한도 초과 예상' : '');
      copyText(text, '복사됨', $('#copy-main-label'), copyBtn);
    });
  }

  function bindSplit() {
    $('#split-minus').addEventListener('click', function () {
      state.splitPersons = clamp(state.splitPersons - 1, 1, 20);
      saveState();
      renderSplitTotals();
    });
    $('#split-plus').addEventListener('click', function () {
      state.splitPersons = clamp(state.splitPersons + 1, 1, 20);
      saveState();
      renderSplitTotals();
    });
    $all('[data-pers]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.splitPersons = Number(b.getAttribute('data-pers'));
        saveState();
        renderSplitTotals();
      });
    });

    $('#split-add').addEventListener('click', function () {
      var n = state.splitRows.length - 4;
      var row = { id: 'x' + Date.now(), name: '기타 ' + Math.max(1, n), cur: 'jpy', value: 0 };
      state.splitRows.push(row);
      saveState();
      renderSplit();
      var inputs = $all('#split-rows .split-row');
      var last = inputs[inputs.length - 1];
      if (last) {
        var inp = last.querySelector('input');
        if (inp) inp.focus();
        last.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    });

    $('#split-reset').addEventListener('click', function () {
      state.splitRows.forEach(function (r) { r.value = 0; });
      saveState();
      renderSplit();
      toast('금액을 모두 지웠어요');
    });

    var btn = $('#split-copy');
    btn.setAttribute('data-label', '한 줄로 복사 (단톡방 공유)');
    btn.addEventListener('click', function () {
      copyText(splitCopyText(), '복사됨', $('#split-copy-label'), btn);
    });
  }

  function bindCheck() {
    $('#check-reset').addEventListener('click', function () {
      state.checks = {};
      saveState();
      renderChecklist();
      toast('체크를 모두 지웠어요');
    });
  }

  function bindTabs() {
    $all('.tab').forEach(function (tab) {
      tab.addEventListener('click', function () {
        activateTab(tab.id.replace('tab-', ''));
      });
      tab.addEventListener('keydown', function (e) {
        var keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
        if (keys.indexOf(e.key) === -1) return;
        e.preventDefault();
        var tabs = $all('.tab');
        var idx = tabs.indexOf(tab);
        if (e.key === 'ArrowRight') idx = (idx + 1) % tabs.length;
        if (e.key === 'ArrowLeft') idx = (idx - 1 + tabs.length) % tabs.length;
        if (e.key === 'Home') idx = 0;
        if (e.key === 'End') idx = tabs.length - 1;
        var next = tabs[idx];
        activateTab(next.id.replace('tab-', ''));
        next.focus();
      });
    });
  }

  /* ---------------- PWA ---------------- */
  function bindInstall() {
    var box = $('#install-box');
    var btn = $('#install-btn');
    var tip = $('#install-tip');
    var tipText = $('#install-tip-text');
    var deferred = null;
    var standalone = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;

    if (standalone) {
      box.setAttribute('hidden', '');
      return;
    }

    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferred = e;
    });

    btn.addEventListener('click', function () {
      if (deferred) {
        deferred.prompt();
        deferred.userChoice.then(function () { deferred = null; });
        return;
      }
      var ua = navigator.userAgent || '';
      var isIOS = /iPhone|iPad|iPod/i.test(ua);
      tipText.textContent = isIOS
        ? 'Safari 하단의 공유 버튼을 누르고 「홈 화면에 추가」를 선택하세요. 한 번 추가하면 비행기 모드에서도 열립니다.'
        : '브라우저 메뉴(⋮)에서 「앱 설치」 또는 「홈 화면에 추가」를 선택하세요.';
      tip.hidden = false;
    });
    $('#install-tip-close').addEventListener('click', function () { tip.hidden = true; });

    if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () { /* 등록 실패는 조용히 무시 */ });
      });
    }
  }

  /* ---------------- 시작 ---------------- */
  function init() {
    loadState();

    /* 입력 초기값 */
    $('#in-amount').value = state.amount ? fmtInt(state.amount) : '';
    $('#in-fx').value = state.fx;
    $('#in-fee').value = state.fee;
    $('#in-usd').value = state.usd;
    $('#split-pers-value').textContent = state.splitPersons;
    $all('[data-fx]').forEach(function (b) {
      b.classList.toggle('is-active', Number(b.getAttribute('data-fx')) === state.fx);
    });

    bindCalc();
    bindSplit();
    bindCheck();
    bindTabs();
    bindInstall();

    renderCalc();
    renderSplit();
    renderChecklist();

    document.body.setAttribute('data-tab', 'calc');
    window.addEventListener('scroll', updateMini, { passive: true });
    window.addEventListener('resize', updateMini);
    updateMini();

    /* 전용 단축: 숫자 입력 중 휠 스크롤로 값이 바뀌지 않게 */
    $all('input[type=number]').forEach(function (inp) {
      inp.addEventListener('wheel', function (e) { inp.blur(); }, { passive: true });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
