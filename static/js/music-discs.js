(function () {
  'use strict';

  var studio = window.__cdAudioStudio;
  if (!studio) return;

  /* Exact 16x16 pixel map matched to vanilla Minecraft music disc */
  var VANILLA_DISC_ROWS = [
    '................',
    '................',
    '................',
    '.....AAAAA......',
    '..AAABBBBBAAA...',
    '.ABBBBCBCCBBBA..',
    'ABBCCBLLLBBCBBA.',
    'ABCBBLLDLLBBCBA.',
    'ABBCBBLLLBCCBBA.',
    'ADBBBCCBCBBBBDA.',
    '.EDDDBBBBBDDDE..',
    '..EEEDDDDDEEE...',
    '.....EEEEE......',
    '................',
    '................',
    '................'
  ];

  var VANILLA_PALETTE = {
    A: '#212121',
    B: '#3f3f3f',
    C: '#505050',
    D: '#262626',
    E: '#111111'
  };

  function hslToHex(h, s, l) {
    var sNorm = s / 100;
    var lNorm = l / 100;
    var c = (1 - Math.abs(2 * lNorm - 1)) * sNorm;
    var x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    var m = lNorm - c / 2;
    var r = 0;
    var g = 0;
    var b = 0;
    if (h < 60) { r = c; g = x; b = 0; }
    else if (h < 120) { r = x; g = c; b = 0; }
    else if (h < 180) { r = 0; g = c; b = x; }
    else if (h < 240) { r = 0; g = x; b = c; }
    else if (h < 300) { r = x; g = 0; b = c; }
    else { r = c; g = 0; b = x; }
    function toHex(v) {
      return Math.round((v + m) * 255).toString(16).padStart(2, '0');
    }
    return '#' + toHex(r) + toHex(g) + toHex(b);
  }

  function generateRandomPresets(count) {
    var n = count || 8;
    var baseHue = Math.floor(Math.random() * 360);
    var out = [];
    for (var i = 0; i < n; i++) {
      var hue = (baseHue + i * (360 / n) + (Math.random() * 20 - 10) + 360) % 360;
      var sat = 65 + Math.floor(Math.random() * 26);
      var light = 48 + Math.floor(Math.random() * 18);
      out.push(hslToHex(hue, sat, light));
    }
    return out;
  }

  function isLightHex(hex) {
    var r = parseInt(hex.slice(1, 3), 16) / 255;
    var g = parseInt(hex.slice(3, 5), 16) / 255;
    var b = parseInt(hex.slice(5, 7), 16) / 255;
    return 0.299 * r + 0.587 * g + 0.114 * b > 0.54;
  }

  function getSiteAccentHex() {
    try {
      var raw = getComputedStyle(document.documentElement).getPropertyValue('--brand-accent').trim();
      if (/^#[0-9a-f]{6}$/i.test(raw)) return raw.toLowerCase();
      if (raw) {
        var probe = document.createElement('canvas');
        probe.width = 1;
        probe.height = 1;
        var ctx = probe.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#0a4651';
          ctx.fillStyle = raw;
          ctx.fillRect(0, 0, 1, 1);
          var px = ctx.getImageData(0, 0, 1, 1).data;
          var toHex = function (n) { return n.toString(16).padStart(2, '0'); };
          return '#' + toHex(px[0]) + toHex(px[1]) + toHex(px[2]);
        }
      }
    } catch (e) {}
    return '#0a4651';
  }

  function intToHex(colorInt) {
    var clamped = Math.max(0, Math.min(0xffffff, Number(colorInt) || 0xffffff));
    return '#' + clamped.toString(16).padStart(6, '0');
  }

  function normalizeHex(raw, fallback) {
    var s = String(raw || '').trim();
    if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
    if (/^[0-9a-f]{6}$/i.test(s)) return '#' + s.toLowerCase();
    return fallback || '#55ff55';
  }

  function drawDiscPreview(canvas, hexColor) {
    if (!canvas) return;
    var ctx = canvas.getContext('2d');
    var size = canvas.width || 64;
    var px = size / 16;
    ctx.clearRect(0, 0, size, size);

    var hex = normalizeHex(hexColor, '#55ff55');
    var lr = Math.round((parseInt(hex.slice(1, 3), 16) * 0xfc) / 255);
    var lg = Math.round((parseInt(hex.slice(3, 5), 16) * 0xfc) / 255);
    var lb = Math.round((parseInt(hex.slice(5, 7), 16) * 0xfc) / 255);
    var labelFill = 'rgb(' + lr + ',' + lg + ',' + lb + ')';

    for (var y = 0; y < 16; y++) {
      var row = VANILLA_DISC_ROWS[y];
      for (var x = 0; x < 16; x++) {
        var ch = row.charAt(x);
        if (ch === '.') continue;
        ctx.fillStyle = ch === 'L' ? labelFill : VANILLA_PALETTE[ch];
        ctx.fillRect(x * px, y * px, px, px);
      }
    }
  }

  var els = {
    sessionCallout: document.getElementById('md-session-callout'),
    packBanner: document.getElementById('md-pack-banner'),
    srStatus: document.getElementById('md-sr-status'),
    tabStudio: document.getElementById('md-tab-studio'),
    tabLibrary: document.getElementById('md-tab-library'),
    panelStudio: document.getElementById('md-panel-studio'),
    panelLibrary: document.getElementById('md-panel-library'),
    libraryCount: document.getElementById('md-library-count'),
    dropzone: document.getElementById('md-dropzone'),
    dropzoneHint: document.getElementById('md-dropzone-hint'),
    fileInput: document.getElementById('md-file-input'),
    editorLayout: document.getElementById('md-editor-layout'),
    publishCard: document.getElementById('md-publish-card'),
    publishSummary: document.getElementById('md-publish-summary'),
    publishForm: document.getElementById('md-publish-form'),
    titleInput: document.getElementById('md-title-input'),
    artistInput: document.getElementById('md-artist-input'),
    comparatorMount: document.getElementById('md-comparator-mount'),
    discPreview: document.getElementById('md-disc-preview'),
    swatchGrid: document.getElementById('md-swatch-grid'),
    pickerSwatch: document.getElementById('md-picker-swatch'),
    colorPicker: document.getElementById('md-color-picker'),
    colorHex: document.getElementById('md-color-hex'),
    shuffleColorsBtn: document.getElementById('md-shuffle-colors'),
    publishBtn: document.getElementById('md-publish-btn'),
    studioBanner: document.getElementById('md-studio-banner'),
    librarySearch: document.getElementById('md-library-search'),
    libraryFilterMount: document.getElementById('md-library-filter-mount'),
    libraryRefresh: document.getElementById('md-library-refresh'),
    libraryBanner: document.getElementById('md-library-banner'),
    libraryGrid: document.getElementById('md-library-grid')
  };

  if (!els.dropzone) return;

  var randomPresets = generateRandomPresets(9);

  var appState = {
    identity: { authenticated: false, email: '', name: '', isAdmin: false },
    discs: [],
    limits: { discMaxBytes: 10485760, discMaxSeconds: 360, packLimitBytes: 262144000 },
    selectedColor: randomPresets[0],
    customColor: getSiteAccentHex(),
    customColorEdited: false,
    comparatorOutput: 15,
    filterMode: 'all',
    editingSlug: null,
    confirmDeleteSlug: null,
    busy: false
  };

  function announce(text) {
    if (els.srStatus) els.srStatus.textContent = text;
  }

  function updatePublishSummary(info) {
    if (!els.publishSummary) return;
    var title = (els.titleInput ? els.titleInput.value : '').trim() || 'Untitled Disc';
    if (!info || !info.hasAudio) {
      els.publishSummary.textContent = 'Ready to publish';
      return;
    }
    els.publishSummary.textContent = title + ' (' + studio.formatDuration(info.trimDuration) + ') ready to publish';
  }

  function syncCustomSwatchVisual(hex) {
    var normalized = normalizeHex(hex, '#0a4651');
    if (els.colorPicker) els.colorPicker.value = normalized;
    if (els.pickerSwatch) {
      els.pickerSwatch.style.backgroundColor = normalized;
      els.pickerSwatch.classList.toggle('is-light-bg', isLightHex(normalized));
    }
  }

  function renderSwatches() {
    if (!els.swatchGrid) return;
    var existing = els.swatchGrid.querySelectorAll('.au-swatch-btn');
    existing.forEach(function (node) { node.remove(); });

    randomPresets.forEach(function (hex, idx) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'au-swatch-btn' + (hex === appState.selectedColor ? ' is-active' : '');
      btn.style.backgroundColor = hex;
      btn.title = 'Preset ' + (idx + 1) + ' (' + hex + ')';
      btn.setAttribute('aria-label', 'Preset color ' + (idx + 1) + ' (' + hex + ')');
      btn.dataset.hex = hex;
      btn.addEventListener('click', function () {
        selectDiscColor(hex, 'preset');
      });
      if (els.pickerSwatch && els.pickerSwatch.parentNode === els.swatchGrid) {
        els.swatchGrid.insertBefore(btn, els.pickerSwatch);
      } else {
        els.swatchGrid.appendChild(btn);
      }
    });
  }

  function selectDiscColor(hex, source) {
    var normalized = normalizeHex(hex, appState.selectedColor);
    appState.selectedColor = normalized;
    if (els.colorHex) els.colorHex.value = normalized;
    drawDiscPreview(els.discPreview, normalized);

    var useCustom = source === 'custom';
    var matchedPreset = false;

    if (els.swatchGrid) {
      var btns = els.swatchGrid.querySelectorAll('.au-swatch-btn');
      btns.forEach(function (btn) {
        var active = !useCustom && btn.dataset.hex === normalized;
        if (active) matchedPreset = true;
        btn.classList.toggle('is-active', active);
      });
    }

    if (useCustom || (!matchedPreset && source !== 'preset')) {
      appState.customColor = normalized;
      appState.customColorEdited = true;
      syncCustomSwatchVisual(normalized);
      if (els.pickerSwatch) els.pickerSwatch.classList.add('is-active');
    } else if (els.pickerSwatch) {
      els.pickerSwatch.classList.remove('is-active');
    }
  }

  syncCustomSwatchVisual(appState.customColor);
  renderSwatches();
  selectDiscColor(appState.selectedColor, 'preset');

  if (typeof MutationObserver === 'function') {
    var accentObs = new MutationObserver(function () {
      if (!appState.customColorEdited) {
        appState.customColor = getSiteAccentHex();
        syncCustomSwatchVisual(appState.customColor);
      }
    });
    accentObs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-accent', 'data-theme']
    });
  }
  if (window.matchMedia) {
    var darkMq = window.matchMedia('(prefers-color-scheme: dark)');
    if (darkMq && typeof darkMq.addEventListener === 'function') {
      darkMq.addEventListener('change', function () {
        if (!appState.customColorEdited) {
          appState.customColor = getSiteAccentHex();
          syncCustomSwatchVisual(appState.customColor);
        }
      });
    }
  }

  if (els.shuffleColorsBtn) {
    els.shuffleColorsBtn.addEventListener('click', function () {
      randomPresets = generateRandomPresets(9);
      renderSwatches();
      selectDiscColor(randomPresets[0], 'preset');
    });
  }
  if (els.colorPicker) {
    els.colorPicker.addEventListener('input', function () {
      selectDiscColor(els.colorPicker.value, 'custom');
    });
    els.colorPicker.addEventListener('change', function () {
      selectDiscColor(els.colorPicker.value, 'custom');
    });
  }
  if (els.colorHex) {
    els.colorHex.addEventListener('change', function () {
      selectDiscColor(els.colorHex.value, 'hex');
    });
    els.colorHex.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        selectDiscColor(els.colorHex.value, 'hex');
        els.colorHex.blur();
      }
    });
  }

  var comparatorStepper = null;
  if (els.comparatorMount) {
    comparatorStepper = studio.createStepper({
      min: 0,
      max: 15,
      step: 1,
      decimals: 0,
      value: appState.comparatorOutput,
      labelId: 'md-comparator-label',
      label: 'Redstone Comparator Output',
      onChange: function (val) {
        appState.comparatorOutput = val;
      }
    });
    els.comparatorMount.appendChild(comparatorStepper.el);
  }

  if (els.libraryFilterMount) {
    var filterDropdown = studio.createDropdown({
      id: 'md-library-filter',
      labelId: 'md-library-filter-label',
      value: 'all',
      options: [
        { value: 'all', label: 'All discs' },
        { value: 'mine', label: 'My discs' }
      ],
      onChange: function (val) {
        appState.filterMode = val;
        renderLibrary();
      }
    });
    els.libraryFilterMount.appendChild(filterDropdown.el);
  }

  var editor = studio.createEditor({
    canvas: document.getElementById('md-waveform-canvas'),
    seekRail: document.getElementById('md-seek-rail'),
    seekPin: document.getElementById('md-seek-pin'),
    seekLine: document.getElementById('md-seek-line'),
    startMount: document.getElementById('md-start-mount'),
    endMount: document.getElementById('md-end-mount'),
    startInputId: 'md-start-sec',
    endInputId: 'md-end-sec',
    startLabelId: 'md-start-label',
    endLabelId: 'md-end-label',
    trimStep: 1.0,
    seekStep: 5.0,
    volumeSlider: document.getElementById('md-volume-slider'),
    volumeValEl: document.getElementById('md-volume-val'),
    normalizeCheck: document.getElementById('md-normalize-check'),
    fadeCheck: document.getElementById('md-fade-check'),
    monoCheck: document.getElementById('md-mono-check'),
    stepBackBtn: document.getElementById('md-step-back-btn'),
    rewindBtn: document.getElementById('md-rewind-btn'),
    playBtn: document.getElementById('md-play-btn'),
    forwardBtn: document.getElementById('md-forward-btn'),
    repeatBtn: document.getElementById('md-repeat-btn'),
    readoutEl: document.getElementById('md-trim-readout'),
    maxSeconds: appState.limits.discMaxSeconds,
    maxBytes: appState.limits.discMaxBytes,
    mediaAlbum: 'College Debt SMP \u00b7 Music Discs',
    forceMono: false,
    vbrQuality: 3.0,
    onChange: function (info) {
      updatePublishSummary(info);
      if (els.publishBtn) {
        els.publishBtn.disabled = !info.hasAudio || info.overLimit || appState.busy;
        if (window.__cdNet) {
          window.__cdNet.setOfflineDisabled(els.publishBtn, window.__cdNet.isOffline(), 'Reconnect to publish music discs.');
        }
      }
    }
  });

  function syncMediaMeta() {
    editor.setMetadata({
      title: els.titleInput ? els.titleInput.value : '',
      artist: els.artistInput ? els.artistInput.value : '',
      album: 'College Debt SMP \u00b7 Music Discs'
    });
  }

  if (els.titleInput) {
    els.titleInput.addEventListener('input', function () {
      updatePublishSummary(editor.getInfo());
      syncMediaMeta();
    });
  }
  if (els.artistInput) {
    els.artistInput.addEventListener('input', function () {
      syncMediaMeta();
    });
  }

  studio.initTabs([els.tabStudio, els.tabLibrary], [els.panelStudio, els.panelLibrary], function (idx) {
    if (idx === 0) {
      requestAnimationFrame(function () {
        editor.drawWaveform();
      });
    }
  });

  function applyLimitsAndPack(data, opts) {
    if (data && data.limits) {
      appState.limits = data.limits;
      editor.setLimits({
        maxSeconds: Number(data.limits.discMaxSeconds) || 360,
        maxBytes: Number(data.limits.discMaxBytes) || 10485760
      });
      if (els.dropzoneHint) {
        els.dropzoneHint.textContent =
          'MP3, WAV, OGG, M4A, or FLAC \u00b7 Up to ' +
          studio.formatDuration(appState.limits.discMaxSeconds) +
          ' (' +
          studio.formatBytes(appState.limits.discMaxBytes) +
          ' .ogg max) \u00b7 Encoded to Ogg Vorbis in your browser';
      }
    }
    if (data && data.packStatus) {
      studio.renderPackBanner(els.packBanner, data.packStatus);
      if (!opts || !opts.skipCacheWrite) {
        studio.writePackCache(data);
      }
    }
  }

  async function handleFileSelect(file) {
    if (!file) return;
    studio.showBanner(els.studioBanner, '', 'Decoding audio in your browser...');
    try {
      if (els.editorLayout) els.editorLayout.hidden = false;
      if (els.publishCard) els.publishCard.hidden = false;
      await editor.loadFile(file);
      var baseName = (file.name || 'custom_disc').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      if (els.titleInput) {
        els.titleInput.value = baseName.slice(0, 64);
      }
      if (els.artistInput) {
        els.artistInput.value = (appState.identity.name || '').slice(0, 64);
      }
      syncMediaMeta();
      updatePublishSummary(editor.getInfo());
      studio.showBanner(els.studioBanner, '', '');
      announce('Loaded ' + file.name + ' for editing.');
    } catch (err) {
      studio.showBanner(els.studioBanner, 'error', err.message || 'Could not decode that audio file.');
    }
  }

  els.dropzone.addEventListener('click', function () {
    if (els.fileInput) els.fileInput.click();
  });
  els.dropzone.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (els.fileInput) els.fileInput.click();
    }
  });
  els.dropzone.addEventListener('dragover', function (e) {
    e.preventDefault();
    els.dropzone.classList.add('is-dragover');
  });
  els.dropzone.addEventListener('dragleave', function () {
    els.dropzone.classList.remove('is-dragover');
  });
  els.dropzone.addEventListener('drop', function (e) {
    e.preventDefault();
    els.dropzone.classList.remove('is-dragover');
    var file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) handleFileSelect(file);
  });
  if (els.fileInput) {
    els.fileInput.addEventListener('change', function () {
      var file = els.fileInput.files && els.fileInput.files[0];
      if (file) handleFileSelect(file);
      els.fileInput.value = '';
    });
  }

  async function publishDisc() {
    if (appState.busy) return;
    if (!appState.identity.authenticated) {
      studio.showBanner(els.studioBanner, 'warning', 'Please sign in first before publishing a music disc.');
      return;
    }

    var title = (els.titleInput ? els.titleInput.value : '').trim();
    var artist = (els.artistInput ? els.artistInput.value : '').trim();
    var comparatorOutput = comparatorStepper ? comparatorStepper.getValue() : appState.comparatorOutput;
    if (!title) {
      studio.showBanner(els.studioBanner, 'error', 'Enter a track title before publishing.');
      return;
    }

    appState.busy = true;
    if (els.publishBtn) els.publishBtn.disabled = true;
    editor.stopPlayback();

    try {
      var encoded = await editor.exportOggBlob(function (msg) {
        studio.showBanner(els.studioBanner, '', msg);
      });

      studio.showBanner(els.studioBanner, '', 'Uploading Ogg Vorbis track to server packs...');
      var form = new FormData();
      form.append('audio', new File([encoded.blob], title + '.ogg', { type: 'audio/ogg' }));
      form.append(
        'metadata',
        JSON.stringify({
          title: title,
          artist: artist,
          comparatorOutput: comparatorOutput,
          discColor: appState.selectedColor,
          filenameHint: title
        }),
      );

      var res = await fetch('/api/music-discs', {
        method: 'POST',
        credentials: 'same-origin',
        body: form
      });
      var body = await res.json().catch(function () { return {}; });
      if (!res.ok) {
        throw new Error(body.error || 'Failed to publish music disc.');
      }

      applyLimitsAndPack(body);
      if (body.disc) {
        appState.discs.unshift(body.disc);
        renderLibrary();
      }
      studio.showBanner(
        els.studioBanner,
        'success',
        'Published "' + title + '" (' + studio.formatDuration(encoded.durationSeconds) + '). Both pack releases have been triggered and will apply in-game after the next server restart.',
      );
      announce('Published music disc ' + title);
    } catch (err) {
      studio.showBanner(els.studioBanner, 'error', err.message || 'Publish failed.');
    } finally {
      appState.busy = false;
      var info = editor.getInfo();
      if (els.publishBtn) {
        els.publishBtn.disabled = !info.hasAudio || info.overLimit;
        if (window.__cdNet) {
          window.__cdNet.setOfflineDisabled(els.publishBtn, window.__cdNet.isOffline(), 'Reconnect to publish music discs.');
        }
      }
    }
  }

  if (els.publishForm) {
    els.publishForm.addEventListener('submit', function (e) {
      e.preventDefault();
    });
  }
  if (els.publishBtn) {
    els.publishBtn.addEventListener('click', function () {
      publishDisc().catch(function () {});
    });
  }

  function renderLibrary() {
    if (!els.libraryGrid) return;
    var query = (els.librarySearch ? els.librarySearch.value : '').trim().toLowerCase();
    var mode = appState.filterMode;

    var filtered = appState.discs.filter(function (d) {
      if (mode === 'mine' && d.submittedBy !== appState.identity.email) return false;
      if (!query) return true;
      return (
        (d.title || '').toLowerCase().includes(query) ||
        (d.artist || '').toLowerCase().includes(query) ||
        (d.submittedBy || '').toLowerCase().includes(query)
      );
    });

    if (els.libraryCount) {
      els.libraryCount.textContent = String(appState.discs.length);
      els.libraryCount.hidden = appState.discs.length === 0;
    }

    els.libraryGrid.innerHTML = '';
    if (filtered.length === 0) {
      var empty = document.createElement('p');
      empty.className = 'au-field-hint';
      empty.textContent = appState.discs.length === 0 ? 'No custom music discs published yet.' : 'No music discs match your filter.';
      els.libraryGrid.appendChild(empty);
      return;
    }

    filtered.forEach(function (disc) {
      var card = document.createElement('article');
      card.className = 'pt-card au-lib-card';

      var head = document.createElement('div');
      head.className = 'au-lib-head';
      var iconCanvas = document.createElement('canvas');
      iconCanvas.width = 48;
      iconCanvas.height = 48;
      iconCanvas.className = 'au-disc-canvas';
      iconCanvas.style.width = '48px';
      iconCanvas.style.height = '48px';
      drawDiscPreview(iconCanvas, intToHex(disc.discColor));

      var titleWrap = document.createElement('div');
      titleWrap.className = 'au-lib-title-wrap';
      var h3 = document.createElement('h3');
      h3.className = 'au-lib-title';
      h3.textContent = disc.title;
      var sub = document.createElement('p');
      sub.className = 'au-lib-sub';
      sub.textContent = (disc.artist || 'College Debt SMP') + (disc.submittedBy ? ' \u00b7 ' + disc.submittedBy : '');
      titleWrap.appendChild(h3);
      titleWrap.appendChild(sub);

      head.appendChild(iconCanvas);
      head.appendChild(titleWrap);
      card.appendChild(head);

      var meta = document.createElement('div');
      meta.className = 'au-lib-meta';
      meta.innerHTML =
        '<span>' +
        studio.formatDuration(disc.durationSeconds) +
        '</span><span>' +
        studio.formatBytes(disc.audioBytes) +
        '</span><span>Comparator: ' +
        disc.comparatorOutput +
        '</span>';
      card.appendChild(meta);

      var audio = document.createElement('audio');
      audio.className = 'au-lib-player';
      audio.controls = true;
      audio.preload = 'none';
      audio.src = disc.audioUrl;
      audio.addEventListener('play', function () {
        editor.stopPlayback();
        studio.resetInlineAudioPlayers(els.libraryGrid, audio);
        studio.setSystemMediaMetadata({
          title: disc.title,
          artist: disc.artist || 'College Debt SMP',
          album: 'College Debt SMP \u00b7 Music Discs'
        });
      });
      card.appendChild(audio);

      if (disc.canEdit) {
        if (appState.editingSlug === disc.slug) {
          var editForm = document.createElement('form');
          editForm.className = 'au-lib-edit-form';
          var eTitle = document.createElement('input');
          eTitle.type = 'text';
          eTitle.className = 'pt-input';
          eTitle.maxLength = 64;
          eTitle.value = disc.title;
          eTitle.setAttribute('aria-label', 'Edit track title');

          var eArtist = document.createElement('input');
          eArtist.type = 'text';
          eArtist.className = 'pt-input';
          eArtist.maxLength = 64;
          eArtist.value = disc.artist || '';
          eArtist.placeholder = 'Artist';
          eArtist.setAttribute('aria-label', 'Edit artist');

          var row2 = document.createElement('div');
          row2.className = 'au-lib-edit-color-wrap';
          var eCompStepper = studio.createStepper({
            min: 0,
            max: 15,
            step: 1,
            decimals: 0,
            value: disc.comparatorOutput,
            label: 'Comparator output'
          });

          var ePickerLabel = document.createElement('label');
          ePickerLabel.className = 'au-picker-swatch is-active';
          var initialHex = intToHex(disc.discColor);
          ePickerLabel.style.backgroundColor = initialHex;
          ePickerLabel.classList.toggle('is-light-bg', isLightHex(initialHex));
          ePickerLabel.innerHTML =
            '<svg class="au-picker-swatch-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
            '<path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"></path>' +
            '<circle cx="13.5" cy="6.5" r="1.1" fill="currentColor" stroke="none"></circle>' +
            '<circle cx="17.5" cy="10.5" r="1.1" fill="currentColor" stroke="none"></circle>' +
            '<circle cx="8.5" cy="7.5" r="1.1" fill="currentColor" stroke="none"></circle>' +
            '<circle cx="6.5" cy="12.5" r="1.1" fill="currentColor" stroke="none"></circle>' +
            '</svg>';

          var eColor = document.createElement('input');
          eColor.type = 'color';
          eColor.className = 'au-color-input';
          eColor.value = initialHex;
          eColor.setAttribute('aria-label', 'Disc center color');
          eColor.addEventListener('input', function () {
            ePickerLabel.style.backgroundColor = eColor.value;
            ePickerLabel.classList.toggle('is-light-bg', isLightHex(eColor.value));
          });
          ePickerLabel.appendChild(eColor);

          row2.appendChild(eCompStepper.el);
          row2.appendChild(ePickerLabel);

          var btns = document.createElement('div');
          btns.className = 'au-lib-actions';
          var saveBtn = document.createElement('button');
          saveBtn.type = 'submit';
          saveBtn.className = 'pt-btn pt-btn-primary';
          saveBtn.textContent = 'Save';
          var cancelBtn = document.createElement('button');
          cancelBtn.type = 'button';
          cancelBtn.className = 'pt-btn';
          cancelBtn.textContent = 'Cancel';
          cancelBtn.addEventListener('click', function () {
            appState.editingSlug = null;
            renderLibrary();
          });
          btns.appendChild(cancelBtn);
          btns.appendChild(saveBtn);

          editForm.appendChild(eTitle);
          editForm.appendChild(eArtist);
          editForm.appendChild(row2);
          editForm.appendChild(btns);

          editForm.addEventListener('submit', async function (ev) {
            ev.preventDefault();
            try {
              saveBtn.disabled = true;
              var res = await fetch('/api/music-discs/' + encodeURIComponent(disc.slug), {
                method: 'PATCH',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  title: eTitle.value.trim(),
                  artist: eArtist.value.trim(),
                  comparatorOutput: eCompStepper.getValue(),
                  discColor: eColor.value
                })
              });
              var body = await res.json().catch(function () { return {}; });
              if (!res.ok) throw new Error(body.error || 'Update failed.');
              if (body.disc) {
                appState.discs = appState.discs.map(function (item) {
                  return item.slug === disc.slug ? body.disc : item;
                });
              }
              appState.editingSlug = null;
              studio.showBanner(els.libraryBanner, 'success', 'Updated "' + eTitle.value.trim() + '".');
              renderLibrary();
            } catch (err) {
              studio.showBanner(els.libraryBanner, 'error', err.message || 'Could not update disc.');
              saveBtn.disabled = false;
            }
          });

          card.appendChild(editForm);
        } else {
          var actions = document.createElement('div');
          actions.className = 'au-lib-actions';

          var editBtn = document.createElement('button');
          editBtn.type = 'button';
          editBtn.className = 'pt-btn';
          editBtn.textContent = 'Edit';
          editBtn.addEventListener('click', function () {
            appState.editingSlug = disc.slug;
            appState.confirmDeleteSlug = null;
            renderLibrary();
          });

          if (appState.confirmDeleteSlug === disc.slug) {
            var confirmBtn = document.createElement('button');
            confirmBtn.type = 'button';
            confirmBtn.className = 'pt-btn pt-btn-danger';
            confirmBtn.textContent = 'Confirm Delete';
            confirmBtn.addEventListener('click', async function () {
              try {
                confirmBtn.disabled = true;
                var res = await fetch('/api/music-discs/' + encodeURIComponent(disc.slug), {
                  method: 'DELETE',
                  credentials: 'same-origin'
                });
                var body = await res.json().catch(function () { return {}; });
                if (!res.ok) throw new Error(body.error || 'Delete failed.');
                applyLimitsAndPack(body);
                appState.discs = appState.discs.filter(function (item) {
                  return item.slug !== disc.slug;
                });
                appState.confirmDeleteSlug = null;
                studio.showBanner(els.libraryBanner, 'success', 'Removed "' + disc.title + '".');
                renderLibrary();
              } catch (err) {
                studio.showBanner(els.libraryBanner, 'error', err.message || 'Delete failed.');
                confirmBtn.disabled = false;
              }
            });
            var abortBtn = document.createElement('button');
            abortBtn.type = 'button';
            abortBtn.className = 'pt-btn';
            abortBtn.textContent = 'Cancel';
            abortBtn.addEventListener('click', function () {
              appState.confirmDeleteSlug = null;
              renderLibrary();
            });
            actions.appendChild(abortBtn);
            actions.appendChild(confirmBtn);
          } else {
            var delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'pt-btn';
            delBtn.textContent = 'Delete';
            delBtn.addEventListener('click', function () {
              appState.confirmDeleteSlug = disc.slug;
              appState.editingSlug = null;
              renderLibrary();
            });
            actions.appendChild(editBtn);
            actions.appendChild(delBtn);
            if (window.__cdNet && window.__cdNet.isOffline()) {
              window.__cdNet.setOfflineDisabled(editBtn, true, 'Reconnect to edit music discs.');
              window.__cdNet.setOfflineDisabled(delBtn, true, 'Reconnect to delete music discs.');
            }
          }

          card.appendChild(actions);
        }
      }

      els.libraryGrid.appendChild(card);
    });
  }

  function syncOfflineUI() {
    var offline = Boolean(window.__cdNet && window.__cdNet.isOffline());
    if (window.__cdNet) {
      window.__cdNet.setOfflineDisabled(els.publishBtn, offline, 'Reconnect to publish music discs.');
      window.__cdNet.setOfflineDisabled(els.libraryRefresh, offline, 'Reconnect to refresh from GitHub.');
    }
    if (offline) {
      studio.showBanner(els.studioBanner, 'warning', 'You are offline — local trimming & preview work, but publishing is disabled until reconnected.');
      studio.showBanner(els.libraryBanner, 'warning', 'You are offline — showing cached music discs in read-only mode.');
    } else {
      studio.hideBanner(els.studioBanner);
      studio.hideBanner(els.libraryBanner);
    }
  }

  async function loadDiscs(refresh) {
    try {
      var res = await fetch('/api/music-discs' + (refresh ? '?refresh=1' : ''), {
        credentials: 'same-origin',
        redirect: 'manual'
      });
      if (res.type === 'opaqueredirect' || res.status === 401) return;
      if (!res.ok) throw new Error('Failed to load music discs.');
      var data = await res.json();
      applyLimitsAndPack(data);
      appState.discs = Array.isArray(data.discs) ? data.discs : [];
      renderLibrary();
      syncOfflineUI();
    } catch (err) {
      if (window.__cdNet && window.__cdNet.isOffline()) {
        syncOfflineUI();
      } else {
        studio.showBanner(els.libraryBanner, 'error', err.message || 'Failed to load server discs.');
      }
    }
  }

  if (els.librarySearch) els.librarySearch.addEventListener('input', renderLibrary);
  if (els.libraryRefresh) {
    els.libraryRefresh.addEventListener('click', function () {
      loadDiscs(true);
    });
  }

  var cachedPack = studio.readPackCache();
  if (cachedPack) {
    applyLimitsAndPack(cachedPack, { skipCacheWrite: true });
  }

  window.addEventListener('collegedebt:netchange', function (e) {
    syncOfflineUI();
    renderLibrary();
    if (!(e && e.detail && e.detail.offline)) {
      loadDiscs(false);
    }
  });

  syncOfflineUI();

  (async function init() {
    var tasks = [studio.checkIdentity(els.sessionCallout, '/account/music-discs/')];
    var authHint = '';
    try {
      authHint = sessionStorage.getItem('collegedebt_auth_hint') || '';
      if (!authHint && localStorage.getItem('collegedebt_auth_snapshot')) {
        authHint = '1';
      }
    } catch (e) {}
    if (authHint !== '0') {
      tasks.push(loadDiscs(false));
    }
    var results = await Promise.all(tasks);
    appState.identity = results[0];
    if (appState.identity.authenticated && authHint === '0') {
      await loadDiscs(false);
    }
    syncOfflineUI();
  })();
})();
