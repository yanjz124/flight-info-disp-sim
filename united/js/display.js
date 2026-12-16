(function (F) {
  const $ = (id) => document.getElementById(id);
  const stage = $('stage');
  const I = F.icon;
  const TABS = ['flight', 'upgrades', 'standbys'];
  let state = F.load();
  let qr = { url: null, ok: false };

  function fit() {
    const s = Math.min(innerWidth / 1920, innerHeight / 1080);
    stage.style.transform = 'translate(-50%, -50%) scale(' + s + ')';
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }
  // Escape, then lift ® and ℠ into superscripts like the real screens.
  function mark(s) { return esc(s).replace(/([®℠])/g, '<sup>$1</sup>'); }

  function set(id, html) { const el = $(id); if (el.innerHTML !== html) el.innerHTML = html; }

  // Check once per URL whether the QR image exists, so a missing file falls back cleanly.
  function checkQr(url) {
    if (qr.url === url) return;
    qr = { url, ok: false };
    if (!url) return;
    const img = new Image();
    img.onload = () => { if (qr.url === url) { qr.ok = true; render(); } };
    img.src = url;
  }

  // Slot index that changes every `sec` seconds; time-based so every screen rotates in step.
  function slot(sec, n) { return Math.floor(Date.now() / (Math.max(2, +sec || 8) * 1000)) % n; }

  // ---------- header + band ----------

  function renderTop(s, d, c24) {
    const f = s.flight;
    set('dest', esc(f.destLabel || F.airportLabel(f.destCode)));
    set('brand', s.display.logoUrl
      ? '<img src="' + esc(s.display.logoUrl) + '" alt="">'
      : '<img class="ua" src="assets/united-lockup.png" alt="United">' +
        '<span class="sep"></span><img class="sa" src="assets/star-alliance.png" alt="Star Alliance">');
    set('gate', esc(f.gate || '--'));
    set('fno', I('planeRight') + esc((f.airline || '') + (f.number || '')));

    const cell = (icon, lbl, val, cls) => val
      ? '<div class="cell"><span class="lbl">' + I(icon) + lbl + '</span><span class="val ' + (cls || '') + '">' + val + '</span></div>' : '';
    const arr = F.fmtTime(f.arr, c24);
    let cells;
    if (d.pill === 'delayed' && f.est) {
      // Delayed: Orig. departure takes Boarding time's slot.
      cells = cell('clock', 'Orig. departure', F.fmtTime(f.sched, c24), 'struck') +
              cell('takeoff', 'Est. departure', F.fmtTime(f.est, c24)) +
              cell('land', 'Est. arrival', arr);
    } else {
      cells = cell('clock', 'Boarding time', F.fmtTime(d.boardLocal, c24)) +
              cell('takeoff', 'Est. departure', F.fmtTime(d.depLocal, c24)) +
              cell('land', 'Est. arrival', arr);
    }
    set('cells', cells);

    const pill = $('pill');
    const txt = F.PILLS[d.pill];
    if (pill.textContent !== txt) pill.textContent = txt;
    pill.className = 'pill ' + d.pill;
  }

  // ---------- left panel ----------

  function amenity(icon, label, sub, html) {
    return '<div class="am">' + I(icon) + '<div>' + esc(label) +
      (sub ? '<small>(' + esc(sub) + ')</small>' : '') + (html || '') + '</div></div>';
  }

  // Only a price gets a marker: free is the plain name, the way the real screens read it.
  const price = (v) => (v === '($)' ? ' ($)' : '');

  function flightPanel(s, c24) {
    const a = s.amenities, f = s.flight;
    const col1 = [], col2 = [];
    if (a.wifi) {
      // Starlink is the one provider United puts on the screen, as its own logo. Anyone else goes unnamed
      // when the Wi-Fi costs money -- the price is the point, not whose hardware it is.
      const starlink = a.wifiProvider === 'Starlink';
      const logo = starlink ? '<img class="am-logo" src="assets/icons/starlink-wifi.svg" alt="Starlink">' : '';
      col1.push(amenity('wifi', 'Wi-Fi' + price(a.wifi), starlink || a.wifi === '($)' ? '' : a.wifiProvider, logo));
    }
    if (a.power) col1.push(amenity('power', 'In-seat power', a.power));
    if (a.entertainment) col2.push(amenity('movie', 'Entertainment'));
    if (a.food) col2.push(amenity('food', 'Food' + price(a.food)));
    if (a.beverages) col2.push(amenity('cup', 'Beverages'));
    const foot = qr.ok
      ? '<div class="p-foot"><img src="' + esc(qr.url) + '" alt=""><div><b>Need assistance?</b><span>Scan the QR code to talk to an agent.</span></div></div>'
      : f.arr ? '<div class="arrival">' + I('land') + 'Est. arrival<b>' + F.fmtTime(f.arr, c24) + '</b></div>' : '';
    return '<div class="p-title">Inflight amenities</div>' +
      '<div class="amen"><div>' + col1.join('') + '</div><div>' + col2.join('') + '</div></div>' + foot;
  }

  // Which page of a list is up. A list longer than one page shows the next page on each visit to its tab,
  // or every `tabSec` when the tab is pinned. Time-based, like slot(), so every screen agrees.
  const PER_PAGE = 12;
  function pageOf(s, pages) {
    if (pages < 2) return 0;
    const visits = TABS.includes(s.display.tabMode) ? 1 : TABS.length;
    return Math.floor(Date.now() / (Math.max(2, +s.display.tabSec || 10) * 1000 * visits)) % pages;
  }

  // Cleared passengers first (green, unnumbered), then the waiting list numbered from 1. Two columns of 6,
  // and "1 / 2" in the corner when the list runs on to another page.
  function nameTable(s, list) {
    const cleared = list.filter((p) => p.seat), waiting = list.filter((p) => !p.seat);
    const rows = cleared.map((p) =>
      '<div class="tr cl"><span class="nm">' + esc(p.name) + '</span><span>' + (p.ci ? I('check') : '') + '</span><span>' + esc(p.seat) + '</span></div>');
    waiting.forEach((p, i) => rows.push(
      '<div class="tr"><span class="nm"><span class="badge">' + (i + 1) + '</span>' + esc(p.name) + '</span><span>' +
      (p.ci ? I('check') : '') + '</span><span>--</span></div>'));
    const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE)), page = pageOf(s, pages);
    const shown = rows.slice(page * PER_PAGE, (page + 1) * PER_PAGE), per = PER_PAGE / 2;
    while (shown.length < PER_PAGE) shown.push('<div class="tr"></div>');
    // The second column only gets its headings once it has names under it.
    const head = (on) => '<div class="th">' + (on ? '<span>Name</span><span>Checked-In</span><span>Seat</span>' : '') + '</div>';
    return {
      page, of: (page + 1) + ' / ' + pages,
      html: '<div class="tbl"><div>' + head(true) + shown.slice(0, per).join('') + '</div><div>' +
        head(rows.length > page * PER_PAGE + per) + shown.slice(per).join('') + '</div></div>',
    };
  }
  const legend = (word, note, t) => '<div class="legend"><span><i></i>= ' + word + '</span><small>' + note + '<b>' + t.of + '</b></small></div>';
  const count = (v) => (/full/i.test(String(v)) ? '<span class="full">' + esc(v) + '</span>' : esc(v));

  function upgradesPanel(s) {
    const u = s.upgrades, t = nameTable(s, u.list);
    return { page: t.page, html: '<div class="p-title">' + mark(u.cabin) + '</div>' +
      '<div class="counts"><span>Capacity = ' + esc(u.capacity) + '</span><span>Booked = ' + count(u.booked) + '</span><span>Checked In = ' + count(u.checkedIn) + '</span></div>' +
      t.html + legend('Upgraded', 'See United app for full upgrade list.', t) };
  }

  function standbysPanel(s) {
    const cabins = F.parseCabins(s.standby.cabins).map((c) => {
      const cls = /full/i.test(c.status) ? 'full' : /avail/i.test(c.status) ? 'avail' : '';
      return '<div>' + mark(c.cabin) + (c.status ? ' = <span class="' + cls + '">' + esc(c.status) + '</span>' : '') + '</div>';
    }).join('');
    const t = nameTable(s, s.standby.list);
    return { page: t.page, html: '<div class="p-title">Standby list</div><div class="cabins">' + cabins + '</div>' +
      t.html + legend('Cleared', 'See United app for full standby list.', t) };
  }

  // A change of tab, or of page within one, dissolves: the tab strip switches at once and the new view
  // fades in over the old one, so for a moment both show through each other as they do on the real screen.
  const FADE_MS = 600;
  let shownKey = null;
  function renderLeft(s, c24) {
    const mode = s.display.tabMode;
    const tab = TABS.includes(mode) ? mode : TABS[slot(s.display.tabSec, TABS.length)];
    const view = tab === 'flight' ? { page: 0, html: flightPanel(s, c24) } : tab === 'upgrades' ? upgradesPanel(s) : standbysPanel(s);
    const panel = $('panel'), key = tab + view.page;
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.dataset.tab === tab));
    let cur = panel.lastElementChild;
    if (!cur || key !== shownKey) {
      const old = cur;
      if (old) setTimeout(() => old.remove(), FADE_MS);
      cur = document.createElement('div');
      cur.className = old ? 'pv in' : 'pv';
      panel.appendChild(cur);
      shownKey = key;
    }
    if (cur.shown !== view.html) { cur.shown = view.html; cur.innerHTML = view.html; }
  }

  // ---------- right panel ----------

  // The turnaround the way the gate screens show it: arrival, cleaning, boarding along one line. The
  // inbound flight from united.com says whether the aircraft is still on its way, so the wording follows it.
  function turnPanel(s, c24) {
    const ib = s.united.inbound;
    const now = F.airportNow(s.flight.utcOffsetMin).toISOString().slice(0, 16);
    const here = !!(ib && ib.arr && ib.arr <= now);
    const track = [['land', 'Arrival'], ['clean', 'Cleaning'], ['boarding', 'Boarding']]
      .map(([ic, label]) => '<div class="step"><span>' + label + '</span><span class="dot">' + I(ic) + '</span></div>')
      .join('<i class="link"></i>');
    const msg = here
      ? 'Your plane is here and is being cleaned and prepared for boarding.'
      : 'Your plane is on its way, so you’ve got time to relax or grab a snack.';
    const from = ib && (F.AIRPORTS[ib.from] || ib.fromName || ib.from);
    const sub = ib && ib.flight
      ? '<div class="turn-sub">' + esc(ib.flight) + (from ? ' from ' + esc(from) : '') +
        (ib.arr ? ' · ' + (here ? 'arrived ' : 'arrives ') + F.fmtTime(ib.arr, c24) : '') + '</div>'
      : '';
    return '<div class="rp turn"><div class="center"><div class="track">' + track + '</div>' +
      '<div class="turn-msg">' + msg + '</div>' + sub + '</div></div>';
  }

  // "And on the plane": the row sign over a run of seats, one of them picked out.
  const SEATS = (function () {
    let g = '';
    for (let i = 0; i < 4; i++) g += '<rect class="bin" x="' + (30 + i * 232) + '" y="-30" width="208" height="150" rx="22"/>' +
      '<rect class="latch" x="' + (104 + i * 232) + '" y="78" width="60" height="10" rx="5"/>';
    for (let i = 0; i < 7; i++) {
      const x = -60 + i * 150, on = i === 2 ? ' on' : '';
      g += '<g class="st' + on + '" transform="translate(' + x + ',0)">' +
        '<rect x="20" y="' + (on ? 250 : 290) + '" width="118" height="260" rx="26"/>' +        // back
        '<rect x="6" y="470" width="146" height="64" rx="20"/>' +                                 // cushion
        '<rect x="0" y="430" width="26" height="150" rx="12"/><rect x="132" y="430" width="26" height="150" rx="12"/>' +
        '</g>';
    }
    return '<svg class="seats" viewBox="0 0 960 593" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' + g + '</svg>';
  })();

  function promos(s, c24) {
    const d = s.display, f = s.flight, out = [];
    if (d.promoTurn) out.push(turnPanel(s, c24));
    if (d.promoMap) { const map = F.routeMap(f.originCode, f.destCode); if (map) out.push(map); }
    if (d.promoApp) out.push('<div class="rp promo">' + (qr.ok ? '<img class="qr" src="' + esc(qr.url) + '" alt="">' : '') +
      '<div class="center"><h2>Download the<br>United app now</h2><ul><li>Get WiFi and entertainment</li><li>Buy snacks and drinks</li><li>Check your flight status</li></ul></div></div>');
    if (d.promoWifi) out.push('<div class="rp promo wifi"><div class="center"><h2>Stay connected</h2><p>Buy inflight Wi-Fi</p>' +
      '<div class="prices"><span>Starting at</span>' +
      '<div><b>' + esc(d.wifiNonMember) + '</b><small>for non-members</small></div>' +
      '<div><b>' + esc(d.wifiMember) + '</b><small>for MileagePlus<sup>®</sup><br>members</small></div></div>' +
      '<p class="join">Join MileagePlus and<br>purchase at unitedwifi.com</p></div></div>');
    if (d.promoPass) {
      out.push('<div class="rp promo"><div class="center"><h2>Find your group<br>on your boarding pass</h2>' +
        '<div class="pass"><span class="route">' + esc(f.originCode) + ' ' + I('planeRight') + ' ' + esc(f.destCode) +
        '</span><span class="circ"><small>Seat</small><b>10F</b></span><span class="circ"><small>Group</small><b>2</b></span></div></div></div>');
      out.push('<div class="rp onplane"><div class="strip">And on the plane</div><div class="cabin">' + SEATS +
        '<div class="rowsign"><b>10</b><i class="win"></i><span class="pick">F</span><span>E</span><span>D</span>' + I('boarding') + '</div></div></div>');
    }
    return out;
  }

  // Who boards before group 1, in the order the screen lists them.
  const PREBOARD = [
    ['special-needs', 'pb-yellow', 'Accessibility assistance'],
    ['active-duty', 'pb-green', 'Active military personnel'],
    ['GS', 'pb-mark', 'United Global Services<sup>®</sup>'],
    ['stroller', 'pb-purple', 'Families with children age 2<br>and under'],
    ['1K', 'pb-mark solid', 'Premier 1K<sup>®</sup>'],
  ];
  function preboardSlide() {
    return '<div class="rp preboard"><div class="strip">Preboarding now</div><ul>' + PREBOARD.map(([ic, cls, txt]) =>
      '<li><span class="pb-ic ' + cls + '">' + (/^pb-mark/.test(cls) ? '<i>' + ic + '</i>' : I(ic)) + '</span><span>' + txt + '</span></li>').join('') + '</ul></div>';
  }

  // One group on its own, or everyone: the name on the left and two stripes down the right-hand edge.
  function striped(text, foot) {
    return '<div class="rp final"><div class="strip">Boarding Now</div><div class="inner"><div class="center"><div class="big">' + text +
      '</div></div><div class="stripes"><i></i><i></i></div></div>' + (foot ? '<div class="strip bottom">' + foot + '</div>' : '') + '</div>';
  }

  // Boarding tiles (blue = boarding, green = next / later groups):
  //   group 1: [1] [2 LINE UP NOW]   group 2: [1] [2]   group 3: [1-2] [3]   then [1-2] [3-4], [3-5], [3-6]
  function groupTile(from, to, green, lineUp) {
    const lbl = from === to ? 'GROUP' : 'GROUPS', num = from === to ? from : from + '-' + to;
    return '<div class="tile' + (green ? ' green' : '') + '"><span class="t-lbl">' + lbl + '</span><span class="t-num">' + num +
      '</span><span class="t-sub">' + (lineUp ? 'LINE UP NOW' : '') + '</span></div>';
  }
  function boardingTiles(g) {
    if (g === 1) return groupTile(1, 1) + groupTile(2, 2, true, true);
    if (g === 2) return groupTile(1, 1) + groupTile(2, 2, true);
    return groupTile(1, 2) + groupTile(3, g, true);
  }


  function renderRight(s, d, c24) {
    let html;
    const sec = s.display.panelSec;
    switch (d.phase) {
      case 'promo': {
        const list = promos(s, c24);
        if (list.length) { html = list[slot(sec, list.length)]; break; }
      } // fall through to the countdown when no promos are enabled
      case 'countdown':
        html = '<div class="rp countdown"><div class="center"><div class="l1">Boarding in</div><div class="l2">' + d.minsToBoard +
          '</div><div class="l3">' + (d.minsToBoard === 1 ? 'minute' : 'minutes') + '</div></div></div>';
        break;
      case 'soon':
        html = '<div class="rp soon"><div class="center"><div class="big">Boarding soon</div><div class="sub">Please remain seated until your group is called</div></div></div>';
        break;
      case 'boarding': {
        const g = d.group;
        if (g === 0) { html = preboardSlide(); break; }
        // While groups 1 and 2 board, alternate with the "Groups 3-6 have a seat" view.
        if (s.display.seatedSlide && (g === 1 || g === 2) && slot(sec, 2) === 1) {
          html = '<div class="rp seatview"><div class="bar"></div><div class="center"><div class="big">Groups 3-' + F.LAST_GROUP +
            '</div><div class="sub">Have a seat until<br>your group is called</div>' + F.seated + '</div><div class="bar"></div></div>';
        } else if (g === 1 && s.display.soloGroup) {
          html = striped('Group 1', 'Watch for your group number');
        } else {
          html = '<div class="rp"><div class="strip">Boarding Now</div><div class="tiles">' + boardingTiles(g) +
            '</div><div class="strip bottom">Watch for your group number</div></div>';
        }
        break;
      }
      case 'final':
        html = striped('All groups');
        break;
      case 'closed':
        html = '<div class="rp closed"><div class="center"><div class="big">Boarding closed</div></div></div>';
        break;
      default:
        html = '';
    }
    set('right', html);
  }

  // ---------- footer ----------

  function renderFooter(s, c24) {
    const n = s.next;
    set('next', n.dest
      ? '<span>' + I('arrow') + 'Next departure: ' + esc(n.dest) + '</span>' +
        (n.flight ? '<span>' + I('planeRight') + esc(n.flight) + '</span>' : '') +
        (n.time ? '<span>' + I('takeoff') + F.fmtTime(n.time, c24) + '</span>' : '') +
        (n.status ? '<span class="op">' + esc(n.status) + '</span>' : '')
      : '');
    const now = F.airportNow(s.flight.utcOffsetMin);
    set('date', F.fmtDate(now));
    set('time', F.fmtTime(now, c24));
  }

  function render() {
    const s = state;
    if (F.rollOver(s)) F.save(s);
    const d = F.derive(s), c24 = s.display.clock24;
    checkQr(s.display.qrUrl);
    renderTop(s, d, c24);
    renderLeft(s, c24);
    renderRight(s, d, c24);
    renderFooter(s, c24);
  }

  // Keyboard: arrows step through boarding groups, F toggles fullscreen.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'f' || e.key === 'F') toggleFullscreen();
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const b = state.boarding, fwd = e.key === 'ArrowRight';
      const d = F.derive(state);
      if (d.phase !== 'boarding') { b.phase = 'boarding'; b.group = fwd ? 0 : F.LAST_GROUP; }
      else if (fwd && b.group >= F.LAST_GROUP) b.phase = 'final';
      else b.group = Math.max(0, Math.min(F.LAST_GROUP, d.group + (fwd ? 1 : -1)));
      F.save(state);
      render();
    }
  });
  stage.addEventListener('dblclick', toggleFullscreen);
  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => {});
  }

  F.startFeedPolling(() => state, () => {
    F.save(state);
    $('err').hidden = true;
    render();
  }, (m) => {
    F.save(state);                    // the gate being followed may have changed even with nothing at it
    render();
    $('err').textContent = 'Local feed: ' + m;
    $('err').hidden = false;
  });

  F.onChange((s) => {
    if (F.isSnapshot()) return;
    state = s;
    render();
  });
  window.addEventListener('resize', fit);
  window.addEventListener('hashchange', () => { state = F.load(); render(); });

  F.watchForUpdates();
  fit();
  render();
  setInterval(render, 1000);
})(window.FIDS);
