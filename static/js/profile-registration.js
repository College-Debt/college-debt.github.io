(function () {
  'use strict';

  var PROFILE_API = '/api/profile';
  var state = {
    viewer: null,
    profile: null,
    accounts: [],
    editingId: null,
    busy: false,
    adminBusy: false
  };

  var sessionCallout = document.getElementById('pr-session-callout');
  var appEl = document.getElementById('pr-app');
  var bannerEl = document.getElementById('pr-banner');
  var srStatusEl = document.getElementById('pr-sr-status');

  var javaForm = document.getElementById('pr-java-form');
  var javaInput = document.getElementById('pr-java-input');
  var javaBadge = document.getElementById('pr-java-badge');
  var javaMeta = document.getElementById('pr-java-meta');
  var javaNameVal = document.getElementById('pr-java-name-val');
  var javaUuidVal = document.getElementById('pr-java-uuid-val');
  var javaSaveBtn = document.getElementById('pr-java-save');
  var javaClearBtn = document.getElementById('pr-java-clear');

  var bedrockForm = document.getElementById('pr-bedrock-form');
  var bedrockInput = document.getElementById('pr-bedrock-input');
  var bedrockBadge = document.getElementById('pr-bedrock-badge');
  var bedrockMeta = document.getElementById('pr-bedrock-meta');
  var bedrockTagVal = document.getElementById('pr-bedrock-tag-val');
  var bedrockXuidVal = document.getElementById('pr-bedrock-xuid-val');
  var bedrockUuidVal = document.getElementById('pr-bedrock-uuid-val');
  var bedrockSaveBtn = document.getElementById('pr-bedrock-save');
  var bedrockClearBtn = document.getElementById('pr-bedrock-clear');

  var adminSection = document.getElementById('pr-admin-section');
  var adminBannerEl = document.getElementById('pr-admin-banner');
  var adminRefreshBtn = document.getElementById('pr-admin-refresh');
  var adminAccountsCount = document.getElementById('pr-admin-accounts-count');
  var adminAccountsBody = document.getElementById('pr-admin-accounts-body');
  var adminAccountsEmpty = document.getElementById('pr-admin-accounts-empty');
  var adminAddForm = document.getElementById('pr-admin-add-form');
  var adminAddEmail = document.getElementById('pr-admin-add-email');
  var adminAddJava = document.getElementById('pr-admin-add-java');
  var adminAddBedrock = document.getElementById('pr-admin-add-bedrock');
  var adminAddNote = document.getElementById('pr-admin-add-note');
  var adminAddBtn = document.getElementById('pr-admin-add-btn');

  if (!appEl) return;

  function announce(msg) {
    if (srStatusEl) {
      srStatusEl.textContent = msg || '';
    }
  }

  function showBanner(type, message, target) {
    var el = target === 'admin' && adminBannerEl ? adminBannerEl : bannerEl;
    if (!el) return;
    el.className = 'pt-banner' + (type ? ' is-' + type : '');
    el.textContent = message;
    el.hidden = !message;
    announce(message);
  }

  function clearBanner(target) {
    if (target !== 'admin' && bannerEl) {
      bannerEl.hidden = true;
      bannerEl.textContent = '';
    }
    if (target !== 'main' && adminBannerEl) {
      adminBannerEl.hidden = true;
      adminBannerEl.textContent = '';
    }
  }

  function showSignedOut(message) {
    if (!sessionCallout) return;
    sessionCallout.textContent = '';
    var text = document.createTextNode((message || 'Sign in with your College Debt Microsoft account to manage your whitelist profile.') + ' ');
    var link = document.createElement('a');
    link.href = '/api/login?next=' + encodeURIComponent(window.location.pathname || '/account/profile-registration/');
    link.textContent = 'Sign in now';
    sessionCallout.appendChild(text);
    sessionCallout.appendChild(link);
    sessionCallout.hidden = false;
    appEl.hidden = true;
  }

  async function apiFetch(url, options) {
    var res = await fetch(url, Object.assign({ credentials: 'same-origin' }, options || {}));
    var data = null;
    try {
      data = await res.json();
    } catch (err) {}

    if (res.status === 401) {
      if (window.__cdNet && typeof window.__cdNet.clearAllAuth === 'function') {
        window.__cdNet.clearAllAuth();
      }
      showSignedOut('Your session has expired or you are not signed in.');
      throw new Error((data && data.error) || 'Authentication required.');
    }
    if (!res.ok) {
      var err = new Error((data && data.error) || 'Request failed (' + res.status + ').');
      err.offline = res.status === 503 && data && data.offline;
      throw err;
    }
    return data;
  }

  function isOffline() {
    return Boolean(window.__cdNet && window.__cdNet.isOffline());
  }

  function syncOfflineControls() {
    var offline = isOffline();
    if (window.__cdNet) {
      [javaInput, javaSaveBtn, javaClearBtn, bedrockInput, bedrockSaveBtn, bedrockClearBtn].forEach(function (el) {
        window.__cdNet.setOfflineDisabled(el, offline, 'Reconnect to update your whitelist profile.');
      });
      [adminRefreshBtn, adminAddBtn, adminAddEmail, adminAddJava, adminAddBedrock, adminAddNote].forEach(function (el) {
        window.__cdNet.setOfflineDisabled(el, offline, 'Reconnect to manage whitelist accounts.');
      });
      if (adminAccountsBody) {
        adminAccountsBody.querySelectorAll('button').forEach(function (btn) {
          window.__cdNet.setOfflineDisabled(btn, offline, 'Reconnect to edit or remove accounts.');
        });
      }
    }
    if (offline) {
      showBanner('warning', 'You are offline — viewing cached account data. Changes are disabled until reconnected.');
    }
  }

  function setBusy(busy) {
    state.busy = busy;
    var blocked = Boolean(state.profile && state.profile.isBlocked);
    var disabled = busy || blocked;
    [javaInput, javaSaveBtn, javaClearBtn, bedrockInput, bedrockSaveBtn, bedrockClearBtn].forEach(function (el) {
      if (el) el.disabled = disabled;
    });
    syncOfflineControls();
  }

  function createPencilIcon() {
    var icon = document.createElement('i');
    icon.className = 'fa-solid fa-pen';
    icon.setAttribute('aria-hidden', 'true');
    return icon;
  }

  function renderProfile(profile) {
    state.profile = profile;
    appEl.hidden = false;
    if (sessionCallout) sessionCallout.hidden = true;

    var blocked = Boolean(profile && profile.isBlocked);
    if (blocked) {
      showBanner('error', 'Your account is currently blocked from whitelist registration. Contact a server admin if you believe this is a mistake.');
    }

    var hasJava = Boolean(profile && profile.javaUuid);
    if (javaInput && document.activeElement !== javaInput) {
      javaInput.value = hasJava ? (profile.javaName || '') : '';
    }
    if (javaBadge) {
      javaBadge.textContent = blocked ? 'Blocked' : (hasJava ? 'Registered' : 'Not linked');
      javaBadge.className = 'pr-badge' + (blocked ? ' is-blocked' : (hasJava ? ' is-linked' : ''));
    }
    if (javaMeta && javaNameVal && javaUuidVal) {
      javaMeta.hidden = !hasJava;
      javaNameVal.textContent = hasJava ? (profile.javaName || '') : '';
      javaUuidVal.textContent = hasJava ? (profile.javaUuid || '') : '';
    }
    if (javaClearBtn) {
      javaClearBtn.hidden = !hasJava;
    }

    var hasBedrock = Boolean(profile && profile.bedrockFloodgateUuid);
    if (bedrockInput && document.activeElement !== bedrockInput) {
      bedrockInput.value = hasBedrock ? (profile.bedrockGamertag || '') : '';
    }
    if (bedrockBadge) {
      bedrockBadge.textContent = blocked ? 'Blocked' : (hasBedrock ? 'Registered' : 'Not linked');
      bedrockBadge.className = 'pr-badge' + (blocked ? ' is-blocked' : (hasBedrock ? ' is-linked' : ''));
    }
    if (bedrockMeta && bedrockTagVal && bedrockXuidVal && bedrockUuidVal) {
      bedrockMeta.hidden = !hasBedrock;
      bedrockTagVal.textContent = hasBedrock ? (profile.bedrockGamertag || '') : '';
      bedrockXuidVal.textContent = hasBedrock ? (profile.bedrockXuid || '') : '';
      bedrockUuidVal.textContent = hasBedrock ? (profile.bedrockFloodgateUuid || '') : '';
    }
    if (bedrockClearBtn) {
      bedrockClearBtn.hidden = !hasBedrock;
    }

    setBusy(state.busy);
  }

  function buildEditRow(acc) {
    var tr = document.createElement('tr');
    tr.className = 'pr-edit-row';

    var td = document.createElement('td');
    td.colSpan = 5;

    var form = document.createElement('form');
    form.className = 'pr-inline-edit-form';
    form.noValidate = true;

    function addField(idSuffix, labelText, type, val, placeholder, maxLen) {
      var wrap = document.createElement('div');
      wrap.className = 'pr-override-field';
      var lbl = document.createElement('label');
      var inputId = 'pr-edit-' + acc.id + '-' + idSuffix;
      lbl.setAttribute('for', inputId);
      lbl.className = 'pt-field-label';
      lbl.textContent = labelText;

      var input = document.createElement('input');
      input.type = type;
      input.id = inputId;
      input.className = 'pt-input pt-input-compact';
      input.maxLength = maxLen;
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.placeholder = placeholder;
      input.value = val || '';

      wrap.appendChild(lbl);
      wrap.appendChild(input);
      form.appendChild(wrap);
      return input;
    }

    var emailInput = addField('email', 'Member Email (optional)', 'email', acc.email, 'Unlinked if blank', 254);
    var javaEditInput = addField('java', 'Java Username', 'text', acc.javaName, 'Java username', 16);
    var bedEditInput = addField('bedrock', 'Xbox Gamertag', 'text', acc.bedrockGamertag, 'Xbox Gamertag', 16);
    var noteInput = addField('note', 'Note', 'text', acc.note, 'Optional note', 120);

    var actWrap = document.createElement('div');
    actWrap.className = 'pr-inline-edit-actions';

    var saveBtn = document.createElement('button');
    saveBtn.type = 'submit';
    saveBtn.className = 'pt-btn pt-btn-xs pt-btn-primary';
    saveBtn.textContent = 'Save';

    var cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'pt-btn pt-btn-xs';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', function () {
      state.editingId = null;
      renderAdminAccounts();
    });

    actWrap.appendChild(saveBtn);
    actWrap.appendChild(cancelBtn);
    form.appendChild(actWrap);

    form.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        state.editingId = null;
        renderAdminAccounts();
      }
    });

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (state.adminBusy) return;
      clearBanner('admin');
      state.adminBusy = true;
      saveBtn.disabled = true;
      try {
        var nextEmail = emailInput.value.trim() || null;
        var nextJava = javaEditInput.value.trim();
        var nextBed = bedEditInput.value.trim();
        var payload = {
          email: nextEmail,
          note: noteInput.value.trim()
        };
        if (nextJava.toLowerCase() !== (acc.javaName || '').toLowerCase()) {
          payload.javaUsername = nextJava || null;
        }
        if (nextBed.toLowerCase() !== (acc.bedrockGamertag || '').toLowerCase()) {
          payload.bedrockGamertag = nextBed || null;
        }

        await apiFetch(PROFILE_API + '/admin/accounts/' + encodeURIComponent(acc.id), {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        state.editingId = null;
        await Promise.all([loadProfile(), loadAdminData()]);
        showBanner('success', 'Saved account changes.', 'admin');
      } catch (err) {
        showBanner('error', err.message || 'Failed to update account.', 'admin');
      } finally {
        state.adminBusy = false;
        saveBtn.disabled = false;
      }
    });

    td.appendChild(form);
    tr.appendChild(td);
    return tr;
  }

  function renderAdminAccounts() {
    if (!adminAccountsBody) return;
    var accounts = state.accounts || [];
    if (adminAccountsCount) adminAccountsCount.textContent = String(accounts.length);
    adminAccountsBody.textContent = '';
    if (adminAccountsEmpty) adminAccountsEmpty.hidden = accounts.length > 0;

    accounts.forEach(function (acc) {
      if (state.editingId === acc.id) {
        adminAccountsBody.appendChild(buildEditRow(acc));
        return;
      }

      var tr = document.createElement('tr');

      var emailTd = document.createElement('td');
      var emailStack = document.createElement('div');
      emailStack.className = 'pr-cell-stack';
      if (acc.email) {
        var emailSpan = document.createElement('span');
        emailSpan.textContent = acc.email;
        emailStack.appendChild(emailSpan);
      } else {
        var unlinkedSpan = document.createElement('span');
        unlinkedSpan.className = 'pr-unlinked-email';
        unlinkedSpan.textContent = 'No email attached';
        emailStack.appendChild(unlinkedSpan);
      }
      if (acc.note) {
        var noteSub = document.createElement('span');
        noteSub.className = 'pr-cell-sub';
        noteSub.textContent = acc.note;
        emailStack.appendChild(noteSub);
      }
      emailTd.appendChild(emailStack);
      tr.appendChild(emailTd);

      var javaTd = document.createElement('td');
      if (acc.javaName) {
        var jStack = document.createElement('div');
        jStack.className = 'pr-cell-stack';
        var jName = document.createElement('span');
        jName.textContent = acc.javaName;
        var jUuid = document.createElement('code');
        jUuid.className = 'pr-cell-sub';
        jUuid.textContent = acc.javaUuid || '';
        jStack.appendChild(jName);
        jStack.appendChild(jUuid);
        javaTd.appendChild(jStack);
      } else {
        javaTd.textContent = '—';
      }
      tr.appendChild(javaTd);

      var bedTd = document.createElement('td');
      if (acc.bedrockGamertag) {
        var bStack = document.createElement('div');
        bStack.className = 'pr-cell-stack';
        var bName = document.createElement('span');
        bName.textContent = acc.bedrockGamertag;
        var bUuid = document.createElement('code');
        bUuid.className = 'pr-cell-sub';
        bUuid.textContent = acc.bedrockFloodgateUuid || '';
        bStack.appendChild(bName);
        bStack.appendChild(bUuid);
        bedTd.appendChild(bStack);
      } else {
        bedTd.textContent = '—';
      }
      tr.appendChild(bedTd);

      var statusTd = document.createElement('td');
      var badge = document.createElement('span');
      badge.className = 'pr-badge ' + (acc.isBlocked ? 'is-blocked' : 'is-linked');
      badge.textContent = acc.isBlocked ? 'Blocked' : 'Active';
      statusTd.appendChild(badge);
      tr.appendChild(statusTd);

      var actionsTd = document.createElement('td');
      var actWrap = document.createElement('div');
      actWrap.className = 'pr-actions';

      var editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'pt-btn pt-btn-xs pr-btn-icon';
      editBtn.setAttribute('aria-label', 'Edit ' + (acc.javaName || acc.bedrockGamertag || acc.email || 'account'));
      editBtn.title = 'Edit';
      editBtn.appendChild(createPencilIcon());
      editBtn.addEventListener('click', function () {
        state.editingId = acc.id;
        renderAdminAccounts();
      });

      var blockBtn = document.createElement('button');
      blockBtn.type = 'button';
      blockBtn.className = 'pt-btn pt-btn-xs';
      blockBtn.textContent = acc.isBlocked ? 'Unblock' : 'Block';
      blockBtn.addEventListener('click', function () {
        toggleBlockAccount(acc);
      });

      var delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'pt-btn pt-btn-xs pt-btn-danger-outline';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', function () {
        deleteAdminAccountRow(acc);
      });

      actWrap.appendChild(editBtn);
      actWrap.appendChild(blockBtn);
      actWrap.appendChild(delBtn);
      actionsTd.appendChild(actWrap);
      tr.appendChild(actionsTd);

      adminAccountsBody.appendChild(tr);
    });
    syncOfflineControls();
  }

  async function loadAdminData() {
    if (!state.viewer || !state.viewer.isAdmin || !adminSection) return;
    adminSection.hidden = false;
    try {
      var data = await apiFetch(PROFILE_API + '/admin');
      state.accounts = (data && data.accounts) || [];
      renderAdminAccounts();
    } catch (err) {
      showBanner('error', err.message || 'Failed to load admin accounts list.', 'admin');
    }
  }

  async function toggleBlockAccount(acc) {
    if (state.adminBusy) return;
    clearBanner('admin');
    state.adminBusy = true;
    var nextBlocked = !acc.isBlocked;
    var label = acc.email || acc.javaName || acc.bedrockGamertag || 'account';
    try {
      await apiFetch(PROFILE_API + '/admin/accounts/' + encodeURIComponent(acc.id), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isBlocked: nextBlocked })
      });
      await Promise.all([loadProfile(), loadAdminData()]);
      showBanner('success', (nextBlocked ? 'Blocked ' : 'Unblocked ') + label + '.', 'admin');
    } catch (err) {
      showBanner('error', err.message || 'Failed to update block status.', 'admin');
    } finally {
      state.adminBusy = false;
    }
  }

  async function deleteAdminAccountRow(acc) {
    if (state.adminBusy) return;
    clearBanner('admin');
    state.adminBusy = true;
    var label = acc.email || acc.javaName || acc.bedrockGamertag || 'account';
    try {
      await apiFetch(PROFILE_API + '/admin/accounts/' + encodeURIComponent(acc.id), {
        method: 'DELETE'
      });
      if (state.editingId === acc.id) state.editingId = null;
      await Promise.all([loadProfile(), loadAdminData()]);
      showBanner('success', 'Removed ' + label + '.', 'admin');
    } catch (err) {
      showBanner('error', err.message || 'Failed to delete account.', 'admin');
    } finally {
      state.adminBusy = false;
    }
  }

  async function saveFields(payload, successMsg) {
    if (state.busy) return;
    clearBanner();
    setBusy(true);
    try {
      var data = await apiFetch(PROFILE_API, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (data && data.viewer) state.viewer = data.viewer;
      if (data && data.profile) renderProfile(data.profile);
      showBanner('success', successMsg);
      if (state.viewer && state.viewer.isAdmin) {
        loadAdminData();
      }
    } catch (err) {
      showBanner('error', err.message || 'Failed to save profile.');
    } finally {
      setBusy(false);
    }
  }

  function hasAdminHint() {
    try {
      if (sessionStorage.getItem('collegedebt_auth_hint') === '0') return false;
      var raw = sessionStorage.getItem('collegedebt_session_hint');
      if (!raw) return false;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.ts !== 'number') return false;
      var age = Date.now() - parsed.ts;
      return age >= 0 && age < 900000 && parsed.isAdmin === true;
    } catch (err) {
      return false;
    }
  }

  async function loadProfile() {
    try {
      var data = await apiFetch(PROFILE_API);
      state.viewer = data.viewer || null;
      renderProfile(data.profile || {});
      if (state.viewer && state.viewer.isAdmin) {
        loadAdminData();
      }
    } catch (err) {
      if (!sessionCallout || sessionCallout.hidden) {
        showBanner('error', err.message || 'Unable to load registration status.');
      }
    }
  }

  async function loadInitialProfile() {
    if (!hasAdminHint() || !adminSection) {
      await loadProfile();
      return;
    }

    try {
      var results = await Promise.all([
        apiFetch(PROFILE_API),
        apiFetch(PROFILE_API + '/admin').catch(function () { return null; })
      ]);
      var profileData = results[0];
      var adminData = results[1];
      state.viewer = profileData.viewer || null;
      renderProfile(profileData.profile || {});
      if (state.viewer && state.viewer.isAdmin) {
        adminSection.hidden = false;
        if (adminData && Array.isArray(adminData.accounts)) {
          state.accounts = adminData.accounts;
          renderAdminAccounts();
        } else {
          loadAdminData();
        }
      } else {
        adminSection.hidden = true;
      }
    } catch (err) {
      if (!sessionCallout || sessionCallout.hidden) {
        showBanner('error', err.message || 'Unable to load registration status.');
      }
    }
  }

  if (javaForm) {
    javaForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var val = javaInput ? javaInput.value.trim() : '';
      if (!val) {
        showBanner('error', 'Enter a Minecraft Java username or use Remove to clear it.');
        if (javaInput) javaInput.focus();
        return;
      }
      saveFields({ javaUsername: val }, 'Minecraft Java username saved. The server whitelist syncs within ~60 seconds.');
    });
  }

  if (javaClearBtn) {
    javaClearBtn.addEventListener('click', function () {
      saveFields({ javaUsername: null }, 'Minecraft Java username removed from your profile.');
    });
  }

  if (bedrockForm) {
    bedrockForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var val = bedrockInput ? bedrockInput.value.trim() : '';
      if (!val) {
        showBanner('error', 'Enter an Xbox Gamertag or use Remove to clear it.');
        if (bedrockInput) bedrockInput.focus();
        return;
      }
      saveFields({ bedrockGamertag: val }, 'Xbox Gamertag saved. Floodgate whitelist entry will sync automatically.');
    });
  }

  if (bedrockClearBtn) {
    bedrockClearBtn.addEventListener('click', function () {
      saveFields({ bedrockGamertag: null }, 'Xbox Gamertag removed from your profile.');
    });
  }

  if (adminRefreshBtn) {
    adminRefreshBtn.addEventListener('click', loadAdminData);
  }

  if (adminAddForm) {
    adminAddForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (state.adminBusy) return;
      clearBanner('admin');
      var email = adminAddEmail ? adminAddEmail.value.trim() : '';
      var javaUsername = adminAddJava ? adminAddJava.value.trim() : '';
      var bedrockGamertag = adminAddBedrock ? adminAddBedrock.value.trim() : '';
      var note = adminAddNote ? adminAddNote.value.trim() : '';

      if (!javaUsername && !bedrockGamertag) {
        showBanner('error', 'Enter a Minecraft Java username or Xbox Gamertag.', 'admin');
        if (adminAddJava) adminAddJava.focus();
        return;
      }

      state.adminBusy = true;
      if (adminAddBtn) adminAddBtn.disabled = true;
      try {
        var res = await apiFetch(PROFILE_API + '/admin/accounts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: email || undefined,
            javaUsername: javaUsername || undefined,
            bedrockGamertag: bedrockGamertag || undefined,
            note: note
          })
        });
        if (adminAddEmail) adminAddEmail.value = '';
        if (adminAddJava) adminAddJava.value = '';
        if (adminAddBedrock) adminAddBedrock.value = '';
        if (adminAddNote) adminAddNote.value = '';
        await Promise.all([loadProfile(), loadAdminData()]);
        var savedAcc = res && res.account;
        var label = savedAcc ? (savedAcc.email || savedAcc.javaName || savedAcc.bedrockGamertag) : (javaUsername || bedrockGamertag);
        showBanner('success', 'Saved whitelist account for ' + label + '.', 'admin');
      } catch (err) {
        showBanner('error', err.message || 'Failed to save account.', 'admin');
      } finally {
        state.adminBusy = false;
        if (adminAddBtn) adminAddBtn.disabled = false;
      }
    });
  }

  window.addEventListener('collegedebt:netchange', function (e) {
    var offline = Boolean(e && e.detail && e.detail.offline);
    if (!offline) {
      clearBanner();
      syncOfflineControls();
      loadInitialProfile();
    } else {
      syncOfflineControls();
    }
  });

  syncOfflineControls();
  loadInitialProfile();
})();
