// GeManga — навигация, API-клиент и интерактивность.
// Данные больше не хранятся локально (IndexedDB) — всё идёт через
// Node.js бэкенд (см. /server): регистрация/логин, тайтлы, главы,
// закладки, друзья, комментарии, уведомления.

document.addEventListener('DOMContentLoaded', () => {

  /* ============ Zoom lock ============ */
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('gesturechange', (e) => e.preventDefault());
  document.addEventListener('gestureend', (e) => e.preventDefault());

  let lastTouchEnd = 0;
  document.addEventListener('touchend', (e) => {
    const now = Date.now();
    if (now - lastTouchEnd <= 300) e.preventDefault();
    lastTouchEnd = now;
  }, { passive: false });

  document.addEventListener('touchmove', (e) => {
    if (e.touches.length > 1) e.preventDefault();
  }, { passive: false });

  document.addEventListener('wheel', (e) => {
    if (e.ctrlKey) e.preventDefault();
  }, { passive: false });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && ['+', '-', '=', '0'].includes(e.key)) {
      e.preventDefault();
    }
  });

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function timeAgo(ts) {
    const s = Math.floor((Date.now() - ts) / 1000);
    if (s < 60) return 'ახლახანს';
    const m = Math.floor(s / 60);
    if (m < 60) return `${m} წთ წინ`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h} სთ წინ`;
    const d = Math.floor(h / 24);
    return `${d} დღის წინ`;
  }

  /* ============ API client ============ */
  const API_BASE = '/api';

  async function api(method, path, body) {
    const init = { method, credentials: 'include', headers: {} };
    if (body instanceof FormData) {
      init.body = body;
    } else if (body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const res = await fetch(API_BASE + path, init);
    let data = null;
    try { data = await res.json(); } catch (e) { /* empty body */ }
    if (!res.ok) {
      const err = new Error((data && data.error) || 'request_failed');
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  /* ============ Auth screen ============ */
  const authScreen = document.getElementById('authScreen');
  const authTabLogin = document.getElementById('authTabLogin');
  const authTabRegister = document.getElementById('authTabRegister');
  const loginForm = document.getElementById('loginForm');
  const registerForm = document.getElementById('registerForm');
  const loginUsername = document.getElementById('loginUsername');
  const loginPassword = document.getElementById('loginPassword');
  const loginError = document.getElementById('loginError');
  const loginSubmit = document.getElementById('loginSubmit');
  const registerUsername = document.getElementById('registerUsername');
  const registerPassword = document.getElementById('registerPassword');
  const registerError = document.getElementById('registerError');
  const registerSubmit = document.getElementById('registerSubmit');
  const pwStrength = document.getElementById('pwStrength');
  const pwStrengthFill = document.getElementById('pwStrengthFill');
  const pwStrengthLabel = document.getElementById('pwStrengthLabel');

  const authErrors = {
    username_too_short: 'მომხმარებლის სახელი უნდა იყოს მინ. 3 სიმბოლო',
    username_invalid_chars: 'მომხმარებლის სახელში დაუშვებელი სიმბოლოებია',
    password_too_short: 'პაროლი უნდა იყოს მინ. 6 სიმბოლო',
    username_taken: 'ეს მომხმარებელი უკვე დაკავებულია',
    invalid_credentials: 'არასწორი მომხმარებელი ან პაროლი',
    request_failed: 'დაფიქსირდა შეცდომა, სცადეთ თავიდან'
  };

  [authTabLogin, authTabRegister].forEach(tab => {
    tab.addEventListener('click', () => {
      const key = tab.dataset.authTab;
      [authTabLogin, authTabRegister].forEach(t => t.classList.toggle('is-active', t === tab));
      [loginForm, registerForm].forEach(f => f.classList.toggle('is-active', f.dataset.authPanel === key));
    });
  });

  // Password strength scoring mirrors the server's scorePassword() so
  // the indicator the user sees during typing matches what the server
  // will actually enforce.
  function scorePassword(pw) {
    let score = 0;
    if (pw.length >= 6) score++;
    if (pw.length >= 10) score++;
    if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
    if (/\d/.test(pw)) score++;
    if (/[^A-Za-z0-9]/.test(pw)) score++;
    if (score <= 2) return 'weak';
    if (score <= 3) return 'medium';
    return 'strong';
  }

  const strengthLabels = { weak: 'სუსტი', medium: 'საშუალო', strong: 'ძლიერი' };

  function updateRegisterFormState() {
    const uOk = registerUsername.value.trim().length >= 3;
    const pOk = registerPassword.value.length >= 6;
    registerSubmit.disabled = !(uOk && pOk);
  }

  registerPassword.addEventListener('input', () => {
    const pw = registerPassword.value;
    if (!pw) {
      pwStrength.hidden = true;
    } else {
      pwStrength.hidden = false;
      const level = scorePassword(pw);
      pwStrengthFill.className = level;
      pwStrengthLabel.className = 'pw-strength__label ' + level;
      pwStrengthLabel.textContent = strengthLabels[level];
    }
    updateRegisterFormState();
  });
  registerUsername.addEventListener('input', updateRegisterFormState);

  let currentUser = null;

  function showAuthScreen() { authScreen.hidden = false; }
  function hideAuthScreen() { authScreen.hidden = true; }

  loginForm.addEventListener('submit', async () => {
    loginError.hidden = true;
    const username = loginUsername.value.trim();
    const password = loginPassword.value;
    if (!username || !password) return;
    loginSubmit.disabled = true;
    try {
      const data = await api('POST', '/auth/login', { username, password });
      currentUser = data.user;
      hideAuthScreen();
      await afterLogin();
    } catch (e) {
      loginError.textContent = authErrors[e.message] || authErrors.request_failed;
      loginError.hidden = false;
    } finally {
      loginSubmit.disabled = false;
    }
  });

  registerForm.addEventListener('submit', async () => {
    registerError.hidden = true;
    const username = registerUsername.value.trim();
    const password = registerPassword.value;
    if (username.length < 3 || password.length < 6) return;
    registerSubmit.disabled = true;
    try {
      const data = await api('POST', '/auth/register', { username, password });
      currentUser = data.user;
      hideAuthScreen();
      await afterLogin();
    } catch (e) {
      registerError.textContent = authErrors[e.message] || authErrors.request_failed;
      registerError.hidden = false;
      registerSubmit.disabled = false;
    }
  });

  /* ============ Routing ============ */
  const pages = document.querySelectorAll('.page');
  const tabButtons = document.querySelectorAll('.tabbar__item');
  const topbarHome = document.getElementById('topbarHome');
  const topbarPage = document.getElementById('topbarPage');
  const searchwrapHome = document.getElementById('searchwrapHome');
  const pageTitleEl = document.getElementById('pageTitle');

  const pageTitles = {
    home: '',
    inventory: 'ინვენტარი',
    notifications: 'შეტყობინებები',
    settings: 'პარამეტრები',
    profile: 'პროფილი',
    'create-title': 'ტაიტლის შექმნა',
    'title-detail': '',
    reader: 'კითხვა'
  };

  const tabForPage = {
    home: 'home',
    inventory: 'inventory',
    notifications: 'notifications',
    settings: 'settings',
    profile: 'profile'
  };

  const stack = ['home'];

  function render(tab) {
    pages.forEach(p => p.classList.toggle('is-active', p.id === 'page-' + tab));

    const activeTabKey = tabForPage[tab] || null;
    tabButtons.forEach(b => b.classList.toggle('is-active', b.dataset.tab === activeTabKey));

    const isHome = tab === 'home';
    topbarHome.hidden = !isHome;
    searchwrapHome.hidden = !isHome;
    topbarPage.hidden = isHome;
    pageTitleEl.textContent = isHome ? '' : (pageTitles[tab] || '');
    if (!isHome) closeSearchResults();

    window.scrollTo(0, 0);
  }

  function goTo(tab, opts) {
    opts = opts || {};
    if (opts.replace) {
      stack[stack.length - 1] = tab;
    } else {
      stack.push(tab);
    }
    render(tab);
  }

  tabButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      stack.length = 0;
      stack.push(tab);
      if (tab === 'profile') enterOwnProfile();
      render(tab);
    });
  });

  document.querySelectorAll('[data-nav]').forEach(el => {
    el.addEventListener('click', () => goTo(el.dataset.nav));
  });

  /* ============ Profile: avatar + username ============ */
  const avatarBtn = document.getElementById('avatarBtn');
  const avatarInput = document.getElementById('avatarInput');
  const avatarCircle = document.getElementById('avatarCircle');
  const avatarEditMark = document.getElementById('avatarEditMark');
  const tabbarAvatar = document.getElementById('tabbarAvatar');
  const usernameInput = document.getElementById('usernameInput');
  const usernameStatic = document.getElementById('usernameStatic');
  const friendReqBtn = document.getElementById('friendReqBtn');
  const createTitleBtn = document.getElementById('createTitleBtn');

  function applyAvatarTo(el, url) {
    el.style.backgroundImage = url ? `url(${JSON.stringify(url)})` : 'none';
  }

  avatarBtn.addEventListener('click', () => {
    if (avatarBtn.dataset.mode === 'other') return;
    avatarInput.click();
  });

  avatarInput.addEventListener('change', async () => {
    const file = avatarInput.files && avatarInput.files[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('avatar', file);
    try {
      const data = await api('POST', '/users/me/avatar', fd);
      currentUser.avatar = data.avatar;
      applyAvatarTo(avatarCircle, data.avatar);
      applyAvatarTo(tabbarAvatar, data.avatar);
    } catch (e) { /* upload failed, keep previous avatar */ }
  });

  usernameInput.addEventListener('blur', async () => {
    const value = usernameInput.value.trim();
    if (value.length < 3 || value === currentUser.username) {
      usernameInput.value = currentUser.username;
      return;
    }
    try {
      const data = await api('PATCH', '/users/me', { username: value });
      currentUser = data.user;
    } catch (e) {
      usernameInput.value = currentUser.username;
    }
  });

  /* ============ Settings switches ============ */
  const settingFriendReq = document.getElementById('settingFriendReq');
  const settingTradeReq = document.getElementById('settingTradeReq');
  [settingFriendReq, settingTradeReq].forEach(input => {
    input.addEventListener('change', async () => {
      await api('PATCH', '/users/me', {
        friendRequestsEnabled: settingFriendReq.checked,
        tradeRequestsEnabled: settingTradeReq.checked
      });
    });
  });

  /* ============ Profile: own vs. other user ============ */
  let viewedUser = null; // null = own profile

  function enterOwnProfile() {
    viewedUser = null;
    avatarBtn.dataset.mode = 'own';
    avatarEditMark.hidden = false;
    usernameInput.hidden = false;
    usernameStatic.hidden = true;
    friendReqBtn.hidden = true;
    createTitleBtn.hidden = false;
    applyAvatarTo(avatarCircle, currentUser.avatar);
    usernameInput.value = currentUser.username;
    renderProfileTabsFor(null);
  }

  async function openOtherProfile(user) {
    viewedUser = user;
    avatarBtn.dataset.mode = 'other';
    avatarEditMark.hidden = true;
    usernameInput.hidden = true;
    usernameStatic.hidden = false;
    usernameStatic.textContent = user.username;
    applyAvatarTo(avatarCircle, user.avatar);
    createTitleBtn.hidden = true;

    const [friendsData, incomingData] = await Promise.all([
      api('GET', `/users/${user.id}/friends`),
      api('GET', '/users/me/friend-requests/incoming')
    ]);
    const isFriend = friendsData.friends.some(f => f.id === currentUser.id);
    const isPending = incomingData.requests.some(r => r.fromUser.id === user.id);

    if (!user.friendRequestsEnabled && !isFriend) {
      friendReqBtn.hidden = true;
    } else {
      friendReqBtn.hidden = false;
      friendReqBtn.classList.toggle('is-friends', isFriend);
      friendReqBtn.classList.toggle('is-pending', isPending && !isFriend);
      friendReqBtn.disabled = isFriend || isPending;
    }

    await renderProfileTabsFor(user);
    stack.length = 0;
    stack.push('profile');
    render('profile');
  }

  friendReqBtn.addEventListener('click', async () => {
    if (!viewedUser || friendReqBtn.disabled) return;
    try {
      await api('POST', `/users/${viewedUser.id}/friend-request`);
      friendReqBtn.classList.add('is-pending');
      friendReqBtn.disabled = true;
    } catch (e) { /* already pending / disabled server-side */ }
  });

  /* ============ Profile: friends sub-tab ============ */
  const profileTabs = document.querySelectorAll('.profile-tab[data-profile-tab]');
  const profilePanels = document.querySelectorAll('.profile-tab-panel');
  const friendsGrid = document.getElementById('friendsGrid');
  const friendsEmpty = document.getElementById('friendsEmpty');

  profileTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const key = tab.dataset.profileTab;
      profileTabs.forEach(t => t.classList.toggle('is-active', t === tab));
      profilePanels.forEach(p => p.classList.toggle('is-active', p.dataset.profilePanel === key));
    });
  });

  async function renderProfileTabsFor(user) {
    const targetId = user ? user.id : currentUser.id;
    const data = await api('GET', `/users/${targetId}/friends`);
    const friends = data.friends;

    friendsGrid.innerHTML = '';
    if (friends.length === 0) {
      friendsGrid.hidden = true;
      friendsEmpty.hidden = false;
      return;
    }
    friendsGrid.hidden = false;
    friendsEmpty.hidden = true;

    friends.forEach(u => {
      const card = document.createElement('button');
      card.className = 'friend-card';
      const av = document.createElement('span');
      av.className = 'friend-card__avatar';
      if (u.avatar) av.style.backgroundImage = `url(${JSON.stringify(u.avatar)})`;
      const name = document.createElement('span');
      name.className = 'friend-card__name';
      name.textContent = u.username;
      card.appendChild(av);
      card.appendChild(name);
      card.addEventListener('click', () => openOtherProfile(u));
      friendsGrid.appendChild(card);
    });
  }

  /* ============ Notifications ============ */
  const notifTabs = document.querySelectorAll('.profile-tab[data-notif-tab]');
  const notifPanels = document.querySelectorAll('.notif-panel');
  const notifSystemList = document.getElementById('notifSystemList');
  const notifSystemEmpty = document.getElementById('notifSystemEmpty');
  const notifRequestsList = document.getElementById('notifRequestsList');
  const notifRequestsEmpty = document.getElementById('notifRequestsEmpty');
  const notifBadge = document.getElementById('notifBadge');

  notifTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const key = tab.dataset.notifTab;
      notifTabs.forEach(t => t.classList.toggle('is-active', t === tab));
      notifPanels.forEach(p => p.classList.toggle('is-active', p.dataset.notifPanel === key));
    });
  });

  async function renderNotifications() {
    const [notifData, incomingData] = await Promise.all([
      api('GET', '/notifications'),
      api('GET', '/users/me/friend-requests/incoming')
    ]);

    const systemItems = notifData.notifications;
    notifSystemList.innerHTML = '';
    if (systemItems.length === 0) {
      notifSystemEmpty.hidden = false;
    } else {
      notifSystemEmpty.hidden = true;
      systemItems.forEach(n => {
        const item = document.createElement('div');
        item.className = 'notif-item';
        item.innerHTML = `
          <div class="notif-item__body">
            <p class="notif-item__text">${escapeHtml(n.text)}</p>
            <p class="notif-item__time">${timeAgo(n.createdAt)}</p>
          </div>`;
        notifSystemList.appendChild(item);
      });
    }

    const incoming = incomingData.requests;
    notifRequestsList.innerHTML = '';
    if (incoming.length === 0) {
      notifRequestsEmpty.hidden = false;
    } else {
      notifRequestsEmpty.hidden = true;
      incoming.forEach(req => {
        const fromUser = req.fromUser;
        const item = document.createElement('div');
        item.className = 'notif-item';
        const av = document.createElement('span');
        av.className = 'notif-item__avatar';
        if (fromUser.avatar) av.style.backgroundImage = `url(${JSON.stringify(fromUser.avatar)})`;
        const body = document.createElement('div');
        body.className = 'notif-item__body';
        body.innerHTML = `
          <p class="notif-item__text">მომხმარებელმა <b>${escapeHtml(fromUser.username)}</b> გამოგიგზავნათ მეგობრობის მოთხოვნა.</p>
          <p class="notif-item__time">${timeAgo(req.sentAt)}</p>
          <div class="notif-item__actions">
            <button class="notif-btn notif-btn--accept" data-accept="${req.id}">დათანხმება</button>
            <button class="notif-btn notif-btn--decline" data-decline="${req.id}">უარყოფა</button>
          </div>`;
        item.appendChild(av);
        item.appendChild(body);
        notifRequestsList.appendChild(item);
      });
    }

    notifBadge.hidden = incoming.length === 0;
  }

  notifRequestsList.addEventListener('click', async (e) => {
    const acceptBtn = e.target.closest('[data-accept]');
    const declineBtn = e.target.closest('[data-decline]');
    if (acceptBtn) {
      await api('POST', `/users/me/friend-requests/${acceptBtn.dataset.accept}/accept`);
      await renderNotifications();
      await renderProfileTabsFor(viewedUser);
    } else if (declineBtn) {
      await api('POST', `/users/me/friend-requests/${declineBtn.dataset.decline}/decline`);
      await renderNotifications();
    }
  });

  /* ============ Search ============ */
  const searchInput = document.getElementById('searchInput');
  const searchClearBtn = document.getElementById('searchClearBtn');
  const searchFilters = document.getElementById('searchFilters');
  const searchResults = document.getElementById('searchResults');
  let searchDebounce = null;
  let searchScope = 'titles'; // 'titles' | 'people'

  function closeSearchResults() {
    searchResults.hidden = true;
    searchResults.innerHTML = '';
    searchFilters.hidden = true;
  }

  searchFilters.querySelectorAll('.search-filter').forEach(btn => {
    btn.addEventListener('click', () => {
      searchScope = btn.dataset.searchScope;
      searchFilters.querySelectorAll('.search-filter').forEach(b => b.classList.toggle('is-active', b === btn));
      if (searchInput.value.trim()) runSearch(searchInput.value);
    });
  });

  async function runSearch(query) {
    const q = query.trim();
    searchClearBtn.hidden = q.length === 0;
    if (!q) { closeSearchResults(); return; }

    searchFilters.hidden = false;
    searchResults.innerHTML = '';

    if (searchScope === 'people') {
      const data = await api('GET', `/users?q=${encodeURIComponent(q)}`);
      const matches = data.users;
      if (matches.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'search-empty';
        empty.textContent = 'ვერაფერი მოიძებნა';
        searchResults.appendChild(empty);
      } else {
        matches.forEach(user => {
          const item = document.createElement('button');
          item.className = 'search-result-item';
          item.type = 'button';
          const av = document.createElement('span');
          av.className = 'search-result-item__cover search-result-item__cover--round';
          if (user.avatar) av.style.backgroundImage = `url(${JSON.stringify(user.avatar)})`;
          const name = document.createElement('span');
          name.className = 'search-result-item__name';
          name.textContent = user.username;
          item.appendChild(av);
          item.appendChild(name);
          item.addEventListener('click', () => {
            closeSearchResults();
            searchInput.blur();
            openOtherProfile(user);
          });
          searchResults.appendChild(item);
        });
      }
    } else {
      const data = await api('GET', `/titles?q=${encodeURIComponent(q)}`);
      const matches = data.titles;
      if (matches.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'search-empty';
        empty.textContent = 'ვერაფერი მოიძებნა';
        searchResults.appendChild(empty);
      } else {
        matches.forEach(title => {
          const item = document.createElement('button');
          item.className = 'search-result-item';
          item.type = 'button';
          const cover = document.createElement('span');
          cover.className = 'search-result-item__cover';
          if (title.cover) cover.style.backgroundImage = `url(${JSON.stringify(title.cover)})`;
          const name = document.createElement('span');
          name.className = 'search-result-item__name';
          name.textContent = title.name;
          item.appendChild(cover);
          item.appendChild(name);
          item.addEventListener('click', () => {
            openTitleDetail(title);
            closeSearchResults();
            searchInput.blur();
            goTo('title-detail');
          });
          searchResults.appendChild(item);
        });
      }
    }
    searchResults.hidden = false;
  }

  searchInput.addEventListener('input', () => {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => runSearch(searchInput.value), 200);
  });
  searchInput.addEventListener('focus', () => { if (searchInput.value.trim()) runSearch(searchInput.value); });
  searchClearBtn.addEventListener('click', () => {
    searchInput.value = '';
    searchClearBtn.hidden = true;
    closeSearchResults();
    searchInput.focus();
  });
  document.addEventListener('click', (e) => {
    if (!searchwrapHome.contains(e.target)) closeSearchResults();
  });

  /* ============ Create title: cover picker ============ */
  const coverPickerBtn = document.getElementById('coverPickerBtn');
  const coverInput = document.getElementById('coverInput');
  const coverPreview = document.getElementById('coverPreview');
  const coverHint = document.getElementById('coverHint');
  let coverFile = null;

  coverPickerBtn.addEventListener('click', () => coverInput.click());
  coverInput.addEventListener('change', () => {
    const file = coverInput.files && coverInput.files[0];
    if (!file) return;
    coverFile = file;
    const reader = new FileReader();
    reader.onload = (e) => {
      coverPreview.style.backgroundImage = `url(${JSON.stringify(e.target.result)})`;
      coverHint.hidden = true;
    };
    reader.readAsDataURL(file);
  });

  /* ============ Create title: archive + chapter settings ============ */
  // Пользователь задаёт "страниц в главе" и "фото на странице", затем
  // грузит один ZIP со всеми картинками — сервер сам режет их на главы.
  // Кнопка создания активна только когда архив выбран (сервер сам
  // проверит, что в архиве есть хотя бы одна картинка).
  const pagesPerChapterInput = document.getElementById('pagesPerChapterInput');
  const photosPerPageInput = document.getElementById('photosPerPageInput');
  const archivePickerBtn = document.getElementById('archivePickerBtn');
  const archivePickerLabel = document.getElementById('archivePickerLabel');
  const archiveInput = document.getElementById('archiveInput');
  const chapterPreview = document.getElementById('chapterPreview');
  let archiveFile = null;

  archivePickerBtn.addEventListener('click', () => archiveInput.click());

  function updateChapterPreview() {
    if (!archiveFile) {
      chapterPreview.hidden = true;
      return;
    }
    const pagesPerChapter = Math.max(1, parseInt(pagesPerChapterInput.value, 10) || 1);
    const photosPerPage = Math.max(1, parseInt(photosPerPageInput.value, 10) || 1);
    const photosPerChapter = pagesPerChapter * photosPerPage;
    chapterPreview.hidden = false;
    chapterPreview.classList.remove('is-error');
    chapterPreview.textContent =
      `არქივი: ${archiveFile.name}. 1 თავი = ${pagesPerChapter} გვერდი × ${photosPerPage} ფოტო = ${photosPerChapter} ფოტო თავში.`;
  }

  archiveInput.addEventListener('change', () => {
    const file = archiveInput.files && archiveInput.files[0];
    archiveFile = file || null;
    archivePickerLabel.textContent = archiveFile ? archiveFile.name : 'არქივის ატვირთვა (ZIP)';
    updateChapterPreview();
    updateSubmitState();
  });

  [pagesPerChapterInput, photosPerPageInput].forEach(input => {
    input.addEventListener('input', updateChapterPreview);
  });

  function updateSubmitState() {
    createTitleSubmit.disabled = !archiveFile;
  }

  /* ============ Create title: submit ============ */
  const createTitleSubmit = document.getElementById('createTitleSubmit');
  const titleNameInput = document.getElementById('titleNameInput');
  const titleCategoryInput = document.getElementById('titleCategoryInput');
  const titleDescInput = document.getElementById('titleDescInput');
  const titleTagsInput = document.getElementById('titleTagsInput');

  const createTitleErrors = {
    name_required: 'შეიყვანეთ სათაური',
    archive_required: 'ატვირთეთ ZIP არქივი',
    invalid_zip: 'ვერ წავიკითხე ZIP არქივი',
    zip_has_no_images: 'არქივში სურათები არ მოიძებნა'
  };

  createTitleSubmit.addEventListener('click', async () => {
    if (createTitleSubmit.disabled || !archiveFile) return;

    createTitleSubmit.disabled = true;
    createTitleSubmit.textContent = 'იტვირთება...';
    chapterPreview.classList.remove('is-error');

    try {
      const fd = new FormData();
      fd.append('name', titleNameInput.value.trim() || 'უსახელო ტაიტლი');
      fd.append('desc', titleDescInput.value.trim());
      fd.append('category', titleCategoryInput.value.trim() || 'მანგა');
      fd.append('tags', titleTagsInput.value);
      fd.append('year', String(new Date().getFullYear()));
      fd.append('pagesPerChapter', String(Math.max(1, parseInt(pagesPerChapterInput.value, 10) || 1)));
      fd.append('photosPerPage', String(Math.max(1, parseInt(photosPerPageInput.value, 10) || 1)));
      if (coverFile) fd.append('cover', coverFile);
      fd.append('archive', archiveFile);

      const data = await api('POST', '/titles', fd);
      await renderTitleGrid();
      openTitleDetail(data.title);

      titleNameInput.value = '';
      titleCategoryInput.value = '';
      titleDescInput.value = '';
      titleTagsInput.value = '';
      coverFile = null;
      coverPreview.style.backgroundImage = 'none';
      coverHint.hidden = false;
      archiveFile = null;
      archivePickerLabel.textContent = 'არქივის ატვირთვა (ZIP)';
      archiveInput.value = '';
      chapterPreview.hidden = true;
      createTitleSubmit.textContent = 'ტაიტლის შექმნა';

      goTo('title-detail', { replace: true });
    } catch (e) {
      chapterPreview.hidden = false;
      chapterPreview.classList.add('is-error');
      chapterPreview.textContent = createTitleErrors[e.message] || 'შეცდომა, სცადეთ თავიდან';
      createTitleSubmit.textContent = 'ტაიტლის შექმნა';
    } finally {
      updateSubmitState();
    }
  });

  /* ============ Home: title rail + recent rail ============ */
  const titleGrid = document.getElementById('titleGrid');
  const titleGridEmpty = document.getElementById('titleGridEmpty');

  function renderTitleGridInto(grid, emptyEl, titles) {
    grid.innerHTML = '';

    if (titles.length === 0) {
      grid.hidden = true;
      emptyEl.hidden = false;
      return;
    }

    grid.hidden = false;
    emptyEl.hidden = true;

    titles.forEach(title => {
      const card = document.createElement('button');
      card.className = 'title-card';

      const cover = document.createElement('span');
      cover.className = 'title-card__cover';
      if (title.cover) {
        cover.style.backgroundImage = `url(${JSON.stringify(title.cover)})`;
      }

      const name = document.createElement('span');
      name.className = 'title-card__name';
      name.textContent = title.name;

      card.appendChild(cover);
      card.appendChild(name);
      card.addEventListener('click', () => {
        openTitleDetail(title);
        goTo('title-detail');
      });

      grid.appendChild(card);
    });
  }

  async function renderTitleGrid() {
    const data = await api('GET', '/titles');
    renderTitleGridInto(titleGrid, titleGridEmpty, data.titles);
  }

  const recentGrid = document.getElementById('recentGrid');
  const recentGridEmpty = document.getElementById('recentGridEmpty');

  async function recordRecentRead(titleId) {
    await api('PUT', `/titles/${titleId}/recent`);
    await renderRecentGrid();
  }

  async function renderRecentGrid() {
    const data = await api('GET', '/titles/me/recent');
    renderTitleGridInto(recentGrid, recentGridEmpty, data.titles);
  }

  /* ============ Bookmarks (drives the Inventory tab) ============ */
  const bookmarkBtn = document.getElementById('bookmarkBtn');
  const bookmarksGrid = document.getElementById('bookmarksGrid');
  const bookmarksEmpty = document.getElementById('bookmarksEmpty');
  const titleDetailBookmarksLabel = document.getElementById('titleDetailBookmarksLabel');

  async function renderBookmarksGrid() {
    const data = await api('GET', '/titles/me/bookmarks');
    renderTitleGridInto(bookmarksGrid, bookmarksEmpty, data.titles);
  }

  async function refreshBookmarkUiFor(titleId) {
    const data = await api('GET', `/titles/${titleId}/bookmark`);
    bookmarkBtn.classList.toggle('is-active', data.bookmarked);
    titleDetailBookmarksLabel.textContent = data.bookmarked ? 'შენახულია' : 'არ არის შენახული';
  }

  bookmarkBtn.addEventListener('click', async () => {
    if (!currentTitleId) return;
    const data = await api('GET', `/titles/${currentTitleId}/bookmark`);
    if (data.bookmarked) {
      await api('DELETE', `/titles/${currentTitleId}/bookmark`);
    } else {
      await api('PUT', `/titles/${currentTitleId}/bookmark`);
    }
    await refreshBookmarkUiFor(currentTitleId);
    await renderBookmarksGrid();
  });

  /* ============ Title detail ============ */
  const titleDetailBannerBg = document.getElementById('titleDetailBannerBg');
  const titleDetailCover = document.getElementById('titleDetailCover');
  const titleDetailMeta = document.getElementById('titleDetailMeta');
  const titleDetailName = document.getElementById('titleDetailName');
  const titleDetailDesc = document.getElementById('titleDetailDesc');
  const descToggleBtn = document.getElementById('descToggleBtn');
  const titleDetailTags = document.getElementById('titleDetailTags');
  const titleDetailChaptersCount = document.getElementById('titleDetailChaptersCount');
  const chaptersList = document.getElementById('chaptersList');

  let currentReaderPages = [];
  let currentTitleId = null;

  const detailTabs = document.querySelectorAll('.title-detail__tabs .profile-tab');
  const detailPanels = document.querySelectorAll('.detail-panel');
  detailTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const key = tab.dataset.detailTab;
      detailTabs.forEach(t => t.classList.toggle('is-active', t === tab));
      detailPanels.forEach(p => p.classList.toggle('is-active', p.dataset.detailPanel === key));
    });
  });

  descToggleBtn.addEventListener('click', () => {
    const expanded = titleDetailDesc.classList.toggle('is-expanded');
    descToggleBtn.classList.toggle('is-expanded', expanded);
  });

  function openTitleDetail(title) {
    titleDetailName.textContent = title.name;
    titleDetailDesc.textContent = title.desc || 'აღწერა არ არის დამატებული.';
    titleDetailDesc.classList.remove('is-expanded');
    descToggleBtn.classList.remove('is-expanded');
    descToggleBtn.hidden = (title.desc || '').length < 140;

    titleDetailMeta.textContent = `${title.category || 'მანგა'} · ${title.year || new Date(title.createdAt).getFullYear()}`;

    const coverUrl = title.cover ? `url(${JSON.stringify(title.cover)})` : 'none';
    titleDetailCover.style.backgroundImage = coverUrl;
    titleDetailBannerBg.style.backgroundImage = coverUrl;

    titleDetailTags.innerHTML = '';
    (title.tags || []).forEach(tag => {
      const el = document.createElement('span');
      el.className = 'title-detail__tag';
      el.textContent = '#' + tag;
      titleDetailTags.appendChild(el);
    });

    const chapters = title.chapters || [];
    titleDetailChaptersCount.textContent = chapters.length;

    chaptersList.innerHTML = '';
    if (chapters.length > 0) {
      chapters.forEach(ch => {
        const row = document.createElement('button');
        row.className = 'chapter-row';
        row.innerHTML = `<span>თავი ${ch.number}</span><span class="chapter-row__meta">${ch.pages.length} გვერდი</span>`;
        row.addEventListener('click', () => openReader(ch.pages));
        chaptersList.appendChild(row);
      });
    } else {
      const empty = document.createElement('p');
      empty.className = 'empty-panel__title';
      empty.textContent = 'თავები არ არის ატვირთული';
      chaptersList.appendChild(empty);
    }

    currentReaderPages = chapters.length > 0 ? chapters[0].pages : [];
    currentTitleId = title.id;

    detailTabs.forEach(t => t.classList.toggle('is-active', t.dataset.detailTab === 'main'));
    detailPanels.forEach(p => p.classList.toggle('is-active', p.dataset.detailPanel === 'main'));

    refreshBookmarkUiFor(title.id);
    renderComments(title.id);
  }

  /* ============ Comments (per title) ============ */
  const commentInput = document.getElementById('commentInput');
  const commentSubmitBtn = document.getElementById('commentSubmitBtn');
  const commentsList = document.getElementById('commentsList');
  const commentsEmpty = document.getElementById('commentsEmpty');

  async function renderComments(titleId) {
    const data = await api('GET', `/titles/${titleId}/comments`);
    const forTitle = data.comments;
    commentsList.innerHTML = '';
    if (forTitle.length === 0) {
      commentsEmpty.hidden = false;
      return;
    }
    commentsEmpty.hidden = true;
    forTitle.forEach(c => {
      const item = document.createElement('div');
      item.className = 'comment-item';
      item.innerHTML = `
        <div class="comment-item__head">
          <span class="comment-item__author">${escapeHtml(c.author.username)}</span>
          <span class="comment-item__time">${timeAgo(c.createdAt)}</span>
        </div>
        <p class="comment-item__text">${escapeHtml(c.text)}</p>`;
      commentsList.appendChild(item);
    });
  }

  commentSubmitBtn.addEventListener('click', async () => {
    const text = commentInput.value.trim();
    if (!text || !currentTitleId) return;
    await api('POST', `/titles/${currentTitleId}/comments`, { text });
    commentInput.value = '';
    renderComments(currentTitleId);
  });

  /* ============ Reader ============ */
  const readBtn = document.getElementById('readBtn');
  const readerPages = document.getElementById('readerPages');

  function openReader(pages) {
    currentReaderPages = pages;
    readerPages.innerHTML = '';
    if (pages.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'reader__empty';
      empty.textContent = 'გვერდები არ არის ატვირთული';
      readerPages.appendChild(empty);
    } else {
      pages.forEach(src => {
        const img = document.createElement('img');
        img.className = 'reader__page';
        img.src = src;
        img.loading = 'lazy';
        readerPages.appendChild(img);
      });
    }
    goTo('reader');
  }

  readBtn.addEventListener('click', async () => {
    if (currentTitleId) await recordRecentRead(currentTitleId);
    openReader(currentReaderPages);
  });

  /* ============ Boot ============ */
  async function afterLogin() {
    avatarBtn.dataset.mode = 'own';
    applyAvatarTo(avatarCircle, currentUser.avatar);
    applyAvatarTo(tabbarAvatar, currentUser.avatar);
    usernameInput.value = currentUser.username;
    settingFriendReq.checked = currentUser.friendRequestsEnabled;
    settingTradeReq.checked = currentUser.tradeRequestsEnabled;

    render('home');
    await Promise.all([
      renderTitleGrid(),
      renderRecentGrid(),
      renderBookmarksGrid(),
      renderNotifications()
    ]);
    enterOwnProfile();
  }

  (async function boot() {
    try {
      const data = await api('GET', '/auth/me');
      currentUser = data.user;
      hideAuthScreen();
      await afterLogin();
    } catch (e) {
      showAuthScreen();
    }
  })();

});
