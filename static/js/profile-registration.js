(function () {
  'use strict';

  var PROFILE_API = '/api/profile';
  var state = {
    viewer: null,
    profile: null,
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
  var adminRefreshBtn = document.getElementById('pr-admin-refresh');
  var adminProfilesCount = document.getElementById('pr-admin-profiles-count');
  var adminProfilesBody = document.getElementById('pr-admin-profiles-body');
  var adminProfilesEmpty = document.getElementById('pr-admin-profiles-empty');
  var adminOverridesCount = document.getElementById('pr-admin-overrides-count');
  var adminOverridesBody = document.getElementById('pr-admin-overrides-body');
  var adminOverridesEmpty = document.getElementById('pr-admin-overrides-empty');
  var overrideForm = document.getElementById('pr-override-form');
  var overrideEmailInput = document.getElementById('pr-override-email');
  var overrideJavaInput = document.getElementById('pr-override-java');
  var overrideBedrockInput = document.getElementById('pr-override-bedrock');
  var overrideNoteInput = document.getElementById('pr-override-note');
  var overrideAddBtn = document.getElementById('pr-override-add');

  if (!appEl) return;

  function announce(msg) {
    if (srStatusEl) {
      srStatusEl.textContent = msg || '';
    }
  }

  function showBanner(type, message) {
    if (!bannerEl) return;
    bannerEl.className = 'pt-banner' + (type ? ' is-' + type : '');
    bannerEl.textContent = message;
    bannerEl.hidden = !message;
    announce(message);
  }

  function clearBanner() {
    if (!bannerEl) return;
    bannerEl.hidden = true;
    bannerEl.textContent = '';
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
      showSignedOut('Your session has expired or you are not signed in.');
      throw new Error((data && data.error) || 'Authentication required.');
    }
    if (!res.ok) {
      throw new Error((data && data.error) || 'Request failed (' + res.status + ').');
    }
    return data;
  }

  function setBusy(busy) {
    state.busy = busy;
    var blocked = Boolean(state.profile && state.profile.isBlocked);
    var disabled = busy || blocked;
    [javaInput, javaSaveBtn, javaClearBtn, bedrockInput, bedrockSaveBtn, bedrockClearBtn].forEach(function (el) {
      if (el) el.disabled = disabled;
    });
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
      bedrockBadge.textContent = blocked ? 'Blocked' : (hasBedrock ? 'Registered' : 'Optional');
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

  function renderAdminData(data) {
    if (!adminSection) return;
    var profiles = (data && data.profiles) || [];
    var overrides = (data && data.overrides) || [];

    if (adminProfilesCount) adminProfilesCount.textContent = String(profiles.length);
    if (adminOverridesCount) adminOverridesCount.textContent = String(overrides.length);

    if (adminProfilesBody) {
      adminProfilesBody.textContent = '';
      if (adminProfilesEmpty) adminProfilesEmpty.hidden = profiles.length > 0;

      profiles.forEach(function (p) {
        var tr = document.createElement('tr');

        var emailTd = document.createElement('td');
        emailTd.textContent = p.userKey;
        tr.appendChild(emailTd);

        var javaTd = document.createElement('td');
        if (p.javaName) {
          var jStack = document.createElement('div');
          jStack.className = 'pr-cell-stack';
          var jName = document.createElement('span');
          jName.textContent = p.javaName;
          var jUuid = document.createElement('code');
          jUuid.className = 'pr-cell-sub';
          jUuid.textContent = p.javaUuid || '';
          jStack.appendChild(jName);
          jStack.appendChild(jUuid);
          javaTd.appendChild(jStack);
        } else {
          javaTd.textContent = '—';
        }
        tr.appendChild(javaTd);

        var bedTd = document.createElement('td');
        if (p.bedrockGamertag) {
          var bStack = document.createElement('div');
          bStack.className = 'pr-cell-stack';
          var bName = document.createElement('span');
          bName.textContent = p.bedrockGamertag;
          var bUuid = document.createElement('code');
          bUuid.className = 'pr-cell-sub';
          bUuid.textContent = p.bedrockFloodgateUuid || '';
          bStack.appendChild(bName);
          bStack.appendChild(bUuid);
          bedTd.appendChild(bStack);
        } else {
          bedTd.textContent = '—';
        }
        tr.appendChild(bedTd);

        var statusTd = document.createElement('td');
        var badge = document.createElement('span');
        badge.className = 'pr-badge ' + (p.isBlocked ? 'is-blocked' : 'is-linked');
        badge.textContent = p.isBlocked ? 'Blocked' : 'Active';
        statusTd.appendChild(badge);
        tr.appendChild(statusTd);

        var actionsTd = document.createElement('td');
        var actWrap = document.createElement('div');
        actWrap.className = 'pr-actions';

        var blockBtn = document.createElement('button');
        blockBtn.type = 'button';
        blockBtn.className = 'pt-btn pt-btn-xs';
        blockBtn.textContent = p.isBlocked ? 'Unblock' : 'Block';
        blockBtn.addEventListener('click', function () {
          toggleBlockUser(p.userKey, !p.isBlocked);
        });

        var delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'pt-btn pt-btn-xs pt-btn-danger-outline';
        delBtn.textContent = 'Delete';
        delBtn.addEventListener('click', function () {
          deleteUserProfile(p.userKey);
        });

        actWrap.appendChild(blockBtn);
        actWrap.appendChild(delBtn);
        actionsTd.appendChild(actWrap);
        tr.appendChild(actionsTd);

        adminProfilesBody.appendChild(tr);
      });
    }

    if (adminOverridesBody) {
      adminOverridesBody.textContent = '';
      if (adminOverridesEmpty) adminOverridesEmpty.hidden = overrides.length > 0;

      overrides.forEach(function (ov) {
        var tr = document.createElement('tr');

        var nameTd = document.createElement('td');
        nameTd.textContent = ov.name;
        tr.appendChild(nameTd);

        var uuidTd = document.createElement('td');
        var code = document.createElement('code');
        code.textContent = ov.uuid;
        uuidTd.appendChild(code);
        tr.appendChild(uuidTd);

        var noteTd = document.createElement('td');
        noteTd.textContent = ov.note || '—';
        tr.appendChild(noteTd);

        var actionsTd = document.createElement('td');
        var actWrap = document.createElement('div');
        actWrap.className = 'pr-actions';

        var assignBtn = document.createElement('button');
        assignBtn.type = 'button';
        assignBtn.className = 'pt-btn pt-btn-xs';
        assignBtn.textContent = 'Assign Email';
        assignBtn.addEventListener('click', function () {
          if (ov.uuid && ov.uuid.indexOf('00000000-0000-0000-') === 0) {
            if (overrideBedrockInput) overrideBedrockInput.value = ov.name.replace(/^\./, '').replace(/_/g, ' ');
            if (overrideJavaInput) overrideJavaInput.value = '';
          } else {
            if (overrideJavaInput) overrideJavaInput.value = ov.name;
            if (overrideBedrockInput) overrideBedrockInput.value = '';
          }
          if (overrideForm && overrideForm.scrollIntoView) {
            overrideForm.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
          if (overrideEmailInput) overrideEmailInput.focus();
        });

        var rmBtn = document.createElement('button');
        rmBtn.type = 'button';
        rmBtn.className = 'pt-btn pt-btn-xs pt-btn-danger-outline';
        rmBtn.textContent = 'Remove';
        rmBtn.addEventListener('click', function () {
          removeOverride(ov.uuid, ov.name);
        });
        actWrap.appendChild(assignBtn);
        actWrap.appendChild(rmBtn);
        actionsTd.appendChild(actWrap);
        tr.appendChild(actionsTd);

        adminOverridesBody.appendChild(tr);
      });
    }
  }

  async function loadAdminData() {
    if (!state.viewer || !state.viewer.isAdmin || !adminSection) return;
    adminSection.hidden = false;
    try {
      var data = await apiFetch(PROFILE_API + '/admin');
      renderAdminData(data);
    } catch (err) {
      showBanner('error', err.message || 'Failed to load admin whitelist list.');
    }
  }

  async function toggleBlockUser(userKey, nextBlocked) {
    if (state.adminBusy) return;
    state.adminBusy = true;
    try {
      await apiFetch(PROFILE_API + '/admin/users/' + encodeURIComponent(userKey), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isBlocked: nextBlocked })
      });
      await Promise.all([loadProfile(), loadAdminData()]);
      showBanner('success', (nextBlocked ? 'Blocked ' : 'Unblocked ') + userKey + '.');
    } catch (err) {
      showBanner('error', err.message || 'Failed to update block status.');
    } finally {
      state.adminBusy = false;
    }
  }

  async function deleteUserProfile(userKey) {
    if (state.adminBusy) return;
    state.adminBusy = true;
    try {
      await apiFetch(PROFILE_API + '/admin/users/' + encodeURIComponent(userKey), {
        method: 'DELETE'
      });
      await Promise.all([loadProfile(), loadAdminData()]);
      showBanner('success', 'Removed profile for ' + userKey + '.');
    } catch (err) {
      showBanner('error', err.message || 'Failed to delete profile.');
    } finally {
      state.adminBusy = false;
    }
  }

  async function removeOverride(uuid, name) {
    if (state.adminBusy) return;
    state.adminBusy = true;
    try {
      await apiFetch(PROFILE_API + '/admin/overrides/' + encodeURIComponent(uuid), {
        method: 'DELETE'
      });
      await loadAdminData();
      showBanner('success', 'Removed override for ' + name + '.');
    } catch (err) {
      showBanner('error', err.message || 'Failed to remove override.');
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

  if (overrideForm) {
    overrideForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (state.adminBusy) return;
      var email = overrideEmailInput ? overrideEmailInput.value.trim() : '';
      var javaUsername = overrideJavaInput ? overrideJavaInput.value.trim() : '';
      var bedrockGamertag = overrideBedrockInput ? overrideBedrockInput.value.trim() : '';
      var note = overrideNoteInput ? overrideNoteInput.value.trim() : '';

      if (!javaUsername && !bedrockGamertag) {
        showBanner('error', 'Enter a Minecraft Java username or Xbox Gamertag.');
        if (overrideJavaInput) overrideJavaInput.focus();
        return;
      }

      state.adminBusy = true;
      if (overrideAddBtn) overrideAddBtn.disabled = true;
      try {
        var res = await apiFetch(PROFILE_API + '/admin/overrides', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: email || undefined,
            javaUsername: javaUsername || undefined,
            bedrockGamertag: bedrockGamertag || undefined,
            note: note
          })
        });
        if (overrideEmailInput) overrideEmailInput.value = '';
        if (overrideJavaInput) overrideJavaInput.value = '';
        if (overrideBedrockInput) overrideBedrockInput.value = '';
        if (overrideNoteInput) overrideNoteInput.value = '';
        await Promise.all([loadProfile(), loadAdminData()]);
        if (res && res.mode === 'profile' && res.profile) {
          var linkedNames = [res.profile.javaName, res.profile.bedrockGamertag].filter(Boolean).join(' / ');
          showBanner('success', 'Registered ' + linkedNames + ' on behalf of ' + res.profile.userKey + '.');
        } else {
          showBanner('success', 'Added override for ' + ((res && res.override && res.override.name) || javaUsername || bedrockGamertag) + '.');
        }
      } catch (err) {
        showBanner('error', err.message || 'Failed to save override.');
      } finally {
        state.adminBusy = false;
        if (overrideAddBtn) overrideAddBtn.disabled = false;
      }
    });
  }

  loadProfile();
})();
