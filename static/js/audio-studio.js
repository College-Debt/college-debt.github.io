(function () {
  'use strict';

  var OGG_WASM_URL = '/vendor/wasm-media-encoders/ogg.wasm';
  var IDENTITY_URL = '/cdn-cgi/access/get-identity';
  var cachedOggEncoderPromise = null;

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
    var total = Math.max(0, Number(sec) || 0);
    var mins = Math.floor(total / 60);
    var rem = total - mins * 60;
    var whole = Math.floor(rem);
    var tenths = Math.floor((rem - whole) * 10);
    return mins + ':' + (whole < 10 ? '0' : '') + whole + '.' + tenths;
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

    try {
      var sessRes = await fetch('/api/session', { credentials: 'same-origin', redirect: 'manual' });
      if (sessRes.type === 'opaqueredirect' || sessRes.status === 401 || sessRes.status === 403) {
        state.authenticated = false;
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

  function initTabs(tabBtns, panels) {
    function activate(idx) {
      tabBtns.forEach(function (btn, i) {
        var active = i === idx;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
        btn.setAttribute('tabindex', active ? '0' : '-1');
        if (panels[i]) panels[i].hidden = !active;
      });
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
    var startInput = opts.startInput;
    var endInput = opts.endInput;
    var volumeSlider = opts.volumeSlider;
    var volumeValEl = opts.volumeValEl;
    var normalizeCheck = opts.normalizeCheck;
    var fadeCheck = opts.fadeCheck;
    var monoCheck = opts.monoCheck;
    var playBtn = opts.playBtn;
    var readoutEl = opts.readoutEl;
    var onChange = typeof opts.onChange === 'function' ? opts.onChange : function () {};

    var state = {
      maxSeconds: Number(opts.maxSeconds) || 360,
      maxBytes: Number(opts.maxBytes) || 10 * 1024 * 1024,
      forceMono: Boolean(opts.forceMono),
      vbrQuality: typeof opts.vbrQuality === 'number' ? opts.vbrQuality : 3.0,
      fileName: '',
      audioBuffer: null,
      peaks: null,
      startSec: 0,
      endSec: 0,
      gainDb: 0,
      normalize: true,
      fadeEdges: true,
      mono: true,
      playing: false,
      playStartedAt: 0,
      playOffsetSec: 0,
      playSource: null,
      playCtx: null,
      rafId: null,
      dragging: null
    };

    function getNormalizedGainLinear() {
      var userGain = Math.pow(10, state.gainDb / 20);
      if (!state.normalize || !state.audioBuffer) return userGain;
      var peak = computeBufferPeak(state.audioBuffer, state.startSec, state.endSec);
      if (peak <= 0.0001) return userGain;
      // Target -1.0 dBFS (~0.891) before applying user gain adjustment
      return (0.891 / peak) * userGain;
    }

    function stopPlayback() {
      if (state.rafId) {
        cancelAnimationFrame(state.rafId);
        state.rafId = null;
      }
      if (state.playSource) {
        try {
          state.playSource.onended = null;
          state.playSource.stop();
        } catch (e) {}
        state.playSource = null;
      }
      state.playing = false;
      if (playBtn) playBtn.textContent = 'Preview Selection';
      drawWaveform();
    }

    function getTrimDuration() {
      return Math.max(0, state.endSec - state.startSec);
    }

    function updateReadout() {
      if (startInput) startInput.value = state.startSec.toFixed(1);
      if (endInput) endInput.value = state.endSec.toFixed(1);
      if (volumeValEl) volumeValEl.textContent = (state.gainDb > 0 ? '+' : '') + state.gainDb.toFixed(1) + ' dB';
      if (!readoutEl) return;

      if (!state.audioBuffer) {
        readoutEl.innerHTML = '<span>No audio loaded</span><span>Limit: ' + formatDuration(state.maxSeconds) + '</span>';
        return;
      }
      var dur = getTrimDuration();
      var over = dur > state.maxSeconds + 0.05;
      readoutEl.innerHTML =
        '<span>Selection: <strong>' +
        formatDuration(state.startSec) +
        '</strong> &ndash; <strong>' +
        formatDuration(state.endSec) +
        '</strong></span>' +
        '<span class="' +
        (over ? 'is-over-limit' : '') +
        '">Duration: <strong>' +
        formatDuration(dur) +
        '</strong> / ' +
        formatDuration(state.maxSeconds) +
        ' max</span>';
    }

    function drawWaveform() {
      if (!canvas) return;
      var rect = canvas.getBoundingClientRect();
      var w = Math.max(300, Math.round(rect.width || canvas.clientWidth || 600));
      var h = 132;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      var ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, w, h);

      if (!state.audioBuffer || !state.peaks) {
        ctx.fillStyle = 'rgba(128,128,128,0.12)';
        ctx.fillRect(0, h / 2 - 1, w, 2);
        return;
      }

      var totalDur = state.audioBuffer.duration || 1;
      var startX = (state.startSec / totalDur) * w;
      var endX = (state.endSec / totalDur) * w;
      var gainScale = Math.min(2.2, Math.max(0.25, getNormalizedGainLinear()));
      var mid = h / 2;

      // Dim excluded trim regions
      ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
      ctx.fillRect(0, 0, startX, h);
      ctx.fillRect(endX, 0, w - endX, h);

      var accent = getComputedStyle(document.documentElement).getPropertyValue('--brand-accent').trim() || '#0a4651';
      var barCount = state.peaks.length;
      var barW = w / barCount;

      for (var i = 0; i < barCount; i++) {
        var x = i * barW;
        var inSelection = x >= startX && x <= endX;
        var amp = Math.min(1, state.peaks[i] * gainScale);
        var barH = Math.max(2, amp * (h - 20));
        ctx.fillStyle = inSelection ? accent : 'rgba(128, 128, 128, 0.45)';
        ctx.fillRect(x, mid - barH / 2, Math.max(1, barW - 0.5), barH);
      }

      // Start & End handles
      ctx.fillStyle = '#d97706';
      ctx.fillRect(Math.max(0, startX - 2), 0, 4, h);
      ctx.fillRect(Math.min(w - 4, endX - 2), 0, 4, h);

      // Playhead
      if (state.playing && state.playCtx) {
        var elapsed = state.playCtx.currentTime - state.playStartedAt;
        var curSec = state.playOffsetSec + elapsed;
        if (curSec >= state.startSec && curSec <= state.endSec) {
          var px = (curSec / totalDur) * w;
          ctx.fillStyle = '#dc2626';
          ctx.fillRect(px - 1, 0, 2, h);
        }
      }
    }

    function setTrimRange(nextStart, nextEnd) {
      if (!state.audioBuffer) return;
      var total = state.audioBuffer.duration;
      var s = Math.max(0, Math.min(total - 0.1, Number(nextStart) || 0));
      var e = Math.max(s + 0.1, Math.min(total, Number(nextEnd) || total));
      state.startSec = Math.round(s * 10) / 10;
      state.endSec = Math.round(e * 10) / 10;
      updateReadout();
      drawWaveform();
      onChange(getInfo());
    }

    async function loadFile(file) {
      stopPlayback();
      var AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) {
        throw new Error('Your browser does not support Web Audio decoding.');
      }
      var actx = new AudioCtx();
      try {
        var buf = await file.arrayBuffer();
        var decoded = await actx.decodeAudioData(buf);
        state.fileName = file.name || 'audio';
        state.audioBuffer = decoded;
        state.peaks = computePeaks(decoded, 220);
        state.startSec = 0;
        state.endSec = Math.min(decoded.duration, state.maxSeconds);
        state.gainDb = 0;
        if (volumeSlider) volumeSlider.value = '0';
        updateReadout();
        drawWaveform();
        onChange(getInfo());
      } finally {
        actx.close().catch(function () {});
      }
    }

    async function togglePlayback() {
      if (!state.audioBuffer) return;
      if (state.playing) {
        stopPlayback();
        return;
      }

      var AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!state.playCtx || state.playCtx.state === 'closed') {
        state.playCtx = new AudioCtx();
      }
      if (state.playCtx.state === 'suspended') {
        await state.playCtx.resume();
      }

      var dur = getTrimDuration();
      if (dur <= 0.05) return;

      var source = state.playCtx.createBufferSource();
      source.buffer = state.audioBuffer;
      var gain = state.playCtx.createGain();
      gain.gain.value = getNormalizedGainLinear();

      var limiter = state.playCtx.createDynamicsCompressor();
      limiter.threshold.value = -1.5;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.08;

      source.connect(gain);
      gain.connect(limiter);
      limiter.connect(state.playCtx.destination);

      state.playSource = source;
      state.playStartedAt = state.playCtx.currentTime;
      state.playOffsetSec = state.startSec;
      state.playing = true;
      if (playBtn) playBtn.textContent = 'Stop Preview';

      source.onended = function () {
        if (state.playSource === source) {
          stopPlayback();
        }
      };

      source.start(0, state.startSec, dur);
      function tick() {
        if (!state.playing) return;
        drawWaveform();
        state.rafId = requestAnimationFrame(tick);
      }
      state.rafId = requestAnimationFrame(tick);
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
      var targetGain = getNormalizedGainLinear();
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

    // Bind interactive waveform pointer dragging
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

        if (Math.abs(px - startPx) <= 14) {
          state.dragging = 'start';
        } else if (Math.abs(px - endPx) <= 14) {
          state.dragging = 'end';
        } else {
          // Click closer handle
          state.dragging = Math.abs(px - startPx) < Math.abs(px - endPx) ? 'start' : 'end';
          var sec = secFromPointer(e);
          if (state.dragging === 'start') setTrimRange(sec, state.endSec);
          else setTrimRange(state.startSec, sec);
        }
        canvas.setPointerCapture(e.pointerId);
      });

      canvas.addEventListener('pointermove', function (e) {
        if (!state.dragging || !state.audioBuffer) return;
        var sec = secFromPointer(e);
        if (state.dragging === 'start') {
          setTrimRange(Math.min(sec, state.endSec - 0.2), state.endSec);
        } else {
          setTrimRange(state.startSec, Math.max(sec, state.startSec + 0.2));
        }
      });

      canvas.addEventListener('pointerup', function () {
        state.dragging = null;
      });
      canvas.addEventListener('pointercancel', function () {
        state.dragging = null;
      });
    }

    if (startInput) {
      startInput.addEventListener('change', function () {
        setTrimRange(parseFloat(startInput.value), state.endSec);
      });
    }
    if (endInput) {
      endInput.addEventListener('change', function () {
        setTrimRange(state.startSec, parseFloat(endInput.value));
      });
    }
    if (volumeSlider) {
      volumeSlider.addEventListener('input', function () {
        state.gainDb = parseFloat(volumeSlider.value) || 0;
        updateReadout();
        drawWaveform();
      });
    }
    if (normalizeCheck) {
      normalizeCheck.addEventListener('change', function () {
        state.normalize = Boolean(normalizeCheck.checked);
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
    if (playBtn) {
      playBtn.addEventListener('click', function () {
        togglePlayback().catch(function () {});
      });
    }

    updateReadout();

    return {
      loadFile: loadFile,
      stopPlayback: stopPlayback,
      exportOggBlob: exportOggBlob,
      setLimits: setLimits,
      getInfo: getInfo,
      drawWaveform: drawWaveform
    };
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
    checkIdentity: checkIdentity,
    initTabs: initTabs,
    createEditor: createEditor,
    resetInlineAudioPlayers: resetInlineAudioPlayers
  };
})();
