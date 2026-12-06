(function () {
  'use strict';

  var studio = window.__cdAudioStudio;
  if (!studio) return;

  var RANGE_OPTIONS = [
    { value: '64', label: 'Short (64 blocks)' },
    { value: '128', label: 'Medium (128 blocks)' },
    { value: '256', label: 'Vanilla (256 blocks)' }
  ];

  var els = {
    sessionCallout: document.getElementById('gh-session-callout'),
    packBanner: document.getElementById('gh-pack-banner'),
    srStatus: document.getElementById('gh-sr-status'),
    tabStudio: document.getElementById('gh-tab-studio'),
    tabLibrary: document.getElementById('gh-tab-library'),
    panelStudio: document.getElementById('gh-panel-studio'),
    panelLibrary: document.getElementById('gh-panel-library'),
    libraryCount: document.getElementById('gh-library-count'),
    dropzone: document.getElementById('gh-dropzone'),
    dropzoneHint: document.getElementById('gh-dropzone-hint'),
    fileInput: document.getElementById('gh-file-input'),
    editorLayout: document.getElementById('gh-editor-layout'),
    publishCard: document.getElementById('gh-publish-card'),
    publishSummary: document.getElementById('gh-publish-summary'),
    publishForm: document.getElementById('gh-publish-form'),
    titleInput: document.getElementById('gh-title-input'),
    cooldownMount: document.getElementById('gh-cooldown-mount'),
    rangeMount: document.getElementById('gh-range-mount'),
    publishBtn: document.getElementById('gh-publish-btn'),
    studioBanner: document.getElementById('gh-studio-banner'),
    librarySearch: document.getElementById('gh-library-search'),
    libraryFilterMount: document.getElementById('gh-library-filter-mount'),
    libraryRefresh: document.getElementById('gh-library-refresh'),
    libraryBanner: document.getElementById('gh-library-banner'),
    libraryGrid: document.getElementById('gh-library-grid')
  };

  if (!els.dropzone) return;

  var appState = {
    identity: { authenticated: false, email: '', name: '', isAdmin: false },
    horns: [],
    limits: { hornMaxBytes: 524288, hornMaxSeconds: 10, packLimitBytes: 262144000 },
    useDuration: 7.0,
    range: '256',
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
    var title = (els.titleInput ? els.titleInput.value : '').trim() || 'Untitled Goat Horn';
    if (!info || !info.hasAudio) {
      els.publishSummary.textContent = 'Ready to publish';
      return;
    }
    els.publishSummary.textContent = title + ' (' + studio.formatDuration(info.trimDuration) + ') ready to publish';
  }

  var cooldownStepper = null;
  if (els.cooldownMount) {
    cooldownStepper = studio.createStepper({
      min: 0.5,
      max: 30.0,
      step: 0.5,
      decimals: 1,
      suffix: 's',
      wide: true,
      value: appState.useDuration,
      labelId: 'gh-cooldown-label',
      label: 'Cooldown duration',
      onChange: function (val) {
        appState.useDuration = val;
      }
    });
    els.cooldownMount.appendChild(cooldownStepper.el);
  }

  if (els.rangeMount) {
    var rangeDropdown = studio.createDropdown({
      id: 'gh-range-select',
      labelId: 'gh-range-label',
      value: appState.range,
      options: RANGE_OPTIONS,
      onChange: function (val) {
        appState.range = val;
      }
    });
    els.rangeMount.appendChild(rangeDropdown.el);
  }

  if (els.libraryFilterMount) {
    var filterDropdown = studio.createDropdown({
      id: 'gh-library-filter',
      labelId: 'gh-library-filter-label',
      value: 'all',
      options: [
        { value: 'all', label: 'All horns' },
        { value: 'mine', label: 'My horns' }
      ],
      onChange: function (val) {
        appState.filterMode = val;
        renderLibrary();
      }
    });
    els.libraryFilterMount.appendChild(filterDropdown.el);
  }

  var editor = studio.createEditor({
    canvas: document.getElementById('gh-waveform-canvas'),
    seekRail: document.getElementById('gh-seek-rail'),
    seekPin: document.getElementById('gh-seek-pin'),
    seekLine: document.getElementById('gh-seek-line'),
    startMount: document.getElementById('gh-start-mount'),
    endMount: document.getElementById('gh-end-mount'),
    startInputId: 'gh-start-sec',
    endInputId: 'gh-end-sec',
    startLabelId: 'gh-start-label',
    endLabelId: 'gh-end-label',
    trimStep: 0.2,
    seekStep: 1.0,
    volumeSlider: document.getElementById('gh-volume-slider'),
    volumeValEl: document.getElementById('gh-volume-val'),
    normalizeCheck: document.getElementById('gh-normalize-check'),
    fadeCheck: document.getElementById('gh-fade-check'),
    stepBackBtn: document.getElementById('gh-step-back-btn'),
    rewindBtn: document.getElementById('gh-rewind-btn'),
    playBtn: document.getElementById('gh-play-btn'),
    forwardBtn: document.getElementById('gh-forward-btn'),
    repeatBtn: document.getElementById('gh-repeat-btn'),
    readoutEl: document.getElementById('gh-trim-readout'),
    maxSeconds: appState.limits.hornMaxSeconds,
    maxBytes: appState.limits.hornMaxBytes,
    mediaAlbum: 'College Debt SMP \u00b7 Goat Horns',
    forceMono: true,
    vbrQuality: 3.0,
    onChange: function (info) {
      updatePublishSummary(info);
      if (els.publishBtn) {
        els.publishBtn.disabled = !info.hasAudio || info.overLimit || appState.busy;
        if (window.__cdNet) {
          window.__cdNet.setOfflineDisabled(els.publishBtn, window.__cdNet.isOffline(), 'Reconnect to publish goat horns.');
        }
      }
    }
  });

  function syncMediaMeta() {
    editor.setMetadata({
      title: els.titleInput ? els.titleInput.value : '',
      artist: appState.identity.name || 'College Debt SMP',
      album: 'College Debt SMP \u00b7 Goat Horns'
    });
  }

  if (els.titleInput) {
    els.titleInput.addEventListener('input', function () {
      updatePublishSummary(editor.getInfo());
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
        maxSeconds: Number(data.limits.hornMaxSeconds) || 10,
        maxBytes: Number(data.limits.hornMaxBytes) || 524288
      });
      if (els.dropzoneHint) {
        els.dropzoneHint.textContent =
          'MP3, WAV, OGG, M4A, or FLAC \u00b7 Up to ' +
          appState.limits.hornMaxSeconds +
          ' seconds (' +
          studio.formatBytes(appState.limits.hornMaxBytes) +
          ' .ogg max) \u00b7 Mono Ogg Vorbis';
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
      var baseName = (file.name || 'custom_horn').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      if (els.titleInput) {
        els.titleInput.value = baseName.slice(0, 64);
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

  async function publishHorn() {
    if (appState.busy) return;
    if (!appState.identity.authenticated) {
      studio.showBanner(els.studioBanner, 'warning', 'Please sign in first before publishing a goat horn.');
      return;
    }

    var title = (els.titleInput ? els.titleInput.value : '').trim();
    var useDuration = cooldownStepper ? cooldownStepper.getValue() : appState.useDuration;
    var range = parseFloat(appState.range);
    if (!title) {
      studio.showBanner(els.studioBanner, 'error', 'Enter a horn call name before publishing.');
      return;
    }

    appState.busy = true;
    if (els.publishBtn) els.publishBtn.disabled = true;
    editor.stopPlayback();

    try {
      var encoded = await editor.exportOggBlob(function (msg) {
        studio.showBanner(els.studioBanner, '', msg);
      });

      studio.showBanner(els.studioBanner, '', 'Uploading Ogg Vorbis clip to server packs...');
      var form = new FormData();
      form.append('audio', new File([encoded.blob], title + '.ogg', { type: 'audio/ogg' }));
      form.append(
        'metadata',
        JSON.stringify({
          title: title,
          useDuration: useDuration,
          range: range,
          filenameHint: title
        }),
      );

      var res = await fetch('/api/goat-horns', {
        method: 'POST',
        credentials: 'same-origin',
        body: form
      });
      var body = await res.json().catch(function () { return {}; });
      if (!res.ok) {
        throw new Error(body.error || 'Failed to publish goat horn.');
      }

      applyLimitsAndPack(body);
      if (body.horn) {
        appState.horns.unshift(body.horn);
        renderLibrary();
      }
      studio.showBanner(
        els.studioBanner,
        'success',
        'Published "' + title + '" (' + studio.formatDuration(encoded.durationSeconds) + '). Both pack releases have been triggered and will apply in-game after the next server restart.',
      );
      announce('Published goat horn ' + title);
    } catch (err) {
      studio.showBanner(els.studioBanner, 'error', err.message || 'Publish failed.');
    } finally {
      appState.busy = false;
      var info = editor.getInfo();
      if (els.publishBtn) {
        els.publishBtn.disabled = !info.hasAudio || info.overLimit;
        if (window.__cdNet) {
          window.__cdNet.setOfflineDisabled(els.publishBtn, window.__cdNet.isOffline(), 'Reconnect to publish goat horns.');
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
      publishHorn().catch(function () {});
    });
  }

  function renderLibrary() {
    if (!els.libraryGrid) return;
    var query = (els.librarySearch ? els.librarySearch.value : '').trim().toLowerCase();
    var mode = appState.filterMode;

    var filtered = appState.horns.filter(function (h) {
      if (mode === 'mine' && h.submittedBy !== appState.identity.email) return false;
      if (!query) return true;
      return (
        (h.title || '').toLowerCase().includes(query) ||
        (h.submittedBy || '').toLowerCase().includes(query)
      );
    });

    if (els.libraryCount) {
      els.libraryCount.textContent = String(appState.horns.length);
      els.libraryCount.hidden = appState.horns.length === 0;
    }

    els.libraryGrid.innerHTML = '';
    if (filtered.length === 0) {
      var empty = document.createElement('p');
      empty.className = 'au-field-hint';
      empty.textContent = appState.horns.length === 0 ? 'No custom goat horns published yet.' : 'No goat horns match your filter.';
      els.libraryGrid.appendChild(empty);
      return;
    }

    filtered.forEach(function (horn) {
      var card = document.createElement('article');
      card.className = 'pt-card au-lib-card';

      var head = document.createElement('div');
      head.className = 'au-lib-head';

      var iconWrap = document.createElement('span');
      iconWrap.className = 'site-account-avatar is-signed-in';
      iconWrap.style.width = '40px';
      iconWrap.style.height = '40px';
      iconWrap.innerHTML = '<i class="fa-solid fa-bullhorn" aria-hidden="true"></i>';

      var titleWrap = document.createElement('div');
      titleWrap.className = 'au-lib-title-wrap';
      var h3 = document.createElement('h3');
      h3.className = 'au-lib-title';
      h3.textContent = horn.title;
      var sub = document.createElement('p');
      sub.className = 'au-lib-sub';
      sub.textContent = horn.submittedBy || 'College Debt SMP';
      titleWrap.appendChild(h3);
      titleWrap.appendChild(sub);

      head.appendChild(iconWrap);
      head.appendChild(titleWrap);
      card.appendChild(head);

      var meta = document.createElement('div');
      meta.className = 'au-lib-meta';
      meta.innerHTML =
        '<span>Clip: ' +
        studio.formatDuration(horn.durationSeconds) +
        '</span><span>Cooldown: ' +
        horn.useDuration +
        's</span><span>Range: ' +
        horn.range +
        ' blocks</span><span>' +
        studio.formatBytes(horn.audioBytes) +
        '</span>';
      card.appendChild(meta);

      var audio = document.createElement('audio');
      audio.className = 'au-lib-player';
      audio.controls = true;
      audio.preload = 'none';
      audio.src = horn.audioUrl;
      audio.addEventListener('play', function () {
        editor.stopPlayback();
        studio.resetInlineAudioPlayers(els.libraryGrid, audio);
        studio.setSystemMediaMetadata({
          title: horn.title,
          artist: horn.submittedBy || 'College Debt SMP',
          album: 'College Debt SMP \u00b7 Goat Horns'
        });
      });
      card.appendChild(audio);

      if (horn.canEdit) {
        if (appState.editingSlug === horn.slug) {
          var editForm = document.createElement('form');
          editForm.className = 'au-lib-edit-form';
          var eTitle = document.createElement('input');
          eTitle.type = 'text';
          eTitle.className = 'pt-input';
          eTitle.maxLength = 64;
          eTitle.value = horn.title;
          eTitle.setAttribute('aria-label', 'Edit horn name');

          var row2 = document.createElement('div');
          row2.className = 'au-trim-inputs';
          row2.style.marginTop = '0';

          var eCooldownStepper = studio.createStepper({
            min: 0.5,
            max: 30.0,
            step: 0.5,
            decimals: 1,
            suffix: 's',
            wide: true,
            value: horn.useDuration,
            label: 'Cooldown seconds'
          });

          var eRangeDropdown = studio.createDropdown({
            id: 'gh-edit-range-' + horn.slug,
            value: String(horn.range),
            options: [
              { value: '64', label: '64 blocks' },
              { value: '128', label: '128 blocks' },
              { value: '256', label: '256 blocks' }
            ]
          });

          row2.appendChild(eCooldownStepper.el);
          row2.appendChild(eRangeDropdown.el);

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
          editForm.appendChild(row2);
          editForm.appendChild(btns);

          editForm.addEventListener('submit', async function (ev) {
            ev.preventDefault();
            try {
              saveBtn.disabled = true;
              var res = await fetch('/api/goat-horns/' + encodeURIComponent(horn.slug), {
                method: 'PATCH',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  title: eTitle.value.trim(),
                  useDuration: eCooldownStepper.getValue(),
                  range: parseFloat(eRangeDropdown.getValue())
                })
              });
              var body = await res.json().catch(function () { return {}; });
              if (!res.ok) throw new Error(body.error || 'Update failed.');
              if (body.horn) {
                appState.horns = appState.horns.map(function (item) {
                  return item.slug === horn.slug ? body.horn : item;
                });
              }
              appState.editingSlug = null;
              studio.showBanner(els.libraryBanner, 'success', 'Updated "' + eTitle.value.trim() + '".');
              renderLibrary();
            } catch (err) {
              studio.showBanner(els.libraryBanner, 'error', err.message || 'Could not update horn.');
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
            appState.editingSlug = horn.slug;
            appState.confirmDeleteSlug = null;
            renderLibrary();
          });

          if (appState.confirmDeleteSlug === horn.slug) {
            var confirmBtn = document.createElement('button');
            confirmBtn.type = 'button';
            confirmBtn.className = 'pt-btn pt-btn-danger';
            confirmBtn.textContent = 'Confirm Delete';
            confirmBtn.addEventListener('click', async function () {
              try {
                confirmBtn.disabled = true;
                var res = await fetch('/api/goat-horns/' + encodeURIComponent(horn.slug), {
                  method: 'DELETE',
                  credentials: 'same-origin'
                });
                var body = await res.json().catch(function () { return {}; });
                if (!res.ok) throw new Error(body.error || 'Delete failed.');
                applyLimitsAndPack(body);
                appState.horns = appState.horns.filter(function (item) {
                  return item.slug !== horn.slug;
                });
                appState.confirmDeleteSlug = null;
                studio.showBanner(els.libraryBanner, 'success', 'Removed "' + horn.title + '".');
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
              appState.confirmDeleteSlug = horn.slug;
              appState.editingSlug = null;
              renderLibrary();
            });
            actions.appendChild(editBtn);
            actions.appendChild(delBtn);
            if (window.__cdNet && window.__cdNet.isOffline()) {
              window.__cdNet.setOfflineDisabled(editBtn, true, 'Reconnect to edit goat horns.');
              window.__cdNet.setOfflineDisabled(delBtn, true, 'Reconnect to delete goat horns.');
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
      window.__cdNet.setOfflineDisabled(els.publishBtn, offline, 'Reconnect to publish goat horns.');
      window.__cdNet.setOfflineDisabled(els.libraryRefresh, offline, 'Reconnect to refresh from GitHub.');
    }
    if (offline) {
      studio.showBanner(els.studioBanner, 'warning', 'You are offline — local trimming & preview work, but publishing is disabled until reconnected.');
      studio.showBanner(els.libraryBanner, 'warning', 'You are offline — showing cached goat horns in read-only mode.');
    } else {
      studio.hideBanner(els.studioBanner);
      studio.hideBanner(els.libraryBanner);
    }
  }

  async function loadHorns(refresh) {
    try {
      var res = await fetch('/api/goat-horns' + (refresh ? '?refresh=1' : ''), {
        credentials: 'same-origin',
        redirect: 'manual'
      });
      if (res.type === 'opaqueredirect' || res.status === 401) return;
      if (!res.ok) throw new Error('Failed to load goat horns.');
      var data = await res.json();
      applyLimitsAndPack(data);
      appState.horns = Array.isArray(data.horns) ? data.horns : [];
      renderLibrary();
      syncOfflineUI();
    } catch (err) {
      if (window.__cdNet && window.__cdNet.isOffline()) {
        syncOfflineUI();
      } else {
        studio.showBanner(els.libraryBanner, 'error', err.message || 'Failed to load server goat horns.');
      }
    }
  }

  if (els.librarySearch) els.librarySearch.addEventListener('input', renderLibrary);
  if (els.libraryRefresh) {
    els.libraryRefresh.addEventListener('click', function () {
      loadHorns(true);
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
      loadHorns(false);
    }
  });

  syncOfflineUI();

  (async function init() {
    var tasks = [studio.checkIdentity(els.sessionCallout, '/account/goat-horns/')];
    var authHint = '';
    try {
      authHint = sessionStorage.getItem('collegedebt_auth_hint') || '';
      if (!authHint && localStorage.getItem('collegedebt_auth_snapshot')) {
        authHint = '1';
      }
    } catch (e) {}
    if (authHint !== '0') {
      tasks.push(loadHorns(false));
    }
    var results = await Promise.all(tasks);
    appState.identity = results[0];
    if (appState.identity.authenticated && authHint === '0') {
      await loadHorns(false);
    }
    syncOfflineUI();
  })();
})();
