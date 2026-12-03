(function () {
  'use strict';

  var studio = window.__cdAudioStudio;
  if (!studio) return;

  var DISC_SWATCHES = [
    { label: '13 Gold', hex: '#e6c838' },
    { label: 'Cat Green', hex: '#55ff55' },
    { label: 'Blocks Coral', hex: '#e06452' },
    { label: 'Chirp Crimson', hex: '#b82525' },
    { label: 'Far Lime', hex: '#8de048' },
    { label: 'Mall Lavender', hex: '#b67ae6' },
    { label: 'Mellohi Magenta', hex: '#db58b8' },
    { label: 'Strad Ivory', hex: '#e8e8e0' },
    { label: 'Ward Teal', hex: '#288f8f' },
    { label: 'Otherside Cyan', hex: '#2dc9c9' },
    { label: 'Pigstep Amber', hex: '#f08c28' },
    { label: 'Creator Copper', hex: '#48b89f' }
  ];

  var DISC_ROWS = {
    3: [5, 9],
    4: [2, 12],
    5: [1, 13],
    6: [0, 14],
    7: [0, 14],
    8: [0, 14],
    9: [0, 14],
    10: [1, 13],
    11: [2, 12],
    12: [5, 9]
  };

  var LABEL_SHADES = {
    '6,6': 1.0,
    '7,6': 0.96,
    '8,6': 0.88,
    '5,7': 1.0,
    '6,7': 0.92,
    '8,7': 0.82,
    '9,7': 0.76,
    '6,8': 0.86,
    '7,8': 0.78,
    '8,8': 0.7
  };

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
    var lr = parseInt(hex.slice(1, 3), 16);
    var lg = parseInt(hex.slice(3, 5), 16);
    var lb = parseInt(hex.slice(5, 7), 16);

    Object.keys(DISC_ROWS).forEach(function (yKey) {
      var y = parseInt(yKey, 10);
      var bounds = DISC_ROWS[yKey];
      for (var x = bounds[0]; x <= bounds[1]; x++) {
        if (x === 7 && y === 7) continue;
        var key = x + ',' + y;
        if (Object.prototype.hasOwnProperty.call(LABEL_SHADES, key)) {
          var shade = LABEL_SHADES[key];
          ctx.fillStyle =
            'rgb(' +
            Math.round(lr * shade) +
            ',' +
            Math.round(lg * shade) +
            ',' +
            Math.round(lb * shade) +
            ')';
          ctx.fillRect(x * px, y * px, px, px);
          continue;
        }
        var isOuter =
          y === 3 ||
          y === 12 ||
          x === bounds[0] ||
          x === bounds[1] ||
          ((y === 4 || y === 11) && (x <= 4 || x >= 10)) ||
          ((y === 5 || y === 10) && (x === 1 || x === 13));
        if (isOuter) ctx.fillStyle = '#18181e';
        else if (x + y === 8 || x + y === 9 || x + y === 19 || x + y === 20) ctx.fillStyle = '#40404c';
        else if (x + y === 10 || x + y === 11 || x + y === 17 || x + y === 18) ctx.fillStyle = '#2e2e38';
        else ctx.fillStyle = '#22222a';
        ctx.fillRect(x * px, y * px, px, px);
      }
    });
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
    publishForm: document.getElementById('md-publish-form'),
    titleInput: document.getElementById('md-title-input'),
    artistInput: document.getElementById('md-artist-input'),
    comparatorInput: document.getElementById('md-comparator-input'),
    discPreview: document.getElementById('md-disc-preview'),
    swatchGrid: document.getElementById('md-swatch-grid'),
    colorPicker: document.getElementById('md-color-picker'),
    colorHex: document.getElementById('md-color-hex'),
    publishBtn: document.getElementById('md-publish-btn'),
    studioBanner: document.getElementById('md-studio-banner'),
    librarySearch: document.getElementById('md-library-search'),
    libraryFilter: document.getElementById('md-library-filter'),
    libraryRefresh: document.getElementById('md-library-refresh'),
    libraryBanner: document.getElementById('md-library-banner'),
    libraryGrid: document.getElementById('md-library-grid')
  };

  if (!els.dropzone) return;

  var appState = {
    identity: { authenticated: false, email: '', name: '', isAdmin: false },
    discs: [],
    limits: { discMaxBytes: 10485760, discMaxSeconds: 360, packLimitBytes: 262144000 },
    selectedColor: '#55ff55',
    editingSlug: null,
    confirmDeleteSlug: null,
    busy: false
  };

  function announce(text) {
    if (els.srStatus) els.srStatus.textContent = text;
  }

  function setDiscColor(hex) {
    var normalized = normalizeHex(hex, appState.selectedColor);
    appState.selectedColor = normalized;
    if (els.colorPicker) els.colorPicker.value = normalized;
    if (els.colorHex) els.colorHex.value = normalized;
    drawDiscPreview(els.discPreview, normalized);
    if (els.swatchGrid) {
      var btns = els.swatchGrid.querySelectorAll('.au-swatch-btn');
      btns.forEach(function (btn) {
        btn.classList.toggle('is-active', btn.dataset.hex === normalized);
      });
    }
  }

  if (els.swatchGrid) {
    DISC_SWATCHES.forEach(function (sw) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'au-swatch-btn';
      btn.style.backgroundColor = sw.hex;
      btn.title = sw.label;
      btn.setAttribute('aria-label', sw.label + ' (' + sw.hex + ')');
      btn.dataset.hex = sw.hex.toLowerCase();
      btn.addEventListener('click', function () {
        setDiscColor(sw.hex);
      });
      els.swatchGrid.appendChild(btn);
    });
  }
  setDiscColor('#55ff55');

  if (els.colorPicker) {
    els.colorPicker.addEventListener('input', function () {
      setDiscColor(els.colorPicker.value);
    });
  }
  if (els.colorHex) {
    els.colorHex.addEventListener('change', function () {
      setDiscColor(els.colorHex.value);
    });
  }

  var editor = studio.createEditor({
    canvas: document.getElementById('md-waveform-canvas'),
    startInput: document.getElementById('md-start-sec'),
    endInput: document.getElementById('md-end-sec'),
    volumeSlider: document.getElementById('md-volume-slider'),
    volumeValEl: document.getElementById('md-volume-val'),
    normalizeCheck: document.getElementById('md-normalize-check'),
    fadeCheck: document.getElementById('md-fade-check'),
    monoCheck: document.getElementById('md-mono-check'),
    playBtn: document.getElementById('md-play-btn'),
    readoutEl: document.getElementById('md-trim-readout'),
    maxSeconds: appState.limits.discMaxSeconds,
    maxBytes: appState.limits.discMaxBytes,
    forceMono: false,
    vbrQuality: 3.0,
    onChange: function (info) {
      if (els.publishBtn) {
        els.publishBtn.disabled = !info.hasAudio || info.overLimit || appState.busy;
      }
    }
  });

  studio.initTabs([els.tabStudio, els.tabLibrary], [els.panelStudio, els.panelLibrary]);

  function applyLimitsAndPack(data) {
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
    }
  }

  async function handleFileSelect(file) {
    if (!file) return;
    studio.showBanner(els.studioBanner, '', 'Decoding audio in your browser...');
    try {
      await editor.loadFile(file);
      if (els.editorLayout) els.editorLayout.hidden = false;
      var baseName = (file.name || 'custom_disc').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      if (els.titleInput && !els.titleInput.value.trim()) {
        els.titleInput.value = baseName.slice(0, 64);
      }
      if (els.artistInput && !els.artistInput.value.trim() && appState.identity.name) {
        els.artistInput.value = appState.identity.name.slice(0, 64);
      }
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

  if (els.publishForm) {
    els.publishForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (appState.busy) return;
      if (!appState.identity.authenticated) {
        studio.showBanner(els.studioBanner, 'warning', 'Please sign in first before publishing a music disc.');
        return;
      }

      var title = (els.titleInput ? els.titleInput.value : '').trim();
      var artist = (els.artistInput ? els.artistInput.value : '').trim();
      var comparatorOutput = parseInt(els.comparatorInput ? els.comparatorInput.value : '15', 10);
      if (!title) {
        studio.showBanner(els.studioBanner, 'error', 'Enter a track title before publishing.');
        return;
      }
      if (!Number.isInteger(comparatorOutput) || comparatorOutput < 0 || comparatorOutput > 15) {
        studio.showBanner(els.studioBanner, 'error', 'Comparator output must be an integer between 0 and 15.');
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
        if (els.publishBtn) els.publishBtn.disabled = !info.hasAudio || info.overLimit;
      }
    });
  }

  function renderLibrary() {
    if (!els.libraryGrid) return;
    var query = (els.librarySearch ? els.librarySearch.value : '').trim().toLowerCase();
    var mode = els.libraryFilter ? els.libraryFilter.value : 'all';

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
        studio.resetInlineAudioPlayers(els.libraryGrid, audio);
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
          row2.className = 'au-color-row';
          var eComp = document.createElement('input');
          eComp.type = 'number';
          eComp.className = 'pt-input';
          eComp.min = '0';
          eComp.max = '15';
          eComp.value = String(disc.comparatorOutput);
          eComp.style.maxWidth = '5.5rem';
          eComp.setAttribute('aria-label', 'Comparator output');

          var eColor = document.createElement('input');
          eColor.type = 'color';
          eColor.className = 'au-color-input';
          eColor.value = intToHex(disc.discColor);
          eColor.setAttribute('aria-label', 'Disc center color');

          row2.appendChild(eComp);
          row2.appendChild(eColor);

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
                  comparatorOutput: parseInt(eComp.value, 10),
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
          }

          card.appendChild(actions);
        }
      }

      els.libraryGrid.appendChild(card);
    });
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
    } catch (err) {
      studio.showBanner(els.libraryBanner, 'error', err.message || 'Failed to load server discs.');
    }
  }

  if (els.librarySearch) els.librarySearch.addEventListener('input', renderLibrary);
  if (els.libraryFilter) els.libraryFilter.addEventListener('change', renderLibrary);
  if (els.libraryRefresh) {
    els.libraryRefresh.addEventListener('click', function () {
      loadDiscs(true);
    });
  }

  (async function init() {
    appState.identity = await studio.checkIdentity(els.sessionCallout, '/account/music-discs/');
    if (appState.identity.authenticated) {
      await loadDiscs(false);
    }
  })();
})();
