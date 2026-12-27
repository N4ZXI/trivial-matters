/* Trivial Matters - game engine for Android TV (runs in the app WebView, also works in any browser). */
(function () {
  'use strict';

  // ------------------------------------------------------------------ config
  var GH_OWNER = 'N4ZXI';
  var GH_REPO = 'trivial-matters';
  var GH_BRANCH = 'main';
  var DATA_BASE = 'https://raw.githubusercontent.com/' + GH_OWNER + '/' + GH_REPO + '/' + GH_BRANCH + '/data/';
  var QUESTIONS_PER_GAME = 6;
  var QUESTION_TIME = 20; // seconds per question
  var MAX_PLAYERS = 4;
  var PLAYER_COLORS = ['#ffd23f', '#4cc9f0', '#ff8a5c', '#8be04e'];
  var DIRS = ['up', 'down', 'left', 'right'];
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var CATS_KEY = 'tm_categories_v1';
  var Q_KEY = 'tm_questions_v1_';
  var RING_LEN = 2 * Math.PI * 52;

  var S = {
    screen: 'loading',
    categories: [],
    players: 1,
    cat: null,
    catIndex: 0,
    catFocus: 0,
    questions: [],
    playerIdx: 0,
    results: [],
    round: null,
    qIndex: 0,
    current: null,
    answered: false,
    live: false,
    paused: false,
    pauseFocus: 0,
    pausedRemain: 0,
    lastSec: 0,
    qStart: 0,
    raf: 0,
    timeouts: [],
    summaryTimer: 0,
    retry: null
  };

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function log(m) {
    try { if (window.AndroidBridge && window.AndroidBridge.log) window.AndroidBridge.log(String(m)); } catch (e) {}
    if (window.console && console.log) console.log(m);
  }

  function after(ms, fn) {
    var id = setTimeout(fn, ms);
    S.timeouts.push(id);
    return id;
  }

  function clearTimers() {
    for (var i = 0; i < S.timeouts.length; i++) clearTimeout(S.timeouts[i]);
    S.timeouts = [];
    if (S.summaryTimer) { clearTimeout(S.summaryTimer); S.summaryTimer = 0; }
  }

  // ------------------------------------------------------------------ sound (WebAudio synth, no audio files needed)
  var Sound = (function () {
    var ctx = null, master = null, noiseBuf = null;

    function ensure() {
      if (ctx) return true;
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      try {
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.55;
        master.connect(ctx.destination);
      } catch (e) { ctx = null; return false; }
      return true;
    }

    function tone(freq, start, dur, type, vol, endFreq) {
      if (!ctx) return;
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, start);
      if (endFreq) o.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + dur);
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol || 0.2), start + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      o.connect(g); g.connect(master);
      o.start(start); o.stop(start + dur + 0.05);
    }

    function noise(start, dur, vol, f0, f1, type) {
      if (!ctx) return;
      if (!noiseBuf) {
        noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 1.5), ctx.sampleRate);
        var d = noiseBuf.getChannelData(0);
        for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      var src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
      var flt = ctx.createBiquadFilter(); flt.type = type || 'bandpass'; flt.Q.value = 1.1;
      flt.frequency.setValueAtTime(f0, start);
      flt.frequency.exponentialRampToValueAtTime(Math.max(30, f1), start + dur);
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), start + dur * 0.25);
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      src.connect(flt); flt.connect(g); g.connect(master);
      src.start(start); src.stop(start + dur + 0.05);
    }

    function play(name) {
      if (!ensure()) return;
      if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) {} }
      var t = ctx.currentTime + 0.012;
      switch (name) {
        case 'move':
          tone(520, t, 0.06, 'triangle', 0.12, 640);
          break;
        case 'select':
          tone(660, t, 0.08, 'triangle', 0.16);
          tone(990, t + 0.07, 0.14, 'triangle', 0.16);
          break;
        case 'back':
          tone(520, t, 0.09, 'triangle', 0.12, 330);
          break;
        case 'tick':
          tone(1400, t, 0.035, 'square', 0.045);
          break;
        case 'tickHot':
          tone(1700, t, 0.06, 'square', 0.1);
          tone(340, t, 0.09, 'sine', 0.18, 220);
          break;
        case 'whoosh':
          noise(t, 0.38, 0.16, 300, 4200);
          break;
        case 'ready':
          tone(440, t, 0.13, 'square', 0.09);
          tone(220, t, 0.16, 'triangle', 0.14);
          break;
        case 'go':
          tone(880, t, 0.32, 'square', 0.11);
          tone(1320, t + 0.02, 0.36, 'triangle', 0.13);
          break;
        case 'correct': {
          var notes = [523.25, 659.25, 783.99, 1046.5];
          for (var i = 0; i < notes.length; i++) {
            tone(notes[i], t + i * 0.075, 0.22, 'triangle', 0.2);
            tone(notes[i] * 2, t + i * 0.075, 0.12, 'sine', 0.06);
          }
          noise(t + 0.28, 0.5, 0.045, 5000, 9000, 'highpass');
          tone(1318.5, t + 0.32, 0.5, 'sine', 0.1);
          tone(1568, t + 0.4, 0.45, 'sine', 0.08);
          break;
        }
        case 'wrong':
          tone(98, t, 0.5, 'sawtooth', 0.24, 58);
          tone(103.8, t, 0.5, 'square', 0.14, 62);
          noise(t, 0.45, 0.09, 200, 80, 'lowpass');
          tone(220, t, 0.18, 'square', 0.08, 110);
          break;
        case 'timeout':
          tone(440, t, 0.16, 'sawtooth', 0.15, 330);
          tone(330, t + 0.17, 0.16, 'sawtooth', 0.15, 220);
          tone(220, t + 0.34, 0.38, 'sawtooth', 0.17, 100);
          break;
        case 'pause':
          tone(660, t, 0.1, 'triangle', 0.15, 440);
          tone(440, t + 0.1, 0.15, 'triangle', 0.12, 330);
          break;
        case 'resume':
          tone(440, t, 0.09, 'triangle', 0.13, 660);
          tone(660, t + 0.09, 0.13, 'triangle', 0.15);
          break;
        case 'score':
          tone(1046.5, t, 0.08, 'triangle', 0.15);
          tone(1318.5, t + 0.07, 0.14, 'triangle', 0.15);
          break;
        case 'fanfare': {
          var seq = [[523.25, 0], [659.25, 0.12], [783.99, 0.24], [1046.5, 0.36], [783.99, 0.56], [1046.5, 0.68], [1318.5, 0.86]];
          for (var k = 0; k < seq.length; k++) {
            tone(seq[k][0], t + seq[k][1], 0.3, 'triangle', 0.2);
            tone(seq[k][0] * 2, t + seq[k][1], 0.2, 'square', 0.045);
          }
          var chord = [523.25, 659.25, 783.99, 1046.5];
          for (var c = 0; c < chord.length; c++) tone(chord[c], t + 1.08, 1.15, 'sawtooth', 0.06);
          tone(130.81, t, 0.4, 'sine', 0.32, 65);
          tone(130.81, t + 0.5, 0.4, 'sine', 0.3, 65);
          noise(t + 1.1, 0.9, 0.08, 4500, 9000, 'highpass');
          break;
        }
        case 'applause':
          noise(t, 1.7, 0.09, 1800, 3400);
          noise(t + 0.1, 1.6, 0.06, 3000, 6500, 'highpass');
          break;
        default:
          break;
      }
    }

    return {
      play: play,
      unlock: function () {
        if (ensure() && ctx.state === 'suspended') { try { ctx.resume(); } catch (e) {} }
      },
      state: function () { return ctx ? ctx.state : 'none'; }
    };
  })();

  // ------------------------------------------------------------------ daily seed + seeded random
  function dayOfYear(date) {
    var d = date || new Date();
    var y = d.getFullYear();
    return Math.floor((Date.UTC(y, d.getMonth(), d.getDate()) - Date.UTC(y, 0, 1)) / 86400000) + 1;
  }

  function hashStr(s) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function mulberry32(a) {
    a = a >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffle(arr, rng) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return arr;
  }

  // Pick 6 questions and shuffle their 4 answers, all from (day of year + category).
  // Same day + same category = same questions in the same positions, every time.
  // Player 1 uses items 0-5 of the seeded shuffle, player 2 uses 6-11, player 3 uses 12-17,
  // player 4 uses 18-23: every player gets other questions, from the same seed.
  function buildQuestions(pool, catId, playerIdx, date) {
    var seed = (Math.imul(dayOfYear(date), 2654435761) + hashStr(catId)) >>> 0;
    var rng = mulberry32(seed);
    var idx = [];
    for (var i = 0; i < pool.length; i++) idx.push(i);
    shuffle(idx, rng);
    var out = [];
    var start = (playerIdx || 0) * QUESTIONS_PER_GAME;
    var n = Math.min(QUESTIONS_PER_GAME, pool.length);
    for (var k = 0; k < n; k++) {
      var item = pool[idx[(start + k) % pool.length]];
      var opts = [{ text: String(item.answer).trim(), correct: true }];
      for (var w = 0; w < item.wrong.length && w < 3; w++) opts.push({ text: String(item.wrong[w]).trim(), correct: false });
      shuffle(opts, rng);
      out.push({ question: String(item.question).trim(), options: opts, answer: String(item.answer).trim() });
    }
    return out;
  }

  // ------------------------------------------------------------------ storage + network
  function lsGet(k) {
    try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; }
  }
  function lsSet(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; }
  }

  function fetchJson(url) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        if (ctrl) { try { ctrl.abort(); } catch (e) {} }
        reject(new Error('Request timed out: ' + url));
      }, 15000);
      fetch(url, { cache: 'no-cache', signal: ctrl ? ctrl.signal : undefined }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status + ' for ' + url);
        return r.json();
      }).then(function (j) {
        if (done) return;
        done = true; clearTimeout(timer); resolve(j);
      }).catch(function (err) {
        if (done) return;
        done = true; clearTimeout(timer); reject(err);
      });
    });
  }

  function isQuestion(q) {
    return q && typeof q.question === 'string' && typeof q.answer === 'string' &&
      Array.isArray(q.wrong) && q.wrong.length >= 3;
  }
  function cleanList(list) {
    return Array.isArray(list) ? list.filter(isQuestion) : [];
  }

  // Bundled fallback (app assets, file:// context): data/*.js set window.TM_BUNDLE[...].
  function loadBundleScript(rel) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = rel;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('Bundled file ' + rel + ' not found')); };
      document.head.appendChild(s);
    });
  }
  function getBundle(key) {
    var b = window.TM_BUNDLE;
    return (b && b[key]) ? b[key] : null;
  }

  function loadCategories() {
    return fetchJson(DATA_BASE + 'categories.json').then(function (d) {
      if (!d || !Array.isArray(d.categories) || !d.categories.length) throw new Error('categories.json has no categories');
      lsSet(CATS_KEY, d);
      return d;
    }).catch(function (err) {
      log('GitHub categories unavailable (' + err.message + '); trying bundled copy');
      return loadBundleScript('data/categories.js').then(function () {
        var d = getBundle('categories');
        if (!d || !Array.isArray(d.categories) || !d.categories.length) throw new Error('bundled categories list is empty');
        lsSet(CATS_KEY, d);
        return d;
      });
    }).catch(function (err) {
      var cached = lsGet(CATS_KEY);
      if (cached && Array.isArray(cached.categories) && cached.categories.length) {
        log('using cached categories (' + err.message + ')');
        return cached;
      }
      throw err;
    });
  }

  // One category file: GitHub first, local cache if GitHub is unreachable.
  function loadPoolFor(cat) {
    var key = Q_KEY + cat.id;
    return fetchJson(DATA_BASE + cat.file).then(function (list) {
      var clean = cleanList(list);
      if (clean.length < QUESTIONS_PER_GAME) throw new Error('Question file ' + cat.file + ' is too small');
      lsSet(key, clean);
      return clean;
    }).catch(function (err) {
      log('GitHub file ' + cat.file + ' unavailable (' + err.message + '); trying bundled copy');
      return loadBundleScript('data/' + cat.id + '.js').then(function () {
        var clean = cleanList(getBundle(cat.id));
        if (clean.length < QUESTIONS_PER_GAME) throw new Error('Bundled question file ' + cat.file + ' is too small');
        lsSet(key, clean);
        return clean;
      });
    }).catch(function (err) {
      var cached = cleanList(lsGet(key));
      if (cached.length >= QUESTIONS_PER_GAME) {
        log('using cached questions for ' + cat.id + ' (' + err.message + ')');
        return cached;
      }
      throw err;
    });
  }

  // Pool for the chosen category. "Random" mixes every other category.
  function getPool(cat) {
    if (!cat.mixOf) return loadPoolFor(cat);
    var parts = [];
    var seenIds = {};
    for (var i = 0; i < cat.mixOf.length; i++) {
      var id = cat.mixOf[i];
      if (seenIds[id]) continue;
      seenIds[id] = true;
      for (var j = 0; j < S.categories.length; j++) {
        if (S.categories[j].id === id && !S.categories[j].mixOf) { parts.push(S.categories[j]); break; }
      }
    }
    var pool = [];
    var chain = Promise.resolve();
    parts.forEach(function (c, n) {
      chain = chain.then(function () {
        setLoad('Mixing questions: ' + c.name + ' (' + (n + 1) + ' of ' + parts.length + ')', 0.05 + 0.9 * (n / parts.length));
        return loadPoolFor(c).then(function (list) { pool = pool.concat(list); });
      });
    });
    return chain.then(function () {
      var seenQ = {};
      var out = [];
      for (var k = 0; k < pool.length; k++) {
        var q = pool[k];
        var key = q.question.toLowerCase().replace(/\s+/g, ' ').trim();
        if (seenQ[key]) continue;
        seenQ[key] = true;
        out.push(q);
      }
      return out;
    });
  }

  // ------------------------------------------------------------------ screen helpers
  function fit() {
    var w = window.innerWidth, h = window.innerHeight;
    var s = Math.min(w / 1920, h / 1080);
    document.documentElement.style.fontSize = (16 * s).toFixed(2) + 'px';
  }

  function setLoad(msg, frac) {
    $('load-msg').textContent = msg;
    var f = (frac == null) ? 0.3 : Math.max(0.05, Math.min(1, frac));
    $('load-fill').style.width = Math.round(f * 100) + '%';
  }

  function updateTitleDate() {
    var d = new Date();
    $('title-date').textContent = DAYS[d.getDay()] + ', ' + MONTHS[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear() +
      '  \u2022  DAILY SEED: DAY ' + dayOfYear(d) + ' OF ' + d.getFullYear();
  }

  function showScreen(name) {
    S.screen = name;
    S.paused = false;
    $('pause').classList.remove('open');
    var scr = document.querySelectorAll('.screen');
    for (var i = 0; i < scr.length; i++) scr[i].classList.toggle('active', scr[i].id === 'scr-' + name);
    document.body.className = '';
    $('fx-flash').className = 'fx-flash';
    $('fx-vignette').className = 'fx-vignette';
  }

  function showError(msg, err) {
    $('err-msg').textContent = msg;
    $('err-detail').textContent = 'Details: ' + (err && err.message ? err.message : String(err || 'unknown error')) + '  |  Source: ' + DATA_BASE;
    showScreen('error');
    Sound.play('wrong');
  }

  function exitApp() {
    try {
      if (window.AndroidBridge && window.AndroidBridge.exitApp) { window.AndroidBridge.exitApp(); return; }
    } catch (e) {}
    updateTitleDate();
    showScreen('title');
  }

  // ------------------------------------------------------------------ players screen
  function buildPlayerTiles() {
    var box = $('player-tiles');
    box.innerHTML = '';
    for (var n = 1; n <= MAX_PLAYERS; n++) {
      var d = document.createElement('div');
      d.className = 'ptile';
      d.setAttribute('data-n', String(n));
      d.innerHTML = '<div class="num">' + n + '</div><div class="lbl">' + (n === 1 ? 'PLAYER' : 'PLAYERS') + '</div>';
      box.appendChild(d);
    }
  }

  function setPlayersFocus() {
    var tiles = document.querySelectorAll('#player-tiles .ptile');
    for (var i = 0; i < tiles.length; i++) tiles[i].classList.toggle('focus', Number(tiles[i].getAttribute('data-n')) === S.players);
  }

  function showPlayers() {
    setPlayersFocus();
    showScreen('players');
  }

  // ------------------------------------------------------------------ category screen
  function buildCategoryGrid() {
    var g = $('cat-grid');
    g.innerHTML = '';
    S.categories.forEach(function (c) {
      var el = document.createElement('div');
      el.className = 'cat-card';
      el.style.setProperty('--c', c.color || '#ffd23f');
      el.innerHTML = '<div class="cat-icon"></div><div class="cat-name">' + esc(c.name) + '</div><div class="cat-tag">' + esc(c.tagline || '') + '</div>';
      el.querySelector('.cat-icon').textContent = c.icon || '';
      g.appendChild(el);
    });
    S.catFocus = 0;
    updateCatFocus();
  }

  function updateCatFocus() {
    var cards = $('cat-grid').children;
    for (var i = 0; i < cards.length; i++) cards[i].classList.toggle('focus', i === S.catFocus);
  }

  function moveCatFocus(dir) {
    var n = S.categories.length;
    if (!n) return;
    var cols = 4, rows = Math.ceil(n / cols);
    var f = S.catFocus, row = Math.floor(f / cols), col = f % cols;
    if (dir === 'left') col = (col + cols - 1) % cols;
    else if (dir === 'right') col = (col + 1) % cols;
    else if (dir === 'up') row = (row + rows - 1) % rows;
    else if (dir === 'down') row = (row + 1) % rows;
    var nf = row * cols + col;
    if (nf >= n) nf = f;
    if (nf !== f) { S.catFocus = nf; updateCatFocus(); Sound.play('move'); }
  }

  function showCategories() {
    updateCatFocus();
    showScreen('category');
  }

  function chooseCategory(i) {
    var cat = S.categories[i];
    if (!cat) return;
    S.cat = cat;
    S.catIndex = i;
    S.retry = function () { chooseCategory(i); };
    showScreen('loading');
    setLoad('Loading ' + cat.name + ' from GitHub...', 0.05);
    getPool(cat).then(function (pool) {
      if (!pool || pool.length < QUESTIONS_PER_GAME) throw new Error('Not enough questions for ' + cat.name);
      S.pool = pool;
      S.questions = [];
      S.results = [];
      for (var p = 0; p < S.players; p++) S.results.push({ score: 0, correct: 0, marks: [] });
      S.playerIdx = 0;
      S.retry = null;
      log('loaded ' + pool.length + ' questions for ' + cat.id + '; daily seed day ' + dayOfYear());
      showReady();
    }).catch(function (err) {
      showError('Could not load "' + cat.name + '" from GitHub.', err);
    });
  }

  // ------------------------------------------------------------------ ready countdown
  function showReady() {
    clearTimers();
    cancelAnimationFrame(S.raf);
    S.live = false;
    S.answered = false;
    S.round = S.results[S.playerIdx];
    S.qIndex = 0;
    S.questions = buildQuestions(S.pool, S.cat.id, S.playerIdx);
    var rs = $('scr-ready');
    rs.style.setProperty('--pc', PLAYER_COLORS[S.playerIdx]);
    $('ready-player').textContent = 'PLAYER ' + (S.playerIdx + 1);
    $('ready-title').textContent = S.playerIdx > 0 ? 'BACK FOR MORE' : 'GET READY';
    $('ready-cat').textContent = (S.cat.icon ? S.cat.icon + ' ' : '') + S.cat.name;
    $('ready-sub').textContent = QUESTIONS_PER_GAME + ' questions  \u2022  ' + QUESTION_TIME +
      ' seconds each  \u2022  Each player gets their own six  \u2022  Score: ' + S.round.score;
    showScreen('ready');
    runReadyCountdown(3);
  }

  function runReadyCountdown(n) {
    var el = $('ready-count');
    if (n > 0) {
      el.textContent = String(n);
      el.className = 'ready-count';
      void el.offsetWidth;
      el.className = 'ready-count pop';
      Sound.play('ready');
      after(800, function () { runReadyCountdown(n - 1); });
    } else {
      el.textContent = 'GO!';
      el.className = 'ready-count';
      void el.offsetWidth;
      el.className = 'ready-count go';
      Sound.play('go');
      after(700, function () { showScreen('quiz'); startQuestion(); });
    }
  }

  // ------------------------------------------------------------------ quiz
  function updateHud(pop) {
    $('hud-player').textContent = 'PLAYER ' + (S.playerIdx + 1);
    $('hud-player').style.background = PLAYER_COLORS[S.playerIdx];
    $('hud-cat').textContent = (S.cat.icon ? S.cat.icon + ' ' : '') + S.cat.name;
    $('hud-progress').textContent = 'QUESTION ' + (S.qIndex + 1) + ' OF ' + QUESTIONS_PER_GAME;
    var sc = $('hud-score');
    sc.textContent = String(S.round.score);
    if (pop) { sc.classList.remove('pop'); void sc.offsetWidth; sc.classList.add('pop'); }
  }

  function startQuestion() {
    S.live = false;
    S.answered = false;
    cancelAnimationFrame(S.raf);
    var q = S.questions[S.qIndex];
    S.current = q;
    var stage = $('quiz-stage');
    stage.classList.remove('in');
    $('q-num').textContent = 'Q' + (S.qIndex + 1);
    $('q-cat').textContent = (S.cat.icon ? S.cat.icon + ' ' : '') + S.cat.name;
    $('q-text').textContent = q.question;
    $('qcard').className = 'qcard';
    $('feedback').className = 'feedback';
    $('fb-word').textContent = '';
    $('fb-sub').textContent = '';
    for (var i = 0; i < DIRS.length; i++) {
      var el = $('ans-' + DIRS[i]);
      el.className = 'ans ans-' + DIRS[i];
      el.querySelector('.ans-text').textContent = q.options[i].text;
    }
    var t = $('timer');
    t.classList.remove('warn', 'hot');
    $('ring').style.strokeDashoffset = '0';
    $('timer-num').textContent = String(QUESTION_TIME);
    updateHud(false);
    void stage.offsetWidth;
    stage.classList.add('in');
    Sound.play('whoosh');
    after(650, function () { S.live = true; startTimer(); });
  }

  function paintTimer(remain) {
    var frac = Math.max(0, Math.min(1, remain / QUESTION_TIME));
    $('ring').style.strokeDashoffset = (RING_LEN * (1 - frac)).toFixed(2);
    $('timer-num').textContent = String(Math.ceil(remain));
    var t = $('timer');
    t.classList.toggle('warn', remain <= 10 && remain > 5);
    t.classList.toggle('hot', remain <= 5);
  }

  function startTimer() {
    cancelAnimationFrame(S.raf);
    S.qStart = performance.now();
    S.lastSec = QUESTION_TIME + 1;
    tickTimer();
  }

  function tickTimer() {
    if (S.paused || S.answered || !S.live) return;
    var remain = Math.max(0, QUESTION_TIME - (performance.now() - S.qStart) / 1000);
    paintTimer(remain);
    var sec = Math.ceil(remain);
    if (sec !== S.lastSec) {
      S.lastSec = sec;
      if (sec > 0 && sec <= QUESTION_TIME) Sound.play(sec <= 5 ? 'tickHot' : 'tick');
    }
    if (remain <= 0) { onTimeout(); return; }
    S.raf = requestAnimationFrame(tickTimer);
  }

  function onTimeout() {
    if (S.answered) return;
    S.answered = true;
    S.round.marks.push(false);
    paintTimer(0);
    markCards(null, false);
    $('qcard').classList.add('answered', 'bad');
    Sound.play('timeout');
    flash('bad');
    shake();
    $('fx-vignette').className = 'fx-vignette';
    void $('fx-vignette').offsetWidth;
    $('fx-vignette').className = 'fx-vignette on bad';
    showFeedback("TIME'S UP!", 'The answer was: ' + S.current.answer, 'bad');
    after(2600, nextQuestion);
  }

  // chosen: 'up' | 'down' | 'left' | 'right' | null (timeout or reveal only)
  function markCards(chosen, chosenWasCorrect) {
    var opts = S.current.options;
    for (var i = 0; i < DIRS.length; i++) {
      var d = DIRS[i], el = $('ans-' + d);
      if (d === chosen) continue;
      if (opts[i].correct) el.classList.add('reveal-correct');
      else el.classList.add('dim');
    }
  }

  function answer(dir) {
    if (S.answered || S.paused || !S.live) return;
    var idx = DIRS.indexOf(dir);
    var o = S.current && S.current.options[idx];
    if (!o) return;
    S.answered = true;
    cancelAnimationFrame(S.raf);
    var remain = Math.max(0, QUESTION_TIME - (performance.now() - S.qStart) / 1000);
    var card = $('ans-' + dir);
    var qc = $('qcard');
    if (o.correct) {
      var pts = 100 + Math.round(remain) * 10;
      S.round.score += pts;
      S.round.correct += 1;
      S.round.marks.push(true);
      card.classList.add('chosen-correct');
      markCards(dir, true);
      qc.classList.add('answered', 'good');
      Sound.play('correct');
      flash('good');
      var r = card.querySelector('.ans-in').getBoundingClientRect();
      burst(56, r.left + r.width / 2, r.top + r.height / 2);
      floatPoints('+' + pts, r.left + r.width / 2, r.top + r.height / 2);
      updateHud(true);
      showFeedback('CORRECT!', 'Nice one  \u2022  +' + pts + ' points', 'good');
      after(1900, nextQuestion);
    } else {
      S.round.marks.push(false);
      card.classList.add('chosen-wrong');
      markCards(dir, false);
      qc.classList.add('answered', 'bad');
      Sound.play('wrong');
      flash('bad');
      shake();
      $('fx-vignette').className = 'fx-vignette';
      void $('fx-vignette').offsetWidth;
      $('fx-vignette').className = 'fx-vignette on bad';
      showFeedback('WRONG!', 'The answer was: ' + S.current.answer, 'bad');
      after(2600, nextQuestion);
    }
  }

  function nextQuestion() {
    if (S.screen !== 'quiz') return;
    S.qIndex++;
    if (S.qIndex < S.questions.length) {
      startQuestion();
    } else {
      endRound();
    }
  }

  function endRound() {
    cancelAnimationFrame(S.raf);
    S.live = false;
    if (S.playerIdx < S.players - 1) showSummary();
    else showFinal();
  }

  // ------------------------------------------------------------------ round summary
  function showSummary() {
    var r = S.round;
    var el = $('sum-player');
    el.style.setProperty('--pc', PLAYER_COLORS[S.playerIdx]);
    el.textContent = 'PLAYER ' + (S.playerIdx + 1);
    $('sum-score').textContent = S.round.score.toLocaleString('en-US');
    var marks = $('sum-marks');
    marks.innerHTML = '';
    r.marks.forEach(function (ok, i) {
      var m = document.createElement('span');
      m.className = ok ? 'ok' : 'no';
      m.textContent = ok ? '\u2713' : '\u2715';
      m.style.animationDelay = (0.15 + i * 0.12) + 's';
      marks.appendChild(m);
    });
    $('sum-next').textContent = 'NEXT: PLAYER ' + (S.playerIdx + 2) + '  \u2022  PRESS OK';
    showScreen('summary');
    Sound.play('score');
    S.summaryTimer = setTimeout(function () { S.summaryTimer = 0; nextPlayer(); }, 5000);
  }

  function nextPlayer() {
    if (S.screen !== 'summary') return;
    clearTimers();
    S.playerIdx++;
    if (S.playerIdx < S.players) showReady();
    else showFinal();
  }

  // ------------------------------------------------------------------ final scores
  function showFinal() {
    cancelAnimationFrame(S.raf);
    S.live = false;
    clearTimers();
    var rows = S.results.map(function (r, i) { return { i: i, score: r.score, correct: r.correct }; });
    rows.sort(function (a, b) { return b.score - a.score || a.i - b.i; });
    var top = rows[0].score;
    var winners = rows.filter(function (r) { return r.score === top; });
    var tie = winners.length > 1;
    var winEl = $('final-winner');
    winEl.textContent = tie ? "IT'S A TIE!" : 'PLAYER ' + (winners[0].i + 1) + ' WINS!';
    winEl.style.setProperty('--wc', tie ? '#ffd23f' : PLAYER_COLORS[winners[0].i]);
    var board = $('board');
    board.innerHTML = '';
    rows.forEach(function (r, n) {
      var isWin = r.score === top;
      var div = document.createElement('div');
      div.className = 'brow' + (isWin ? ' win' : '');
      div.style.setProperty('--pc', PLAYER_COLORS[r.i]);
      div.style.animationDelay = (0.12 * n) + 's';
      div.innerHTML = '<span class="rank">' + (n + 1) + '</span><span class="who">' +
        (isWin && !tie ? '\u265B ' : '') + 'PLAYER ' + (r.i + 1) + '<small>' + r.correct + ' OF ' + QUESTIONS_PER_GAME + ' CORRECT</small></span>' +
        '<span class="pts">' + r.score.toLocaleString('en-US') + '</span>';
      board.appendChild(div);
    });
    showScreen('final');
    Sound.play('fanfare');
    var W = window.innerWidth, H = window.innerHeight;
    after(250, function () { burst(90, W * 0.5, H * 0.42); Sound.play('applause'); });
    after(850, function () { burst(45, W * 0.12, H * 0.6); burst(45, W * 0.88, H * 0.6); });
    after(1500, function () { burst(70, W * 0.5, H * 0.3); });
    after(2300, function () { burst(35, W * 0.25, H * 0.5); burst(35, W * 0.75, H * 0.5); });
  }

  // ------------------------------------------------------------------ pause overlay
  function updatePauseFocus() {
    $('pause-0').classList.toggle('focus', S.pauseFocus === 0);
    $('pause-1').classList.toggle('focus', S.pauseFocus === 1);
  }

  function openPause() {
    if (S.paused || S.screen !== 'quiz' || S.answered || !S.live) return;
    S.pausedRemain = Math.max(0, QUESTION_TIME - (performance.now() - S.qStart) / 1000);
    cancelAnimationFrame(S.raf);
    S.paused = true;
    S.pauseFocus = 0;
    updatePauseFocus();
    $('pause-sub').textContent = 'Question ' + (S.qIndex + 1) + ' of ' + QUESTIONS_PER_GAME + '  \u2022  Player ' + (S.playerIdx + 1) + '  \u2022  ' + Math.ceil(S.pausedRemain) + 's left';
    $('pause').classList.add('open');
    Sound.play('pause');
  }

  function resumeFromPause() {
    if (!S.paused) return;
    $('pause').classList.remove('open');
    S.paused = false;
    if (S.screen === 'quiz' && S.live) {
      S.lastSec = Math.ceil(S.pausedRemain);
      S.qStart = performance.now() - (QUESTION_TIME - S.pausedRemain) * 1000;
      Sound.play('resume');
      tickTimer();
    }
  }

  function quitToMenu() {
    clearTimers();
    cancelAnimationFrame(S.raf);
    S.live = false;
    S.answered = false;
    S.current = null;
    Sound.play('back');
    updateTitleDate();
    showScreen('title');
  }

  function onPauseKey(k) {
    if (k === 'up' || k === 'down') {
      S.pauseFocus = 1 - S.pauseFocus;
      updatePauseFocus();
      Sound.play('move');
    } else if (k === 'ok') {
      Sound.play('select');
      if (S.pauseFocus === 0) resumeFromPause();
      else quitToMenu();
    } else if (k === 'back') {
      resumeFromPause();
    }
  }

  // ------------------------------------------------------------------ feedback + effects
  function showFeedback(word, sub, kind) {
    var f = $('feedback');
    $('fb-word').textContent = word;
    $('fb-sub').textContent = sub || '';
    f.className = 'feedback';
    void f.offsetWidth;
    f.className = 'feedback show ' + kind;
  }

  function flash(kind) {
    var f = $('fx-flash');
    f.className = 'fx-flash';
    void f.offsetWidth;
    f.className = 'fx-flash on ' + kind;
  }

  function shake() {
    document.body.classList.remove('shake');
    void document.body.offsetWidth;
    document.body.classList.add('shake');
    setTimeout(function () { document.body.classList.remove('shake'); }, 650);
  }

  var CONFETTI = ['#ffd23f', '#4cc9f0', '#ff8a5c', '#8be04e', '#ff4d9d', '#b388ff', '#ffffff'];
  function burst(n, x, y) {
    var layer = $('fx-particles');
    for (var i = 0; i < n; i++) {
      var p = document.createElement('i');
      p.className = 'confetti';
      var ang = Math.random() * Math.PI * 2;
      var dist = 100 + Math.random() * 420;
      p.style.left = x.toFixed(0) + 'px';
      p.style.top = y.toFixed(0) + 'px';
      p.style.background = CONFETTI[i % CONFETTI.length];
      p.style.width = (8 + Math.random() * 10).toFixed(0) + 'px';
      p.style.height = (8 + Math.random() * 16).toFixed(0) + 'px';
      p.style.setProperty('--dx', (Math.cos(ang) * dist).toFixed(0) + 'px');
      p.style.setProperty('--dy', (Math.sin(ang) * dist + 280).toFixed(0) + 'px');
      p.style.setProperty('--rot', (Math.random() * 900 - 450).toFixed(0) + 'deg');
      p.style.animationDelay = (Math.random() * 0.08).toFixed(2) + 's';
      layer.appendChild(p);
      (function (el) {
        setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 1900);
      })(p);
    }
  }

  function floatPoints(text, x, y) {
    var el = $('score-float');
    el.textContent = text;
    el.style.left = x.toFixed(0) + 'px';
    el.style.top = y.toFixed(0) + 'px';
    el.className = 'score-float';
    void el.offsetWidth;
    el.className = 'score-float go';
  }

  // ------------------------------------------------------------------ "Used on N systems!" counter
  function requestSystemsCount() {
    try {
      if (window.AndroidBridge && window.AndroidBridge.systemsCount) window.AndroidBridge.systemsCount();
    } catch (e) { log('systems count: ' + e); }
  }

  function setSystemsCount(n) {
    n = Number(n) || 0;
    if (n <= 0) return;
    var txt = 'Used on ' + n.toLocaleString('en-US') + ' ' + (n === 1 ? 'system' : 'systems') + '!';
    var a = $('splash-systems'), b = $('title-systems');
    if (a) a.textContent = txt;
    if (b) b.textContent = txt;
  }

  // ------------------------------------------------------------------ self-update from GitHub
  var UPD = { available: false, versionCode: 0, versionName: '', current: 0, canRetry: false, wasOn: null };

  function checkForUpdate() {
    try {
      if (window.AndroidBridge && window.AndroidBridge.checkForUpdate) window.AndroidBridge.checkForUpdate();
    } catch (e) { log('update check: ' + e); }
  }

  function versionLabel() {
    return 'VERSION ' + (UPD.versionName || UPD.versionCode) + '  \u2022  YOU HAVE ' + UPD.current;
  }

  function updShow(status, frac, hint, retry) {
    $('upd-ver').textContent = versionLabel();
    $('upd-status').textContent = status || '';
    var f = $('upd-fill');
    if (frac < 0) { f.classList.add('indet'); f.style.width = ''; }
    else { f.classList.remove('indet'); f.style.width = Math.max(0, Math.min(100, frac)) + '%'; }
    $('upd-hint').textContent = hint || '';
    UPD.canRetry = !!retry;
  }

  function startUpdateDownload() {
    UPD.canRetry = false;
    updShow('Starting download from GitHub...', 0, 'Trivial Matters updates itself, then restarts.', false);
    try {
      if (!window.AndroidBridge || !window.AndroidBridge.downloadUpdate) throw new Error('Updater is not available on this device.');
      window.AndroidBridge.downloadUpdate(String(UPD.versionCode));
    } catch (e) {
      updShow('Update failed: ' + (e && e.message ? e.message : e), 0, 'Press OK to try again  \u2022  BACK to skip for now', true);
    }
  }

  function stopGameForUpdate() {
    clearTimers();
    cancelAnimationFrame(S.raf);
    S.live = false;
    S.answered = false;
    S.current = null;
  }

  function onUpdateEvent(ev) {
    try { if (typeof ev === 'string') ev = JSON.parse(ev); } catch (e) { return; }
    if (!ev || !ev.type) return;
    var onUpd = S.screen === 'update';
    switch (ev.type) {
      case 'available':
        if (UPD.available) return;
        UPD.available = true;
        UPD.versionCode = ev.versionCode;
        UPD.versionName = ev.versionName || '';
        UPD.current = ev.current || 0;
        log('update available: ' + ev.current + ' -> ' + ev.versionCode + ' (' + ev.versionName + ')');
        stopGameForUpdate();
        showScreen('update');
        Sound.play('select');
        startUpdateDownload();
        break;
      case 'uptodate':
        log('up to date (versionCode ' + ev.current + ')');
        break;
      case 'permission':
        if (!onUpd) return;
        if (ev.message === 'overlay') updShow('Turn on "Allow display over other apps" for Trivial Matters, then press BACK.', 0, 'This lets the game come back to the screen by itself after the update.', false);
        else updShow('Allow installs from Trivial Matters in Settings, then press BACK.', 0, 'The download starts by itself when you come back.', false);
        break;
      case 'progress':
        if (!onUpd) return;
        if (typeof ev.percent === 'number' && ev.percent >= 0) updShow('Downloading ' + ev.percent + '%', ev.percent, 'Trivial Matters updates itself, then restarts.', false);
        else updShow('Downloading...', -1, 'Trivial Matters updates itself, then restarts.', false);
        break;
      case 'verifying':
        if (onUpd) updShow('Checking the download...', 100, '', false);
        break;
      case 'installing':
        if (onUpd) updShow('INSTALLING - choose Install on the next screen', 100, 'The game restarts by itself when the install is done.', false);
        break;
      case 'install_failed':
        if (onUpd) updShow('Update not installed: ' + (ev.message || ''), 0, 'Press OK to try again  \u2022  BACK to skip for now', true);
        break;
      case 'error':
        if (onUpd) updShow(ev.message || 'Update failed', 0, 'Press OK to try again  \u2022  BACK to skip for now', true);
        else log('update error: ' + (ev.message || ''));
        break;
      default:
        break;
    }
  }

  // ------------------------------------------------------------------ input routing
  function onQuizKey(k) {
    if (k === 'ok' || k === 'back') { openPause(); return; }
    if (S.answered || !S.live) return;
    if (k === 'up' || k === 'down' || k === 'left' || k === 'right') answer(k);
  }

  function onKey(k) {
    Sound.unlock();
    if (S.paused) { onPauseKey(k); return; }
    switch (S.screen) {
      case 'loading':
        return;
      case 'title':
        if (k === 'ok') { Sound.play('select'); showPlayers(); }
        else if (k === 'back') exitApp();
        return;
      case 'players':
        if (k === 'left') { if (S.players > 1) { S.players--; setPlayersFocus(); Sound.play('move'); } }
        else if (k === 'right') { if (S.players < MAX_PLAYERS) { S.players++; setPlayersFocus(); Sound.play('move'); } }
        else if (k === 'ok') { Sound.play('select'); showCategories(); }
        else if (k === 'back') { Sound.play('back'); updateTitleDate(); showScreen('title'); }
        return;
      case 'category':
        if (k === 'back') { Sound.play('back'); showPlayers(); }
        else if (k === 'ok') { Sound.play('select'); chooseCategory(S.catFocus); }
        else if (k === 'up' || k === 'down' || k === 'left' || k === 'right') moveCatFocus(k);
        return;
      case 'quiz':
        onQuizKey(k);
        return;
      case 'summary':
        if (k === 'ok' || k === 'back') { Sound.play('select'); nextPlayer(); }
        return;
      case 'final':
        if (k === 'ok') { Sound.play('select'); updateTitleDate(); showScreen('title'); checkForUpdate(); }
        return;
      case 'update':
        if (k === 'ok' && UPD.canRetry) { Sound.play('select'); startUpdateDownload(); }
        else if (k === 'back' && UPD.canRetry) { Sound.play('back'); UPD.available = false; updateTitleDate(); showScreen('title'); }
        return;
      case 'error':
        if (k === 'ok') { Sound.play('select'); var r = S.retry; S.retry = null; (r || boot)(); }
        else if (k === 'back' && S.categories.length) { updateTitleDate(); showScreen('title'); }
        return;
      default:
        return;
    }
  }

  // ------------------------------------------------------------------ boot
  function boot() {
    showScreen('loading');
    setLoad('Contacting GitHub for categories...', 0.08);
    requestSystemsCount();
    loadCategories().then(function (d) {
      S.categories = d.categories;
      buildCategoryGrid();
      updateTitleDate();
      showScreen('title');
      log('ready: ' + S.categories.length + ' categories, day ' + dayOfYear());
      checkForUpdate();
    }).catch(function (err) {
      showError('Could not load the question bank from GitHub.', err);
    });
  }

  function init() {
    fit();
    window.addEventListener('resize', fit);
    buildPlayerTiles();
    boot();
  }

  window.TM = {
    key: function (k) { try { onKey(k); } catch (e) { log('key error: ' + (e && e.stack ? e.stack : e)); } },
    onUpdateEvent: onUpdateEvent,
    onSystemsCount: setSystemsCount,
    unlockAudio: function () { Sound.unlock(); },
    audioState: function () { return Sound.state(); },
    _debug: { state: S, buildQuestions: buildQuestions, dayOfYear: dayOfYear, answer: answer, openPause: openPause, onKey: onKey }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
