(function () {
  'use strict';

  var OGG_WASM_URL = '/vendor/wasm-media-encoders/ogg.wasm';
  var IDENTITY_URL = '/cdn-cgi/access/get-identity';
  var PACK_CACHE_KEY = 'collegedebt_audio_pack_cache';
  var PACK_CACHE_TTL_MS = 15 * 60 * 1000;
  var cachedOggEncoderPromise = null;
  var activeDropdownClose = null;
  var dropdownGlobalBound = false;

  function readPackCache() {
    try {
      var raw = localStorage.getItem(PACK_CACHE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.ts !== 'number' || !parsed.packStatus) return null;
      var age = Date.now() - parsed.ts;
      if (age < 0 || age >= PACK_CACHE_TTL_MS) return null;
      return parsed;
    } catch (e) {
      return null;
    }
  }

  function writePackCache(data) {
    if (!data || !data.packStatus) return;
    try {
      var existing = readPackCache() || {};
      localStorage.setItem(
        PACK_CACHE_KEY,
        JSON.stringify({
          packStatus: data.packStatus,
          limits: data.limits || existing.limits || null,
          ts: Date.now()
        })
      );
    } catch (e) {}
  }

  function formatBytes(bytes) {
    var n = Number(bytes) || 0;
    if (n >= 1024 * 1024) {
      return (n / (1024 * 1024)).toFixed(1) + ' MB';
    }
    if (n >= 1024) {
      return Math.round(n / 1024) + ' KB';
    }
    return n + ' B';
  }

  function formatDuration(sec) {
    var totalMs = Math.max(0, Math.round((Number(sec) || 0) * 1000));
    var mins = Math.floor(totalMs / 60000);
    var remMs = totalMs - mins * 60000;
    var whole = Math.floor(remMs / 1000);
    var ms = remMs - whole * 1000;
    var msStr = ms < 10 ? '00' + ms : ms < 100 ? '0' + ms : String(ms);
    return mins + ':' + (whole < 10 ? '0' : '') + whole + '.' + msStr;
  }

  function showBanner(el, kind, text) {
    if (!el) return;
    el.className = 'pt-banner' + (kind ? ' is-' + kind : '');
    el.textContent = text;
    el.hidden = !text;
  }

  function renderPackBanner(bannerEl, packStatus) {
    if (!bannerEl || !packStatus) return;
    var limitBytes = Number(packStatus.limitBytes) || 262144000;
    var releaseBytes = Number(packStatus.releaseZipBytes) || 0;
    var sourceBytes = Number(packStatus.sourceAudioBytes) || 0;
    var usedBytes = Math.max(releaseBytes, sourceBytes);
    var pct = Math.min(100, Math.round((usedBytes / limitBytes) * 1000) / 10);
    var exceeds = Boolean(packStatus.exceedsServerLimit);

    bannerEl.className = 'au-pack-banner' + (exceeds ? ' is-warning' : '');
    bannerEl.hidden = false;
    bannerEl.innerHTML = '';

    var info = document.createElement('div');
    info.className = 'au-pack-banner-info';

    var title = document.createElement('p');
    title.className = 'au-pack-banner-title';
    title.textContent = exceeds
      ? 'Manual Audio Pack Download Required (' + formatBytes(usedBytes) + ' / ' + formatBytes(limitBytes) + ')'
      : 'Audio Pack Size: ' + formatBytes(usedBytes) + ' / ' + formatBytes(limitBytes) + ' (' + pct + '%)';

    var desc = document.createElement('p');
    desc.className = 'au-pack-banner-desc';
    desc.textContent = exceeds
      ? 'The server audio pack has reached the automatic push cap (' +
        formatBytes(limitBytes) +
        '). Uploads still work, but members must download and enable the latest audio pack manually.'
      : 'Audio files are stored in College-Debt/audio-pack and automatically pushed to Java clients while under ' +
        formatBytes(limitBytes) +
        '.';

    var meter = document.createElement('div');
    meter.className = 'au-pack-meter';
    var fill = document.createElement('div');
    fill.className = 'au-pack-meter-fill';
    fill.style.width = pct + '%';
    meter.appendChild(fill);

    info.appendChild(title);
    info.appendChild(desc);
    info.appendChild(meter);
    bannerEl.appendChild(info);

    if (packStatus.downloadUrl) {
      var dlLink = document.createElement('a');
      dlLink.href = packStatus.downloadUrl;
      dlLink.className = exceeds ? 'pt-btn pt-btn-primary' : 'pt-btn';
      dlLink.textContent = exceeds ? 'Download Audio Pack (.zip)' : 'Latest Audio Pack (.zip)';
      bannerEl.appendChild(dlLink);
    }
  }

  async function checkIdentity(calloutEl, fallbackReturnPath) {
    var state = {
      authenticated: false,
      offline: false,
      email: '',
      name: '',
      isAdmin: false
    };

    try {
      var idRes = await fetch(IDENTITY_URL, { credentials: 'same-origin' });
      if (idRes.ok) {
        var idJson = await idRes.json();
        if (idJson && typeof idJson === 'object') {
          state.email = String(idJson.email || '').trim().toLowerCase();
          state.name = String(idJson.name || '').trim();
        }
      }
    } catch (e) {}

    var unauthorized = false;
    try {
      var sessRes = await fetch('/api/session', { credentials: 'same-origin', redirect: 'manual' });
      if (sessRes.type === 'opaqueredirect' || sessRes.status === 401 || sessRes.status === 403) {
        state.authenticated = false;
        unauthorized = true;
        if (window.__cdNet && typeof window.__cdNet.clearAllAuth === 'function') {
          window.__cdNet.clearAllAuth();
        }
      } else if (sessRes.ok) {
        var sess = await sessRes.json();
        if (sess && sess.authenticated && sess.viewer) {
          state.authenticated = true;
          state.email = (sess.viewer.email || state.email || '').toLowerCase();
          state.name = state.name || sess.viewer.name || '';
          state.isAdmin = Boolean(sess.viewer.isAdmin);
        }
      }
    } catch (e) {}

    if (!state.authenticated && !unauthorized) {
      try {
        var snapRaw = localStorage.getItem('collegedebt_auth_snapshot');
        if (snapRaw) {
          var snap = JSON.parse(snapRaw);
          if (snap && snap.authenticated && typeof snap.ts === 'number' && (Date.now() - snap.ts) < 604800000) {
            state.authenticated = true;
            state.offline = true;
            state.email = snap.email || state.email;
            state.name = state.name || snap.name || snap.email || '';
            state.isAdmin = Boolean(snap.isAdmin);
          }
        }
      } catch (e) {}
    }

    if (calloutEl) {
      if (!state.authenticated) {
        var next = encodeURIComponent(window.location.pathname || fallbackReturnPath || '/account/');
        calloutEl.innerHTML = '';
        var msg = document.createElement('span');
        msg.textContent = 'Sign in with your College Debt Microsoft account to publish or manage custom audio. ';
        var link = document.createElement('a');
        link.href = '/api/login?next=' + next;
        link.className = 'pt-btn pt-btn-primary';
        link.style.marginLeft = '0.5rem';
        link.textContent = 'Sign in';
        calloutEl.appendChild(msg);
        calloutEl.appendChild(link);
        calloutEl.hidden = false;
      } else {
        calloutEl.hidden = true;
      }
    }

    return state;
  }

  function initTabs(tabBtns, panels, onTabActivate) {
    function activate(idx) {
      tabBtns.forEach(function (btn, i) {
        var active = i === idx;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
        btn.setAttribute('tabindex', active ? '0' : '-1');
        if (panels[i]) panels[i].hidden = !active;
      });
      if (typeof onTabActivate === 'function') {
        onTabActivate(idx);
      }
    }

    tabBtns.forEach(function (btn, idx) {
      btn.addEventListener('click', function () {
        activate(idx);
      });
      btn.addEventListener('keydown', function (e) {
        var nextIdx = null;
        if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabBtns.length;
        else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabBtns.length) % tabBtns.length;
        else if (e.key === 'Home') nextIdx = 0;
        else if (e.key === 'End') nextIdx = tabBtns.length - 1;
        if (nextIdx !== null) {
          e.preventDefault();
          activate(nextIdx);
          tabBtns[nextIdx].focus();
        }
      });
    });

    return { activate: activate };
  }

  /* --- Site-Themed Custom Dropdown (.pt-dropdown from paintings.js) --- */
  function ensureDropdownGlobalListeners() {
    if (dropdownGlobalBound) return;
    dropdownGlobalBound = true;
    document.addEventListener('click', function (e) {
      if (activeDropdownClose && !(e.target && e.target.closest && e.target.closest('.pt-dropdown.is-open'))) {
        activeDropdownClose(false);
      }
    });
  }

  function createDropdown(opts) {
    ensureDropdownGlobalListeners();

    var root = document.createElement('div');
    root.className = 'pt-dropdown';

    var menuId = opts.id + '-menu';
    var trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.id = opts.id;
    trigger.className = 'pt-dropdown-trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', menuId);
    if (opts.labelId) {
      trigger.setAttribute('aria-labelledby', opts.labelId + ' ' + opts.id);
    }

    var labelSpan = document.createElement('span');
    labelSpan.className = 'pt-dropdown-label';
    trigger.appendChild(labelSpan);

    var chevron = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    chevron.setAttribute('class', 'pt-dropdown-chevron');
    chevron.setAttribute('width', '16');
    chevron.setAttribute('height', '16');
    chevron.setAttribute('viewBox', '0 0 24 24');
    chevron.setAttribute('fill', 'none');
    chevron.setAttribute('stroke', 'currentColor');
    chevron.setAttribute('stroke-width', '2.4');
    chevron.setAttribute('stroke-linecap', 'round');
    chevron.setAttribute('stroke-linejoin', 'round');
    chevron.setAttribute('aria-hidden', 'true');
    var chevPoly = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    chevPoly.setAttribute('points', '6 9 12 15 18 9');
    chevron.appendChild(chevPoly);
    trigger.appendChild(chevron);

    var menu = document.createElement('ul');
    menu.id = menuId;
    menu.className = 'pt-dropdown-menu';
    menu.setAttribute('role', 'listbox');
    if (opts.labelId) {
      menu.setAttribute('aria-labelledby', opts.labelId);
    }
    menu.tabIndex = -1;
    menu.hidden = true;

    root.appendChild(trigger);
    root.appendChild(menu);

    var currentOptions = [];
    var currentValue = '';
    var activeIndex = -1;
    var optionEls = [];

    function syncTriggerLabel() {
      var found = currentOptions.find(function (o) { return o.value === currentValue; }) || currentOptions[0];
      labelSpan.textContent = found ? found.label : '';
    }

    function setActiveIndex(idx) {
      if (!optionEls.length) {
        activeIndex = -1;
        return;
      }
      var nextIdx = Math.max(0, Math.min(optionEls.length - 1, idx));
      activeIndex = nextIdx;
      optionEls.forEach(function (li, i) {
        li.classList.toggle('is-active', i === nextIdx);
      });
      var target = optionEls[nextIdx];
      if (target && typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ block: 'nearest' });
      }
    }

    function closeMenu(restoreFocus) {
      if (!root.classList.contains('is-open')) return;
      root.classList.remove('is-open');
      trigger.setAttribute('aria-expanded', 'false');
      menu.hidden = true;
      optionEls.forEach(function (li) { li.classList.remove('is-active'); });
      if (activeDropdownClose === closeMenu) {
        activeDropdownClose = null;
      }
      if (restoreFocus) {
        trigger.focus();
      }
    }

    function openMenu(focusMenu) {
      if (activeDropdownClose && activeDropdownClose !== closeMenu) {
        activeDropdownClose(false);
      }
      root.classList.add('is-open');
      trigger.setAttribute('aria-expanded', 'true');
      menu.hidden = false;
      activeDropdownClose = closeMenu;
      if (focusMenu) {
        var selIdx = currentOptions.findIndex(function (o) { return o.value === currentValue; });
        setActiveIndex(selIdx >= 0 ? selIdx : 0);
        menu.focus({ preventScroll: true });
      } else {
        activeIndex = -1;
        optionEls.forEach(function (li) { li.classList.remove('is-active'); });
      }
    }

    function selectValue(nextVal, triggerChange, restoreFocus) {
      currentValue = String(nextVal);
      optionEls.forEach(function (li, i) {
        var matched = currentOptions[i] && currentOptions[i].value === currentValue;
        li.classList.toggle('is-selected', matched);
        li.setAttribute('aria-selected', matched ? 'true' : 'false');
      });
      syncTriggerLabel();
      closeMenu(restoreFocus);
      if (triggerChange && typeof opts.onChange === 'function') {
        opts.onChange(currentValue);
      }
    }

    function renderOptions(newOpts, nextVal) {
      currentOptions = Array.isArray(newOpts)
        ? newOpts.map(function (o) { return { value: String(o.value), label: String(o.label) }; })
        : [];
      if (nextVal !== undefined && nextVal !== null) {
        currentValue = String(nextVal);
      } else if (currentOptions.length && !currentOptions.some(function (o) { return o.value === currentValue; })) {
        currentValue = currentOptions[0].value;
      }

      menu.innerHTML = '';
      optionEls = [];
      currentOptions.forEach(function (o) {
        var li = document.createElement('li');
        li.className = 'pt-dropdown-option' + (o.value === currentValue ? ' is-selected' : '');
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', o.value === currentValue ? 'true' : 'false');
        li.setAttribute('data-value', o.value);

        var textSpan = document.createElement('span');
        textSpan.className = 'pt-dropdown-option-text';
        textSpan.textContent = o.label;

        var check = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        check.setAttribute('class', 'pt-dropdown-option-check');
        check.setAttribute('width', '14');
        check.setAttribute('height', '14');
        check.setAttribute('viewBox', '0 0 24 24');
        check.setAttribute('fill', 'none');
        check.setAttribute('stroke', 'currentColor');
        check.setAttribute('stroke-width', '2.5');
        check.setAttribute('stroke-linecap', 'round');
        check.setAttribute('stroke-linejoin', 'round');
        check.setAttribute('aria-hidden', 'true');
        var poly = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
        poly.setAttribute('points', '20 6 9 17 4 12');
        check.appendChild(poly);

        li.appendChild(textSpan);
        li.appendChild(check);
        li.addEventListener('click', function (e) {
          e.stopPropagation();
          selectValue(o.value, true, false);
        });
        menu.appendChild(li);
        optionEls.push(li);
      });
      syncTriggerLabel();
    }

    trigger.addEventListener('click', function (e) {
      e.stopPropagation();
      if (root.classList.contains('is-open')) {
        closeMenu(false);
      } else {
        openMenu(false);
      }
    });

    trigger.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        openMenu(true);
      } else if (e.key === 'Escape' && root.classList.contains('is-open')) {
        e.preventDefault();
        closeMenu(true);
      }
    });

    menu.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeMenu(true);
      } else if (e.key === 'Tab') {
        closeMenu(false);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex(activeIndex + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex(activeIndex - 1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        setActiveIndex(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setActiveIndex(optionEls.length - 1);
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (activeIndex >= 0 && currentOptions[activeIndex]) {
          selectValue(currentOptions[activeIndex].value, true, true);
        }
      }
    });

    renderOptions(opts.options || [], opts.value);

    return {
      el: root,
      trigger: trigger,
      menu: menu,
      getValue: function () { return currentValue; },
      setValue: function (val) { selectValue(val, false, false); },
      setOptions: renderOptions
    };
  }

  /* --- Site-Themed Increment/Decrement Stepper (.pt-stepper from paintings.js) --- */
  function createStepper(opts) {
    var min = typeof opts.min === 'number' ? opts.min : 0;
    var max = typeof opts.max === 'number' ? opts.max : 100;
    var step = typeof opts.step === 'number' && opts.step > 0 ? opts.step : 1;
    var decimals = typeof opts.decimals === 'number' ? opts.decimals : 0;
    var suffix = opts.suffix || '';
    var editable = Boolean(opts.editable);
    var value = typeof opts.value === 'number' ? opts.value : min;

    function clampAndRound(raw) {
      var n = Number(raw);
      if (!Number.isFinite(n)) n = value;
      n = Math.max(min, Math.min(max, n));
      var factor = Math.pow(10, decimals);
      return Math.round(n * factor) / factor;
    }

    var box = document.createElement('div');
    box.className = 'pt-stepper' + (opts.fullWidth ? ' au-stepper-full' : '') + (opts.wide ? ' au-stepper-wide' : '');
    box.setAttribute('role', 'group');
    if (opts.labelId) {
      box.setAttribute('aria-labelledby', opts.labelId);
    } else if (opts.label) {
      box.setAttribute('aria-label', opts.label);
    }

    var decBtn = document.createElement('button');
    decBtn.type = 'button';
    decBtn.className = 'pt-stepper-btn';
    decBtn.textContent = '\u2212';
    decBtn.setAttribute('aria-label', 'Decrease ' + (opts.label || 'value').toLowerCase());

    var valDisplay;
    if (editable) {
      valDisplay = document.createElement('input');
      valDisplay.type = 'number';
      valDisplay.className = 'au-stepper-input';
      valDisplay.min = String(min);
      valDisplay.max = String(max);
      valDisplay.step = String(opts.inputStep || step);
      if (opts.inputId) valDisplay.id = opts.inputId;
      if (opts.labelId) valDisplay.setAttribute('aria-labelledby', opts.labelId);
      else if (opts.label) valDisplay.setAttribute('aria-label', opts.label);
    } else {
      valDisplay = document.createElement('span');
      valDisplay.className = 'pt-stepper-val';
      if (opts.inputId) valDisplay.id = opts.inputId;
    }

    var incBtn = document.createElement('button');
    incBtn.type = 'button';
    incBtn.className = 'pt-stepper-btn';
    incBtn.textContent = '+';
    incBtn.setAttribute('aria-label', 'Increase ' + (opts.label || 'value').toLowerCase());

    function renderValue(updateText) {
      var formatted = decimals > 0 ? value.toFixed(decimals) : String(value);
      if (editable) {
        if (updateText !== false && document.activeElement !== valDisplay) {
          valDisplay.value = formatted;
        }
      } else {
        valDisplay.textContent = formatted + suffix;
      }
      decBtn.disabled = value <= min + 1e-6;
      incBtn.disabled = value >= max - 1e-6;
    }

    function setValue(next, fireChange, updateText) {
      value = clampAndRound(next);
      renderValue(updateText);
      if (fireChange && typeof opts.onChange === 'function') {
        opts.onChange(value);
      }
    }

    decBtn.addEventListener('click', function () {
      setValue(value - step, true, true);
    });
    incBtn.addEventListener('click', function () {
      setValue(value + step, true, true);
    });

    if (editable) {
      valDisplay.addEventListener('input', function () {
        var parsed = parseFloat(valDisplay.value);
        if (Number.isFinite(parsed)) {
          value = clampAndRound(parsed);
          decBtn.disabled = value <= min + 1e-6;
          incBtn.disabled = value >= max - 1e-6;
          if (typeof opts.onChange === 'function') {
            opts.onChange(value);
          }
        }
      });
      valDisplay.addEventListener('change', function () {
        var parsed = parseFloat(valDisplay.value);
        if (Number.isFinite(parsed)) {
          value = clampAndRound(parsed);
        }
        valDisplay.value = decimals > 0 ? value.toFixed(decimals) : String(value);
        decBtn.disabled = value <= min + 1e-6;
        incBtn.disabled = value >= max - 1e-6;
        if (typeof opts.onChange === 'function') {
          opts.onChange(value);
        }
      });
    }

    box.appendChild(decBtn);
    box.appendChild(valDisplay);
    box.appendChild(incBtn);
    value = clampAndRound(value);
    renderValue(true);

    return {
      el: box,
      getValue: function () { return value; },
      setValue: function (next) { setValue(next, false, true); },
      setBounds: function (nextMin, nextMax) {
        if (typeof nextMin === 'number') min = nextMin;
        if (typeof nextMax === 'number') max = nextMax;
        if (editable) {
          valDisplay.min = String(min);
          valDisplay.max = String(max);
        }
        value = clampAndRound(value);
        renderValue(true);
      }
    };
  }

  async function getOggEncoder() {
    if (!window.WasmMediaEncoder || typeof window.WasmMediaEncoder.createEncoder !== 'function') {
      throw new Error('Ogg Vorbis encoder library failed to load.');
    }
    if (!cachedOggEncoderPromise) {
      cachedOggEncoderPromise = window.WasmMediaEncoder.createEncoder('audio/ogg', OGG_WASM_URL).catch(function (err) {
        cachedOggEncoderPromise = null;
        throw err;
      });
    }
    return cachedOggEncoderPromise;
  }

  function computePeaks(audioBuffer, numBuckets) {
    var ch0 = audioBuffer.getChannelData(0);
    var ch1 = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : null;
    var step = Math.max(1, Math.floor(ch0.length / numBuckets));
    var peaks = new Float32Array(numBuckets);
    for (var i = 0; i < numBuckets; i++) {
      var start = i * step;
      var end = Math.min(ch0.length, start + step);
      var peak = 0;
      for (var j = start; j < end; j++) {
        var s = Math.abs(ch0[j]);
        if (ch1) s = Math.max(s, Math.abs(ch1[j]));
        if (s > peak) peak = s;
      }
      peaks[i] = peak;
    }
    return peaks;
  }

  function computeBufferPeak(audioBuffer, startSec, endSec) {
    var sr = audioBuffer.sampleRate;
    var sIdx = Math.max(0, Math.floor(startSec * sr));
    var eIdx = Math.min(audioBuffer.length, Math.ceil(endSec * sr));
    var peak = 0;
    for (var ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
      var data = audioBuffer.getChannelData(ch);
      for (var i = sIdx; i < eIdx; i++) {
        var v = Math.abs(data[i]);
        if (v > peak) peak = v;
      }
    }
    return peak;
  }

  function yieldFrame() {
    return new Promise(function (resolve) {
      setTimeout(resolve, 0);
    });
  }

  function createEditor(opts) {
    var canvas = opts.canvas;
    var seekRail = opts.seekRail;
    var seekPin = opts.seekPin;
    var seekLine = opts.seekLine;
    var startMount = opts.startMount;
    var endMount = opts.endMount;
    var volumeSlider = opts.volumeSlider;
    var volumeValEl = opts.volumeValEl;
    var normalizeCheck = opts.normalizeCheck;
    var fadeCheck = opts.fadeCheck;
    var monoCheck = opts.monoCheck;
    var stepBackBtn = opts.stepBackBtn;
    var rewindBtn = opts.rewindBtn;
    var playBtn = opts.playBtn;
    var forwardBtn = opts.forwardBtn;
    var repeatBtn = opts.repeatBtn;
    var readoutEl = opts.readoutEl;
    var onChange = typeof opts.onChange === 'function' ? opts.onChange : function () {};

    var state = {
      maxSeconds: Number(opts.maxSeconds) || 360,
      maxBytes: Number(opts.maxBytes) || 10 * 1024 * 1024,
      trimStep: typeof opts.trimStep === 'number' ? opts.trimStep : 1.0,
      seekStep: typeof opts.seekStep === 'number' ? opts.seekStep : 5.0,
      forceMono: Boolean(opts.forceMono),
      vbrQuality: typeof opts.vbrQuality === 'number' ? opts.vbrQuality : 3.0,
      fileName: '',
      objectUrl: '',
      audioEl: null,
      audioBuffer: null,
      fullPeak: 1,
      peaks: null,
      peakCount: 0,
      startSec: 0,
      endSec: 0,
      gainDb: 0,
      normalize: true,
      fadeEdges: true,
      mono: true,
      playing: false,
      paused: false,
      repeat: false,
      pauseSec: 0,
      playGeneration: 0,
      audioCtx: null,
      mediaSource: null,
      gainNode: null,
      limiterNode: null,
      rafId: null,
      dragging: null,
      pendingSeekFlush: false,
      mediaTitle: '',
      mediaArtist: '',
      mediaAlbum: typeof opts.mediaAlbum === 'string' && opts.mediaAlbum ? opts.mediaAlbum : 'College Debt SMP',
      lastMediaPosSyncMs: 0
    };

    var startStepper = null;
    var endStepper = null;

    function ensureAudioCtx() {
      var AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) {
        throw new Error('Your browser does not support Web Audio.');
      }
      if (!state.audioCtx || state.audioCtx.state === 'closed') {
        state.audioCtx = new AudioCtx();
      }
      return state.audioCtx;
    }

    function teardownMediaElement() {
      if (state.rafId) {
        cancelAnimationFrame(state.rafId);
        state.rafId = null;
      }
      if (state.audioEl) {
        try {
          state.audioEl.onended = null;
          state.audioEl.pause();
          state.audioEl.removeAttribute('src');
          state.audioEl.load();
        } catch (e) {}
        state.audioEl = null;
      }
      if (state.mediaSource) {
        try { state.mediaSource.disconnect(); } catch (e) {}
        state.mediaSource = null;
      }
      if (state.gainNode) {
        try { state.gainNode.disconnect(); } catch (e) {}
        state.gainNode = null;
      }
      if (state.limiterNode) {
        try { state.limiterNode.disconnect(); } catch (e) {}
        state.limiterNode = null;
      }
      if (state.objectUrl) {
        try { URL.revokeObjectURL(state.objectUrl); } catch (e) {}
        state.objectUrl = '';
      }
    }

    function getPreviewGainLinear() {
      var userGain = Math.pow(10, state.gainDb / 20);
      if (!state.normalize || !state.audioBuffer) return userGain;
      var peak = computeBufferPeak(state.audioBuffer, state.startSec, state.endSec);
      if (peak <= 0.0001) return userGain;
      return (0.891 / peak) * userGain;
    }

    // Visual waveform scaling stays constant when trimming Start/End (only responds to Volume / Normalize toggle)
    function getVisualWaveformScale() {
      var userGain = Math.pow(10, state.gainDb / 20);
      if (!state.normalize || !state.audioBuffer) return userGain;
      var basePeak = state.fullPeak > 0.0001 ? state.fullPeak : 1;
      return (0.891 / basePeak) * userGain;
    }

    function syncLiveGain() {
      if (state.gainNode && state.audioCtx && state.playing && state.dragging !== 'playhead') {
        state.gainNode.gain.setValueAtTime(getPreviewGainLinear(), state.audioCtx.currentTime);
      }
    }

    function muteLiveGain() {
      if (state.gainNode && state.audioCtx) {
        var now = state.audioCtx.currentTime;
        state.gainNode.gain.cancelScheduledValues(now);
        state.gainNode.gain.setValueAtTime(0, now);
      }
    }

    function fadeInLiveGain(afterSeek) {
      if (!state.gainNode || !state.audioCtx) return;
      var now = state.audioCtx.currentTime;
      var target = getPreviewGainLinear();
      state.gainNode.gain.cancelScheduledValues(now);
      state.gainNode.gain.setValueAtTime(0, now);
      if (afterSeek) {
        // Hold 0 across the first CoreAudio/AVFoundation render quantum after seeked so old-location tail frames never leak on Safari
        state.gainNode.gain.setValueAtTime(0, now + 0.025);
        state.gainNode.gain.linearRampToValueAtTime(target, now + 0.037);
      } else {
        state.gainNode.gain.linearRampToValueAtTime(target, now + 0.008);
      }
    }

    function waitForAudioSeekReady(el, targetSec, gen) {
      return new Promise(function (resolve) {
        if (!el) {
          resolve(false);
          return;
        }
        var diff = Math.abs(Number(el.currentTime) - targetSec);
        var needSeek = diff > 0.005;
        if (!needSeek && !el.seeking) {
          resolve(false);
          return;
        }
        var done = false;
        var timer = null;
        function finish() {
          if (done) return;
          done = true;
          clearTimeout(timer);
          el.removeEventListener('seeked', finish);
          el.removeEventListener('error', finish);
          resolve(true);
        }
        el.addEventListener('seeked', finish);
        el.addEventListener('error', finish);
        if (needSeek) {
          try {
            el.currentTime = targetSec;
          } catch (e) {
            finish();
            return;
          }
        }
        if (gen !== state.playGeneration) {
          finish();
          return;
        }
        timer = setTimeout(finish, el.seeking ? 350 : 40);
      });
    }

    function getAbsolutePlayheadSec() {
      if (state.dragging === 'playhead') {
        return Math.max(state.startSec, Math.min(state.endSec, state.pauseSec));
      }
      if (state.playing && state.audioEl && Number.isFinite(state.audioEl.currentTime)) {
        return Math.max(state.startSec, Math.min(state.endSec, Number(state.audioEl.currentTime)));
      }
      return Math.max(state.startSec, Math.min(state.endSec, state.pauseSec));
    }

    function syncMediaSessionMetadata() {
      if (!state.audioBuffer) {
        setSystemMediaMetadata(null);
        return;
      }
      setSystemMediaMetadata({
        title: (state.mediaTitle || state.fileName || 'Untitled Track').trim(),
        artist: (state.mediaArtist || '').trim() || 'College Debt SMP',
        album: state.mediaAlbum || 'College Debt SMP'
      });
    }

    function syncMediaSession(forcePosition) {
      if (typeof navigator === 'undefined' || !navigator.mediaSession) return;
      var ms = navigator.mediaSession;
      if (!state.audioBuffer) {
        try { ms.playbackState = 'none'; } catch (e) {}
        if (typeof ms.setPositionState === 'function') {
          try { ms.setPositionState(); } catch (e) {}
        }
        return;
      }
      try {
        ms.playbackState = state.playing ? 'playing' : 'paused';
      } catch (e) {}

      if (typeof ms.setPositionState !== 'function') return;
      var nowMs = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
      if (!forcePosition && nowMs - state.lastMediaPosSyncMs < 950) return;
      state.lastMediaPosSyncMs = nowMs;

      var dur = Math.max(0.01, getTrimDuration());
      var rel = Math.max(0, Math.min(dur, getAbsolutePlayheadSec() - state.startSec));
      try {
        ms.setPositionState({
          duration: dur,
          playbackRate: 1,
          position: rel
        });
      } catch (e) {}
    }

    function bindMediaSessionHandlers() {
      if (typeof navigator === 'undefined' || !navigator.mediaSession || typeof navigator.mediaSession.setActionHandler !== 'function') {
        return;
      }
      var ms = navigator.mediaSession;
      function setHandler(action, fn) {
        try {
          ms.setActionHandler(action, fn);
        } catch (e) {}
      }
      setHandler('play', function () {
        if (!state.audioBuffer) return;
        if (!state.playing) {
          togglePlayPause().catch(function () {});
        }
      });
      setHandler('pause', function () {
        if (!state.audioBuffer) return;
        pausePlayback();
      });
      setHandler('stop', function () {
        if (!state.audioBuffer) return;
        stopPlayback();
      });
      setHandler('previoustrack', function () {
        if (!state.audioBuffer) return;
        stepBack();
      });
      setHandler('seekbackward', function (details) {
        if (!state.audioBuffer) return;
        var offset = details && typeof details.seekOffset === 'number' && details.seekOffset > 0 ? details.seekOffset : state.seekStep;
        seekBy(-offset);
      });
      setHandler('seekforward', function (details) {
        if (!state.audioBuffer) return;
        var offset = details && typeof details.seekOffset === 'number' && details.seekOffset > 0 ? details.seekOffset : state.seekStep;
        seekBy(offset);
      });
      setHandler('seekto', function (details) {
        if (!state.audioBuffer || !details || typeof details.seekTime !== 'number') return;
        var dur = getTrimDuration();
        var rel = Math.max(0, Math.min(dur, details.seekTime));
        seekTo(state.startSec + rel);
      });
    }

    function setMetadata(meta) {
      if (!meta || typeof meta !== 'object') return;
      if (typeof meta.title === 'string') state.mediaTitle = meta.title;
      if (typeof meta.artist === 'string') state.mediaArtist = meta.artist;
      if (typeof meta.album === 'string' && meta.album) state.mediaAlbum = meta.album;
      syncMediaSessionMetadata();
    }

    function syncTransportButtons() {
      if (playBtn) {
        playBtn.disabled = !state.audioBuffer;
        var label = state.playing ? 'Pause' : state.paused ? 'Resume' : 'Play';
        playBtn.setAttribute('aria-label', label);
        playBtn.title = label + ' (K)';
        playBtn.innerHTML = '<i class="fa-solid fa-' + (state.playing ? 'pause' : 'play') + '" aria-hidden="true"></i>';
      }
      if (stepBackBtn) {
        stepBackBtn.disabled = !state.audioBuffer;
      }
      if (rewindBtn) {
        rewindBtn.disabled = !state.audioBuffer;
      }
      if (forwardBtn) {
        forwardBtn.disabled = !state.audioBuffer;
      }
      if (repeatBtn) {
        repeatBtn.disabled = !state.audioBuffer;
        repeatBtn.classList.toggle('is-active', Boolean(state.repeat));
        repeatBtn.setAttribute('aria-pressed', state.repeat ? 'true' : 'false');
        repeatBtn.title = state.repeat ? 'Repeat: On (R)' : 'Repeat: Off (R)';
      }
    }

    function updateSeekPin() {
      if (seekRail) {
        seekRail.style.cursor = state.audioBuffer ? 'pointer' : 'default';
      }
      if (!state.audioBuffer) {
        if (seekPin) {
          seekPin.hidden = true;
          seekPin.setAttribute('aria-valuemin', '0');
          seekPin.setAttribute('aria-valuemax', '0');
          seekPin.setAttribute('aria-valuenow', '0');
          seekPin.setAttribute('aria-valuetext', formatDuration(0));
        }
        if (seekLine) seekLine.hidden = true;
        return;
      }
      var totalDur = state.audioBuffer.duration || 1;
      var playSec = getAbsolutePlayheadSec();
      var pct = Math.max(0, Math.min(100, (playSec / totalDur) * 100));
      var pctStr = pct.toFixed(4) + '%';
      var dur = getTrimDuration();
      var rel = Math.max(0, Math.min(dur, playSec - state.startSec));
      if (seekPin) {
        seekPin.hidden = false;
        seekPin.style.left = pctStr;
        seekPin.setAttribute('aria-valuemin', '0');
        seekPin.setAttribute('aria-valuemax', dur.toFixed(3));
        seekPin.setAttribute('aria-valuenow', rel.toFixed(3));
        seekPin.setAttribute('aria-valuetext', formatDuration(rel));
      }
      if (seekLine) {
        seekLine.hidden = false;
        seekLine.style.left = pctStr;
      }
    }

    function stepBack() {
      if (!state.audioBuffer) return;
      state.pauseSec = state.startSec;
      if (state.playing) {
        seekTo(state.startSec);
        return;
      }
      state.pendingSeekFlush = true;
      muteLiveGain();
      if (state.audioEl) {
        try {
          state.audioEl.currentTime = state.startSec;
        } catch (e) {}
      }
      state.paused = false;
      syncTransportButtons();
      updateTimeOnly();
      drawWaveform();
      syncMediaSession(true);
    }

    function toggleRepeat() {
      state.repeat = !state.repeat;
      syncTransportButtons();
    }

    function updateTimeOnly() {
      if (!readoutEl || !state.audioBuffer) return;
      var timeEl = readoutEl.querySelector('.au-time-pair');
      if (!timeEl) {
        updateReadout();
        return;
      }
      var dur = getTrimDuration();
      var rel = Math.max(0, Math.min(dur, getAbsolutePlayheadSec() - state.startSec));
      timeEl.textContent = formatDuration(rel) + ' / ' + formatDuration(dur);
    }

    function stopPlayback() {
      state.playGeneration++;
      if (state.rafId) {
        cancelAnimationFrame(state.rafId);
        state.rafId = null;
      }
      state.playing = false;
      state.paused = false;
      state.pauseSec = state.startSec;
      state.pendingSeekFlush = true;
      muteLiveGain();
      if (state.audioEl) {
        try {
          state.audioEl.pause();
          if (Math.abs(Number(state.audioEl.currentTime) - state.startSec) > 0.005) {
            state.audioEl.currentTime = state.startSec;
          }
        } catch (e) {}
      }
      syncTransportButtons();
      updateTimeOnly();
      drawWaveform();
      syncMediaSession(true);
    }

    function pausePlayback() {
      if (!state.playing) return;
      state.playGeneration++;
      if (state.rafId) {
        cancelAnimationFrame(state.rafId);
        state.rafId = null;
      }
      state.playing = false;
      state.paused = true;
      muteLiveGain();
      if (state.audioEl) {
        try {
          state.audioEl.pause();
        } catch (e) {}
      }
      var cur = state.audioEl && Number.isFinite(state.audioEl.currentTime) ? Number(state.audioEl.currentTime) : state.pauseSec;
      state.pauseSec = Math.min(state.endSec, Math.max(state.startSec, cur || state.startSec));
      syncTransportButtons();
      updateTimeOnly();
      drawWaveform();
      syncMediaSession(true);
    }

    function seekTo(targetSec, seekOpts) {
      if (!state.audioBuffer) return;
      var deferMediaSeek = Boolean(seekOpts && seekOpts.deferMediaSeek);
      var maxPos = Math.max(state.startSec, state.endSec - 0.05);
      var clamped = Math.max(state.startSec, Math.min(maxPos, Number(targetSec) || state.startSec));
      state.pauseSec = clamped;
      if (!state.playing) {
        state.paused = clamped > state.startSec + 0.02;
      }
      if (!deferMediaSeek && state.audioEl) {
        state.pendingSeekFlush = true;
        if (state.playing) {
          muteLiveGain();
        }
        try {
          state.audioEl.currentTime = clamped;
        } catch (e) {}
      }
      syncTransportButtons();
      updateTimeOnly();
      drawWaveform();
      syncMediaSession(true);
    }

    function seekBy(deltaSec) {
      if (!state.audioBuffer) return;
      seekTo(getAbsolutePlayheadSec() + deltaSec);
    }

    function getTrimDuration() {
      return Math.max(0, state.endSec - state.startSec);
    }

    function updateReadout() {
      if (startStepper) startStepper.setValue(state.startSec);
      if (endStepper) endStepper.setValue(state.endSec);
      if (volumeValEl) volumeValEl.textContent = (state.gainDb > 0 ? '+' : '') + state.gainDb.toFixed(1) + ' dB';
      if (!readoutEl) return;

      if (!state.audioBuffer) {
        readoutEl.innerHTML = '<span>No audio loaded</span><span>Max length: ' + formatDuration(state.maxSeconds) + '</span>';
        return;
      }
      var dur = getTrimDuration();
      var rel = Math.max(0, Math.min(dur, getAbsolutePlayheadSec() - state.startSec));
      var over = dur > state.maxSeconds + 0.05;
      readoutEl.innerHTML =
        '<span><span class="au-time-pair">' +
        formatDuration(rel) +
        ' / ' +
        formatDuration(dur) +
        '</span> (Source: ' +
        formatDuration(state.audioBuffer.duration) +
        ')</span>' +
        '<span class="' +
        (over ? 'is-over-limit' : '') +
        '">Max length: ' +
        formatDuration(state.maxSeconds) +
        '</span>';
    }

    function drawWaveform() {
      updateSeekPin();
      if (!canvas) return;
      var rect = canvas.getBoundingClientRect();
      var cssW = Math.max(280, Math.round(rect.width || canvas.clientWidth || 600));
      var cssH = 132;
      var dpr = Math.min(3, window.devicePixelRatio || 1);
      var targetW = Math.round(cssW * dpr);
      var targetH = Math.round(cssH * dpr);

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      if (state.audioBuffer) {
        var desiredBuckets = Math.max(120, Math.min(480, Math.floor(cssW / 3)));
        if (!state.peaks || state.peakCount !== desiredBuckets) {
          state.peaks = computePeaks(state.audioBuffer, desiredBuckets);
          state.peakCount = desiredBuckets;
        }
      }

      var ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      var mid = cssH / 2;

      if (!state.audioBuffer || !state.peaks) {
        ctx.fillStyle = 'rgba(128,128,128,0.16)';
        ctx.fillRect(0, Math.floor(mid), cssW, 1);
        return;
      }

      var totalDur = state.audioBuffer.duration || 1;
      var startX = Math.round((state.startSec / totalDur) * cssW);
      var endX = Math.round((state.endSec / totalDur) * cssW);
      var gainScale = Math.min(2.2, Math.max(0.25, getVisualWaveformScale()));

      ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
      if (startX > 0) ctx.fillRect(0, 0, startX, cssH);
      if (endX < cssW) ctx.fillRect(endX, 0, cssW - endX, cssH);

      ctx.fillStyle = 'rgba(128, 128, 128, 0.18)';
      ctx.fillRect(0, Math.floor(mid), cssW, 1);

      var accent = getComputedStyle(document.documentElement).getPropertyValue('--brand-accent').trim() || '#0a4651';
      var barCount = state.peaks.length;
      var slotW = cssW / barCount;
      var barW = Math.max(1, Math.floor(slotW - 1));

      for (var i = 0; i < barCount; i++) {
        var x = Math.round(i * slotW);
        var inSelection = x >= startX && x <= endX;
        var amp = Math.min(1, state.peaks[i] * gainScale);
        var barH = Math.max(2, Math.round(amp * (cssH - 18)));
        if (barH % 2 !== 0) barH += 1;
        ctx.fillStyle = inSelection ? accent : 'rgba(128, 128, 128, 0.45)';
        ctx.fillRect(x, Math.round(mid - barH / 2), barW, barH);
      }

      // Trim handles
      ctx.fillStyle = '#d97706';
      ctx.fillRect(Math.max(0, startX - 1), 0, 2, cssH);
      ctx.fillRect(Math.min(cssW - 2, endX - 1), 0, 2, cssH);
    }

    function ensurePlaybackGraph() {
      if (!state.audioEl) return;
      var actx = ensureAudioCtx();
      if (!state.mediaSource) {
        state.mediaSource = actx.createMediaElementSource(state.audioEl);
        state.gainNode = actx.createGain();
        state.limiterNode = actx.createDynamicsCompressor();
        state.limiterNode.threshold.value = -1.5;
        state.limiterNode.ratio.value = 12;
        state.limiterNode.attack.value = 0.002;
        state.limiterNode.release.value = 0.08;

        state.mediaSource.connect(state.gainNode);
        state.gainNode.connect(state.limiterNode);
        state.limiterNode.connect(actx.destination);
      }
      syncLiveGain();
    }

    function startTickLoop(gen) {
      if (state.rafId) cancelAnimationFrame(state.rafId);
      function tick() {
        if (!state.playing || gen !== state.playGeneration || !state.audioEl) return;
        if (state.dragging !== 'playhead' && !state.audioEl.seeking && (state.audioEl.currentTime >= state.endSec - 0.02 || state.audioEl.ended)) {
          if (state.repeat) {
            state.pendingSeekFlush = true;
            muteLiveGain();
            state.audioEl.currentTime = state.startSec;
            state.pauseSec = state.startSec;
            if (state.audioEl.paused) {
              state.audioEl.play().catch(function () {});
            }
            updateTimeOnly();
            drawWaveform();
            syncMediaSession(true);
            state.rafId = requestAnimationFrame(tick);
            return;
          }
          stopPlayback();
          return;
        }
        updateTimeOnly();
        drawWaveform();
        syncMediaSession(false);
        state.rafId = requestAnimationFrame(tick);
      }
      state.rafId = requestAnimationFrame(tick);
    }

    async function startFromPosition(offsetSec) {
      if (!state.audioBuffer || !state.audioEl) return;
      var gen = ++state.playGeneration;
      var actx = ensureAudioCtx();
      if (actx.state === 'suspended') {
        await actx.resume();
      }
      if (gen !== state.playGeneration) return;

      ensurePlaybackGraph();
      resetInlineAudioPlayers(document, null);
      bindMediaSessionHandlers();
      syncMediaSessionMetadata();
      muteLiveGain();

      var bufDur = state.audioBuffer.duration;
      var safeStart = Math.max(0, Math.min(bufDur - 0.05, offsetSec));
      state.playing = true;
      state.paused = false;
      syncTransportButtons();

      var didSeek = await waitForAudioSeekReady(state.audioEl, safeStart, gen);
      if (gen !== state.playGeneration) return;

      var flushNeeded = didSeek || state.pendingSeekFlush;
      state.pendingSeekFlush = false;
      state.pauseSec = Number.isFinite(state.audioEl.currentTime) ? Number(state.audioEl.currentTime) : safeStart;
      syncMediaSession(true);

      try {
        await state.audioEl.play();
      } catch (err) {
        if (gen === state.playGeneration) {
          stopPlayback();
        }
        return;
      }
      if (gen !== state.playGeneration) return;

      fadeInLiveGain(flushNeeded);
      syncMediaSession(true);
      startTickLoop(gen);
    }

    function setTrimRange(nextStart, nextEnd) {
      if (!state.audioBuffer) return;
      var prevStart = state.startSec;
      var total = state.audioBuffer.duration;
      var s = Math.max(0, Math.min(total - 0.01, Number(nextStart) || 0));
      var e = Math.max(s + 0.01, Math.min(total, Number(nextEnd) || total));
      state.startSec = Math.round(s * 100) / 100;
      state.endSec = Math.round(e * 100) / 100;

      if (startStepper) startStepper.setBounds(0, Math.max(0, state.endSec - 0.01));
      if (endStepper) endStepper.setBounds(Math.min(total, state.startSec + 0.01), total);

      syncLiveGain();

      if (state.paused) {
        if (Math.abs(state.startSec - prevStart) > 0.001 || state.pauseSec < state.startSec || state.pauseSec >= state.endSec) {
          state.pauseSec = state.startSec;
          state.pendingSeekFlush = true;
          if (state.audioEl) {
            try { state.audioEl.currentTime = state.startSec; } catch (e) {}
          }
        }
      } else if (state.playing && state.audioEl) {
        var cur = Number(state.audioEl.currentTime);
        if (Math.abs(state.startSec - prevStart) > 0.05 || cur < state.startSec) {
          muteLiveGain();
          state.pendingSeekFlush = true;
          state.audioEl.currentTime = state.startSec;
        } else if (cur >= state.endSec) {
          stopPlayback();
        }
      } else {
        state.pauseSec = state.startSec;
      }

      updateReadout();
      drawWaveform();
      syncMediaSession(true);
      onChange(getInfo());
    }

    async function loadFile(file) {
      stopPlayback();
      teardownMediaElement();

      var actx = ensureAudioCtx();
      var buf = await file.arrayBuffer();
      var decoded = await actx.decodeAudioData(buf);

      var url = URL.createObjectURL(file);
      var audioEl = new Audio();
      audioEl.preload = 'auto';
      audioEl.src = url;
      audioEl.onended = function () {
        if (state.playing) {
          if (state.repeat) {
            startFromPosition(state.startSec).catch(function () {});
          } else {
            stopPlayback();
          }
        }
      };
      audioEl.addEventListener('play', function () {
        if (!state.audioBuffer || state.playing) return;
        var gen = ++state.playGeneration;
        if (state.audioCtx && state.audioCtx.state === 'suspended') {
          state.audioCtx.resume().catch(function () {});
        }
        ensurePlaybackGraph();
        resetInlineAudioPlayers(document, null);
        bindMediaSessionHandlers();
        syncMediaSessionMetadata();
        muteLiveGain();
        var cur = Number(audioEl.currentTime);
        var outOfBounds = !Number.isFinite(cur) || cur < state.startSec || cur >= state.endSec - 0.05;
        if (outOfBounds) {
          state.pendingSeekFlush = true;
          try { audioEl.currentTime = state.startSec; } catch (e) {}
        }
        state.playing = true;
        state.paused = false;
        syncTransportButtons();
        updateTimeOnly();
        drawWaveform();
        syncMediaSession(true);
        var flushNeeded = outOfBounds || state.pendingSeekFlush || Boolean(audioEl.seeking);
        if (!audioEl.seeking) {
          state.pendingSeekFlush = false;
          fadeInLiveGain(flushNeeded);
        }
        startTickLoop(gen);
      });
      audioEl.addEventListener('pause', function () {
        if (!state.playing || audioEl.ended) return;
        pausePlayback();
      });
      audioEl.addEventListener('seeked', function () {
        if (!state.audioBuffer || state.dragging === 'playhead') return;
        var cur = Number(audioEl.currentTime);
        var maxPos = Math.max(state.startSec, state.endSec - 0.05);
        if (!Number.isFinite(cur) || cur < state.startSec - 0.02 || cur > maxPos + 0.02) {
          var clamped = Math.max(state.startSec, Math.min(maxPos, cur || state.startSec));
          audioEl.currentTime = clamped;
          cur = clamped;
        }
        if (state.playing && !audioEl.paused) {
          state.pendingSeekFlush = false;
          state.pauseSec = cur;
          fadeInLiveGain(true);
        }
        if (Math.abs(cur - getAbsolutePlayheadSec()) < 0.08) return;
        state.pauseSec = cur;
        if (!state.playing) {
          state.paused = cur > state.startSec + 0.02;
          syncTransportButtons();
          updateTimeOnly();
          drawWaveform();
        }
        syncMediaSession(true);
      });

      state.objectUrl = url;
      state.audioEl = audioEl;
      state.fileName = file.name || 'audio';
      state.audioBuffer = decoded;
      state.fullPeak = computeBufferPeak(decoded, 0, decoded.duration);
      state.peaks = null;
      state.peakCount = 0;
      state.startSec = 0;
      state.endSec = Math.round(Math.min(decoded.duration, state.maxSeconds) * 100) / 100;
      state.pauseSec = 0;
      state.gainDb = 0;
      if (volumeSlider) {
        volumeSlider.value = '0';
        if (window.__cdSliderSync) window.__cdSliderSync(volumeSlider);
      }
      if (startStepper) startStepper.setBounds(0, Math.max(0, state.endSec - 0.01));
      if (endStepper) endStepper.setBounds(0.01, decoded.duration);
      updateReadout();
      syncTransportButtons();
      drawWaveform();
      bindMediaSessionHandlers();
      syncMediaSessionMetadata();
      syncMediaSession(true);
      onChange(getInfo());
    }

    async function togglePlayPause() {
      if (!state.audioBuffer) return;
      if (state.playing) {
        pausePlayback();
        return;
      }
      var resumeFrom = state.paused ? state.pauseSec : state.startSec;
      if (resumeFrom < state.startSec || resumeFrom >= state.endSec - 0.05) {
        resumeFrom = state.startSec;
      }
      await startFromPosition(resumeFrom);
    }

    async function exportOggBlob(onProgress) {
      if (!state.audioBuffer) {
        throw new Error('Select an audio file first.');
      }
      var dur = getTrimDuration();
      if (dur <= 0.05) {
        throw new Error('Trimmed audio selection is too short.');
      }
      if (dur > state.maxSeconds + 0.05) {
        throw new Error(
          'Trimmed selection (' + formatDuration(dur) + ') exceeds the ' + formatDuration(state.maxSeconds) + ' limit.',
        );
      }

      var targetChannels = state.forceMono || state.mono ? 1 : Math.min(2, state.audioBuffer.numberOfChannels);
      var sampleRate = Math.min(48000, Math.max(22050, state.audioBuffer.sampleRate || 44100));
      var frameCount = Math.max(1, Math.round(dur * sampleRate));

      var offline = new OfflineAudioContext(targetChannels, frameCount, sampleRate);
      var src = offline.createBufferSource();
      src.buffer = state.audioBuffer;

      var gain = offline.createGain();
      var targetGain = getPreviewGainLinear();
      if (state.fadeEdges && dur > 0.05) {
        var fadeSec = Math.min(0.015, dur * 0.1);
        gain.gain.setValueAtTime(0, 0);
        gain.gain.linearRampToValueAtTime(targetGain, fadeSec);
        gain.gain.setValueAtTime(targetGain, Math.max(fadeSec, dur - fadeSec));
        gain.gain.linearRampToValueAtTime(0, dur);
      } else {
        gain.gain.value = targetGain;
      }

      var limiter = offline.createDynamicsCompressor();
      limiter.threshold.value = -1.0;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.08;

      src.connect(gain);
      gain.connect(limiter);
      limiter.connect(offline.destination);
      src.start(0, state.startSec, dur);

      if (typeof onProgress === 'function') onProgress('Rendering trimmed audio...');
      var rendered = await offline.startRendering();

      if (typeof onProgress === 'function') onProgress('Encoding Ogg Vorbis...');
      var encoder = await getOggEncoder();
      encoder.configure({
        sampleRate: rendered.sampleRate,
        channels: targetChannels,
        vbrQuality: state.vbrQuality,
      });

      var channelsData = [];
      for (var c = 0; c < targetChannels; c++) {
        channelsData.push(rendered.getChannelData(c));
      }

      var chunks = [];
      var CHUNK_SAMPLES = 8192;
      var totalLen = rendered.length;
      for (var pos = 0, step = 0; pos < totalLen; pos += CHUNK_SAMPLES, step++) {
        var end = Math.min(totalLen, pos + CHUNK_SAMPLES);
        var sliceArgs = [];
        for (var ch = 0; ch < targetChannels; ch++) {
          sliceArgs.push(channelsData[ch].subarray(pos, end));
        }
        var outChunk = encoder.encode(sliceArgs);
        if (outChunk && outChunk.length > 0) {
          chunks.push(new Uint8Array(outChunk));
        }
        if (step % 24 === 23) {
          await yieldFrame();
        }
      }
      var tail = encoder.finalize();
      if (tail && tail.length > 0) {
        chunks.push(new Uint8Array(tail));
      }

      var blob = new Blob(chunks, { type: 'audio/ogg' });
      if (blob.size > state.maxBytes) {
        throw new Error(
          'Encoded .ogg (' +
            formatBytes(blob.size) +
            ') exceeds the ' +
            formatBytes(state.maxBytes) +
            ' limit. Trim shorter or keep Mono enabled.',
        );
      }

      return {
        blob: blob,
        durationSeconds: Math.round(dur * 1000) / 1000,
        byteLength: blob.size,
        channels: targetChannels,
        sampleRate: rendered.sampleRate
      };
    }

    function getInfo() {
      var dur = getTrimDuration();
      return {
        hasAudio: Boolean(state.audioBuffer),
        fileName: state.fileName,
        totalDuration: state.audioBuffer ? state.audioBuffer.duration : 0,
        startSec: state.startSec,
        endSec: state.endSec,
        trimDuration: dur,
        overLimit: dur > state.maxSeconds + 0.05
      };
    }

    function setLimits(next) {
      if (next && typeof next.maxSeconds === 'number' && next.maxSeconds > 0) {
        state.maxSeconds = next.maxSeconds;
      }
      if (next && typeof next.maxBytes === 'number' && next.maxBytes > 0) {
        state.maxBytes = next.maxBytes;
      }
      updateReadout();
      drawWaveform();
    }

    if (startMount) {
      startStepper = createStepper({
        min: 0,
        max: 3600,
        step: state.trimStep,
        inputStep: 0.01,
        decimals: 2,
        value: 0,
        editable: true,
        fullWidth: true,
        inputId: opts.startInputId,
        labelId: opts.startLabelId,
        label: 'Start time in seconds',
        onChange: function (val) {
          setTrimRange(val, state.endSec);
        }
      });
      startMount.appendChild(startStepper.el);
    }

    if (endMount) {
      endStepper = createStepper({
        min: 0.01,
        max: 3600,
        step: state.trimStep,
        inputStep: 0.01,
        decimals: 2,
        value: 0,
        editable: true,
        fullWidth: true,
        inputId: opts.endInputId,
        labelId: opts.endLabelId,
        label: 'End time in seconds',
        onChange: function (val) {
          setTrimRange(state.startSec, val);
        }
      });
      endMount.appendChild(endStepper.el);
    }

    function finishPlayheadDrag() {
      if (state.dragging !== 'playhead') {
        state.dragging = null;
        return;
      }
      var target = state.pauseSec;
      state.dragging = null;
      seekTo(target);
    }

    if (seekRail) {
      function secFromRailPointer(e) {
        var rect = seekRail.getBoundingClientRect();
        var ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / (rect.width || 1)));
        return ratio * (state.audioBuffer ? state.audioBuffer.duration : 1);
      }

      seekRail.addEventListener('pointerdown', function (e) {
        if (!state.audioBuffer) return;
        state.dragging = 'playhead';
        if (state.playing) muteLiveGain();
        seekTo(secFromRailPointer(e), { deferMediaSeek: true });
        seekRail.setPointerCapture(e.pointerId);
      });

      seekRail.addEventListener('pointermove', function (e) {
        if (!state.audioBuffer || state.dragging !== 'playhead') return;
        seekTo(secFromRailPointer(e), { deferMediaSeek: true });
      });

      seekRail.addEventListener('pointerup', finishPlayheadDrag);
      seekRail.addEventListener('pointercancel', finishPlayheadDrag);
    }

    if (seekPin) {
      seekPin.addEventListener('keydown', function (e) {
        if (!state.audioBuffer) return;
        var fineStep = Math.min(1, state.seekStep);
        var step = e.shiftKey ? state.seekStep : fineStep;
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          seekBy(-step);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          seekBy(step);
        } else if (e.key === 'Home') {
          e.preventDefault();
          seekTo(state.startSec);
        } else if (e.key === 'End') {
          e.preventDefault();
          seekTo(Math.max(state.startSec, state.endSec - 0.05));
        }
      });
    }

    if (canvas) {
      function secFromPointer(e) {
        var rect = canvas.getBoundingClientRect();
        var ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / (rect.width || 1)));
        return ratio * (state.audioBuffer ? state.audioBuffer.duration : 1);
      }

      canvas.addEventListener('pointerdown', function (e) {
        if (!state.audioBuffer) return;
        var rect = canvas.getBoundingClientRect();
        var px = e.clientX - rect.left;
        var total = state.audioBuffer.duration || 1;
        var startPx = (state.startSec / total) * rect.width;
        var endPx = (state.endSec / total) * rect.width;
        var pinPx = (getAbsolutePlayheadSec() / total) * rect.width;

        if (Math.abs(px - pinPx) <= 8 && Math.abs(px - startPx) > 10 && Math.abs(px - endPx) > 10) {
          state.dragging = 'playhead';
          if (state.playing) muteLiveGain();
          seekTo(secFromPointer(e), { deferMediaSeek: true });
        } else if (Math.abs(px - startPx) <= 14) {
          state.dragging = 'start';
        } else if (Math.abs(px - endPx) <= 14) {
          state.dragging = 'end';
        } else {
          state.dragging = Math.abs(px - startPx) < Math.abs(px - endPx) ? 'start' : 'end';
          var sec = secFromPointer(e);
          if (state.dragging === 'start') setTrimRange(Math.min(sec, state.endSec - 0.05), state.endSec);
          else setTrimRange(state.startSec, Math.max(sec, state.startSec + 0.05));
        }
        canvas.setPointerCapture(e.pointerId);
      });

      canvas.addEventListener('pointermove', function (e) {
        if (!state.audioBuffer) return;
        var rect = canvas.getBoundingClientRect();
        if (!state.dragging) {
          var px = e.clientX - rect.left;
          var total = state.audioBuffer.duration || 1;
          var pinPx = (getAbsolutePlayheadSec() / total) * rect.width;
          var startPx = (state.startSec / total) * rect.width;
          var endPx = (state.endSec / total) * rect.width;
          if (Math.abs(px - pinPx) <= 8 || Math.abs(px - startPx) <= 10 || Math.abs(px - endPx) <= 10) {
            canvas.style.cursor = 'ew-resize';
          } else {
            canvas.style.cursor = 'pointer';
          }
          return;
        }
        var sec = secFromPointer(e);
        if (state.dragging === 'playhead') {
          seekTo(sec, { deferMediaSeek: true });
        } else if (state.dragging === 'start') {
          setTrimRange(Math.min(sec, state.endSec - 0.05), state.endSec);
        } else {
          setTrimRange(state.startSec, Math.max(sec, state.startSec + 0.05));
        }
      });

      canvas.addEventListener('pointerup', finishPlayheadDrag);
      canvas.addEventListener('pointercancel', finishPlayheadDrag);

      if (typeof ResizeObserver === 'function') {
        var ro = new ResizeObserver(function () {
          drawWaveform();
        });
        ro.observe(canvas);
      } else {
        window.addEventListener('resize', drawWaveform);
      }

      // Immediately redraw waveform when sitewide accent color or dark/light theme changes
      if (typeof MutationObserver === 'function') {
        var themeObs = new MutationObserver(function () {
          requestAnimationFrame(drawWaveform);
        });
        themeObs.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['data-accent', 'data-theme']
        });
      }
      if (window.matchMedia) {
        var mq = window.matchMedia('(prefers-color-scheme: dark)');
        if (mq && typeof mq.addEventListener === 'function') {
          mq.addEventListener('change', function () {
            requestAnimationFrame(drawWaveform);
          });
        }
      }
    }

    if (volumeSlider) {
      if (window.__cdSliderSync) window.__cdSliderSync(volumeSlider);
      volumeSlider.addEventListener('input', function () {
        state.gainDb = parseFloat(volumeSlider.value) || 0;
        syncLiveGain();
        updateReadout();
        drawWaveform();
      });
    }
    if (normalizeCheck) {
      normalizeCheck.addEventListener('change', function () {
        state.normalize = Boolean(normalizeCheck.checked);
        syncLiveGain();
        drawWaveform();
      });
    }
    if (fadeCheck) {
      fadeCheck.addEventListener('change', function () {
        state.fadeEdges = Boolean(fadeCheck.checked);
      });
    }
    if (monoCheck) {
      monoCheck.addEventListener('change', function () {
        state.mono = state.forceMono ? true : Boolean(monoCheck.checked);
      });
    }
    if (stepBackBtn) {
      stepBackBtn.addEventListener('click', function () {
        stepBack();
      });
    }
    if (rewindBtn) {
      rewindBtn.addEventListener('click', function () {
        seekBy(-state.seekStep);
      });
    }
    if (playBtn) {
      playBtn.addEventListener('click', function () {
        togglePlayPause().catch(function () {});
      });
    }
    if (forwardBtn) {
      forwardBtn.addEventListener('click', function () {
        seekBy(state.seekStep);
      });
    }
    if (repeatBtn) {
      repeatBtn.addEventListener('click', function () {
        toggleRepeat();
      });
    }

    document.addEventListener('keydown', function (e) {
      if (!state.audioBuffer || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (canvas && canvas.getClientRects().length === 0) return;

      var target = e.target;
      var tag = target && target.tagName ? target.tagName.toUpperCase() : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (target && target.isContentEditable)) {
        return;
      }
      if (target && target.closest && target.closest('.pt-dropdown.is-open, [role="dialog"][aria-hidden="false"]')) {
        return;
      }

      var key = (e.key || '').toLowerCase();
      if (key === 'k') {
        e.preventDefault();
        togglePlayPause().catch(function () {});
      } else if (e.key === ' ' || e.code === 'Space') {
        if (tag === 'BUTTON' || tag === 'A' || (target && target.getAttribute && target.getAttribute('role') === 'button')) {
          return;
        }
        e.preventDefault();
        togglePlayPause().catch(function () {});
      } else if (key === 'j') {
        e.preventDefault();
        seekBy(-state.seekStep);
      } else if (key === 'l') {
        e.preventDefault();
        seekBy(state.seekStep);
      } else if (key === 'r') {
        e.preventDefault();
        toggleRepeat();
      } else if (/^[0-9]$/.test(key)) {
        e.preventDefault();
        var digit = parseInt(key, 10);
        var dur = getTrimDuration();
        seekTo(state.startSec + (digit / 10) * dur);
      }
    });

    updateReadout();
    updateSeekPin();
    syncTransportButtons();

    return {
      loadFile: loadFile,
      stopPlayback: stopPlayback,
      exportOggBlob: exportOggBlob,
      setLimits: setLimits,
      setMetadata: setMetadata,
      getInfo: getInfo,
      drawWaveform: drawWaveform
    };
  }

  function setSystemMediaMetadata(meta) {
    if (typeof navigator === 'undefined' || !navigator.mediaSession) return;
    if (typeof window.MediaMetadata !== 'function') return;
    if (!meta) {
      try { navigator.mediaSession.metadata = null; } catch (e) {}
      return;
    }
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: String(meta.title || '').trim() || 'Untitled Track',
        artist: String(meta.artist || '').trim() || 'College Debt SMP',
        album: String(meta.album || '').trim() || 'College Debt SMP'
      });
    } catch (e) {}
  }

  function resetInlineAudioPlayers(container, activeAudio) {
    if (!container) return;
    var players = container.querySelectorAll('audio');
    players.forEach(function (el) {
      if (el !== activeAudio && !el.paused) {
        el.pause();
      }
    });
  }

  window.__cdAudioStudio = {
    formatBytes: formatBytes,
    formatDuration: formatDuration,
    showBanner: showBanner,
    renderPackBanner: renderPackBanner,
    readPackCache: readPackCache,
    writePackCache: writePackCache,
    checkIdentity: checkIdentity,
    initTabs: initTabs,
    createDropdown: createDropdown,
    createStepper: createStepper,
    createEditor: createEditor,
    setSystemMediaMetadata: setSystemMediaMetadata,
    resetInlineAudioPlayers: resetInlineAudioPlayers
  };
})();
