/**
 * elearnyar - iOS Web App (PWA) Client Logic
 * Version 1.9 - Fixed Download/Upload + iOS PWA Notifications & Reminders
 */

// ==========================================
// 1. Jalali (Persian) Date Converter & Helpers
// ==========================================
function gregorianToJalali(gy, gm, gd) {
  const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  let jy = (gy <= 1600) ? 0 : 979;
  gy -= (gy <= 1600) ? 621 : 1600;
  const gy2 = (gm > 2) ? (gy + 1) : gy;
  let days = (365 * gy) + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100)
    + Math.floor((gy2 + 399) / 400) - 80 + gd + g_d_m[gm - 1];
  jy += 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  jy += Math.floor((days - 1) / 365);
  if (days > 0) days = (days - 1) % 365;
  const jm = (days < 186) ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
  const jd = 1 + ((days < 186) ? (days % 31) : ((days - 186) % 30));
  return [jy, jm, jd];
}

function toPersianDigits(str) {
  if (str === null || str === undefined) return '';
  const persianDigits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(str).replace(/[0-9]/g, (w) => persianDigits[+w]);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatPersianDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return toPersianDigits(dateStr);
  const [jy, jm, jd] = gregorianToJalali(d.getFullYear(), d.getMonth() + 1, d.getDate());
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return toPersianDigits(`${jy}/${String(jm).padStart(2, '0')}/${String(jd).padStart(2, '0')} ساعت ${hours}:${minutes}`);
}

function calculateCountdown(endDateStr) {
  const deadline = new Date(endDateStr);
  if (isNaN(deadline.getTime())) return { text: 'موعد نامشخص', isExpired: false, diffMs: Infinity, class: 'countdown-normal' };
  const now = new Date();
  const diffMs = deadline - now;
  if (diffMs <= 0) return { text: 'مهلت پایان یافته', isExpired: true, diffMs, class: 'countdown-normal' };

  const days = Math.floor(diffMs / (24 * 3600 * 1000));
  const hours = Math.floor((diffMs % (24 * 3600 * 1000)) / (3600 * 1000));
  const minutes = Math.floor((diffMs % (3600 * 1000)) / (60 * 1000));

  let text = '';
  let cls = 'countdown-normal';

  if (days > 0) {
    text = `⏳ ${days} روز و ${hours} ساعت مانده`;
    cls = (days <= 1) ? 'countdown-warning' : 'countdown-normal';
  } else if (hours > 0) {
    text = `⚠️ ${hours} ساعت و ${minutes} دقیقه مانده`;
    cls = (hours < 3) ? 'countdown-urgent' : 'countdown-warning';
  } else {
    text = `🚨 ${minutes} دقیقه تا پایان مهلت!`;
    cls = 'countdown-urgent';
  }
  return { text: toPersianDigits(text), isExpired: false, diffMs, class: cls };
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast-msg ${type === 'success' ? 'toast-success' : type === 'error' ? 'toast-error' : ''}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.3s';
    setTimeout(() => el.remove(), 320);
  }, 3400);
}

// ==========================================
// 2. Application State & Storage
// ==========================================
const State = {
  isLoggedIn: false,
  isDemo: false,
  username: '',
  password: '',
  proxyUrl: localStorage.getItem('elearn_proxy_url') || '',
  syncIntervalHours: parseInt(localStorage.getItem('elearn_sync_interval_h') || '3', 10),
  lastSyncTs: parseInt(localStorage.getItem('elearn_last_sync_ts') || '0', 10),
  courses: [],
  activeExercises: [],
  expiredExercises: [],
  messages: [],
  unseenNewIds: new Set(JSON.parse(localStorage.getItem('elearn_unseen_ids') || '[]')),
  knownExerciseIds: new Set(JSON.parse(localStorage.getItem('elearn_known_ids') || '[]')),
  knownMessageIds: new Set(JSON.parse(localStorage.getItem('elearn_known_msg_ids') || '[]')),
  sentReminders: new Set(JSON.parse(localStorage.getItem('elearn_sent_reminders') || '[]')),
  expandedCourses: new Set(),
  expandedAttendance: new Set(),
  isExpiredExpanded: false,
  uploadTarget: null,
  selectedFile: null,
  isSyncing: false
};

// ==========================================
// 3. UI Elements Selection
// ==========================================
const UI = {
  btnSync: document.getElementById('btn-sync'),
  btnSettings: document.getElementById('btn-settings'),
  tvLastSync: document.getElementById('tv-last-sync'),
  navTabs: document.querySelectorAll('.nav-tab'),
  tabViews: document.querySelectorAll('.tab-view'),
  layoutNotifPrompt: document.getElementById('layout-notif-prompt'),
  btnEnableNotifBanner: document.getElementById('btn-enable-notif-banner'),
  btnDismissNotifPrompt: document.getElementById('btn-dismiss-notif-prompt'),
  layoutSyncProgress: document.getElementById('layout-sync-progress'),
  tvSyncStatus: document.getElementById('tv-sync-status'),
  tvSyncPercent: document.getElementById('tv-sync-percent'),
  pbSyncIndicator: document.getElementById('pb-sync-indicator'),
  layoutNewBanner: document.getElementById('layout-new-banner'),
  tvNewBannerText: document.getElementById('tv-new-banner-text'),
  btnDismissBanner: document.getElementById('btn-dismiss-banner'),
  tvActiveCountBadge: document.getElementById('tv-active-count-badge'),
  listActiveExercises: document.getElementById('list-active-exercises'),
  layoutEmptyActive: document.getElementById('layout-empty-active'),
  headerExpired: document.getElementById('header-expired'),
  ivExpiredArrow: document.getElementById('iv-expired-arrow'),
  tvExpiredCountBadge: document.getElementById('tv-expired-count-badge'),
  listExpiredExercises: document.getElementById('list-expired-exercises'),
  listCoursesAccordion: document.getElementById('list-courses-accordion'),
  listMessages: document.getElementById('list-messages'),
  layoutEmptyMessages: document.getElementById('layout-empty-messages'),
  listAttendance: document.getElementById('list-attendance'),
  layoutEmptyAttendance: document.getElementById('layout-empty-attendance'),
  listVirtualClasses: document.getElementById('list-virtual-classes'),
  layoutEmptyVirtual: document.getElementById('layout-empty-virtual'),
  modalLogin: document.getElementById('modal-login'),
  formLogin: document.getElementById('form-login'),
  inputUsername: document.getElementById('input-username'),
  inputPassword: document.getElementById('input-password'),
  btnDoLogin: document.getElementById('btn-do-login'),
  btnLoginText: document.getElementById('btn-login-text'),
  loginProgressBox: document.getElementById('login-progress-box'),
  tvLoginStatus: document.getElementById('tv-login-status'),
  tvLoginPercent: document.getElementById('tv-login-percent'),
  pbLoginIndicator: document.getElementById('pb-login-indicator'),
  btnUseDemo: document.getElementById('btn-use-demo'),
  // Upload Modal
  modalUpload: document.getElementById('modal-upload'),
  btnCloseUpload: document.getElementById('btn-close-upload'),
  btnCancelUpload: document.getElementById('btn-cancel-upload'),
  tvUploadCourse: document.getElementById('tv-upload-course'),
  tvUploadTitle: document.getElementById('tv-upload-title'),
  formUpload: document.getElementById('form-upload'),
  inputUploadFile: document.getElementById('input-upload-file'),
  btnPickFile: document.getElementById('btn-pick-file'),
  tvUploadFilename: document.getElementById('tv-upload-filename'),
  tvUploadFilesize: document.getElementById('tv-upload-filesize'),
  inputUploadDesc: document.getElementById('input-upload-desc'),
  uploadProgressBox: document.getElementById('upload-progress-box'),
  tvUploadStatus: document.getElementById('tv-upload-status'),
  tvUploadPercent: document.getElementById('tv-upload-percent'),
  pbUploadIndicator: document.getElementById('pb-upload-indicator'),
  btnSubmitUpload: document.getElementById('btn-submit-upload'),
  // Settings Modal
  modalSettings: document.getElementById('modal-settings'),
  btnCloseSettings: document.getElementById('btn-close-settings'),
  tvSettingsUser: document.getElementById('tv-settings-user'),
  tvNotifStatus: document.getElementById('tv-notif-status'),
  tvNotifGuide: document.getElementById('tv-notif-guide'),
  btnRequestNotif: document.getElementById('btn-request-notif'),
  btnTestNotif: document.getElementById('btn-test-notif'),
  selectSyncInterval: document.getElementById('select-sync-interval'),
  inputProxyUrl: document.getElementById('input-proxy-url'),
  btnSaveSettings: document.getElementById('btn-save-settings'),
  btnLogout: document.getElementById('btn-logout')
};

// ==========================================
// 4. iOS & Web Notification Manager
// ==========================================
const NotifManager = {
  isIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  },

  isStandalone() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  },

  isSupported() {
    return 'Notification' in window;
  },

  getPermission() {
    if (!this.isSupported()) return 'unsupported';
    return Notification.permission; // 'default' | 'granted' | 'denied'
  },

  updateUI() {
    const perm = this.getPermission();
    const iosNotStandalone = this.isIOS() && !this.isStandalone();

    if (UI.tvNotifStatus) {
      UI.tvNotifStatus.className = 'notif-status-pill';
      if (iosNotStandalone) {
        UI.tvNotifStatus.textContent = 'نیاز به نصب (Home Screen)';
      } else if (perm === 'granted') {
        UI.tvNotifStatus.textContent = 'فعال ✔️';
        UI.tvNotifStatus.classList.add('granted');
      } else if (perm === 'denied') {
        UI.tvNotifStatus.textContent = 'مسدود شده ❌';
        UI.tvNotifStatus.classList.add('denied');
      } else if (perm === 'unsupported') {
        UI.tvNotifStatus.textContent = 'پشتیبانی نمی‌شود';
      } else {
        UI.tvNotifStatus.textContent = 'غیرفعال';
      }
    }

    if (UI.tvNotifGuide) {
      if (iosNotStandalone) {
        UI.tvNotifGuide.textContent = 'در آیفون برای فعال شدن نوتیفیکیشن، ابتدا دکمه Share و سپس Add to Home Screen را بزنید و برنامه را از صفحه اصلی باز کنید.';
      } else if (perm === 'granted') {
        UI.tvNotifGuide.textContent = 'نوتیفیکیشن فعال است! تمرین‌های جدید، پیام‌های اساتید و هشدار مهلت به شما اعلام می‌شود.';
      } else if (perm === 'denied') {
        UI.tvNotifGuide.textContent = 'دسترسی اعلان مسدود شده است. از تنظیمات گوشی (Settings > Notifications) دسترسی اعلان را برای ایلرن! روشن کنید.';
      } else {
        UI.tvNotifGuide.textContent = 'با لمس دکمه «فعال‌سازی اعلان‌ها»، سیستم نوتیفیکیشن برای تمرین‌های جدید و یادآور مهلت فعال می‌شود.';
      }
    }

    // Show subtle top prompt banner if logged in, supported, not dismissed, and permission is default
    const dismissed = localStorage.getItem('elearn_notif_prompt_dismissed') === 'true';
    if (UI.layoutNotifPrompt) {
      if (State.isLoggedIn && !dismissed && this.isSupported() && perm === 'default' && !iosNotStandalone) {
        UI.layoutNotifPrompt.style.display = 'flex';
      } else {
        UI.layoutNotifPrompt.style.display = 'none';
      }
    }
  },

  async requestPermission() {
    if (this.isIOS() && !this.isStandalone()) {
      showToast('در آیفون ابتدا برنامه را به صفحه اصلی (Add to Home Screen) اضافه کنید و از آنجا باز کنید.', 'error');
      return false;
    }
    if (!this.isSupported()) {
      showToast('مرورگر شما از نوتیفیکیشن پشتیبانی نمی‌کند.', 'error');
      return false;
    }
    try {
      const result = await Notification.requestPermission();
      this.updateUI();
      if (result === 'granted') {
        showToast('نوتیفیکیشن با موفقیت فعال شد! 🔔', 'success');
        await this.notify('سامانه ایلرن! فعال شد 🔔', 'از این پس تمرین‌ها و پیام‌های جدید به شما اطلاع داده می‌شود.', 'welcome-notif');
        return true;
      } else if (result === 'denied') {
        showToast('اجازه ارسال نوتیفیکیشن رد شد.', 'error');
      }
    } catch (e) {
      showToast('خطا در درخواست مجوز نوتیفیکیشن.', 'error');
    }
    return false;
  },

  async notify(title, body, tag = 'elearn-general') {
    if (!this.isSupported() || Notification.permission !== 'granted') return;
    const options = {
      body: body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: tag,
      renotify: true,
      dir: 'rtl',
      lang: 'fa'
    };
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.ready;
        if (reg && reg.showNotification) {
          await reg.showNotification(title, options);
          return;
        }
      }
      new Notification(title, options);
    } catch (e) {
      console.warn('Notification display failed:', e);
    }
  },

  updateAppBadge(count) {
    try {
      if ('setAppBadge' in navigator) {
        if (count > 0) {
          navigator.setAppBadge(count).catch(() => {});
        } else if ('clearAppBadge' in navigator) {
          navigator.clearAppBadge().catch(() => {});
        }
      }
    } catch (e) {}
  },

  checkDeadlineReminders() {
    if (!this.isSupported() || Notification.permission !== 'granted') return;
    const thresholds = [
      { key: '1h', maxMs: 60 * 60 * 1000, label: 'کمتر از ۱ ساعت تا پایان مهلت!' },
      { key: '3h', maxMs: 3 * 60 * 60 * 1000, label: 'کمتر از ۳ ساعت تا پایان مهلت!' },
      { key: '24h', maxMs: 24 * 60 * 60 * 1000, label: 'کمتر از ۲۴ ساعت تا پایان مهلت' }
    ];

    let changed = false;
    State.activeExercises.forEach((ex) => {
      const cd = calculateCountdown(ex.endDate);
      if (cd.isExpired || !isFinite(cd.diffMs)) return;

      for (const t of thresholds) {
        if (cd.diffMs <= t.maxMs) {
          const remKey = `${ex.exid}_${t.key}`;
          if (!State.sentReminders.has(remKey)) {
            State.sentReminders.add(remKey);
            changed = true;
            this.notify(
              `⏰ یادآور تمرین (${ex.courseName})`,
              `${ex.title} — ${t.label}`,
              `rem-${remKey}`
            );
          }
          break; // only fire the most urgent threshold
        }
      }
    });

    if (changed) {
      localStorage.setItem('elearn_sent_reminders', JSON.stringify(Array.from(State.sentReminders)));
    }
  }
};

// ==========================================
// 5. Tab Navigation & UI Interactions
// ==========================================
UI.navTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    UI.navTabs.forEach((t) => t.classList.remove('active'));
    tab.classList.add('active');
    const tabName = tab.getAttribute('data-tab');

    UI.tabViews.forEach((view) => {
      view.style.display = (view.id === `view-${tabName}`) ? 'block' : 'none';
    });
  });
});

UI.headerExpired.addEventListener('click', () => {
  State.isExpiredExpanded = !State.isExpiredExpanded;
  UI.listExpiredExercises.style.display = State.isExpiredExpanded ? 'flex' : 'none';
  UI.ivExpiredArrow.classList.toggle('expanded', State.isExpiredExpanded);
});

UI.btnDismissBanner.addEventListener('click', () => {
  State.unseenNewIds.clear();
  localStorage.setItem('elearn_unseen_ids', JSON.stringify([]));
  UI.layoutNewBanner.style.display = 'none';
  NotifManager.updateAppBadge(0);
  renderActiveExercises();
});

if (UI.btnEnableNotifBanner) {
  UI.btnEnableNotifBanner.addEventListener('click', () => NotifManager.requestPermission());
}
if (UI.btnDismissNotifPrompt) {
  UI.btnDismissNotifPrompt.addEventListener('click', () => {
    localStorage.setItem('elearn_notif_prompt_dismissed', 'true');
    UI.layoutNotifPrompt.style.display = 'none';
  });
}
if (UI.btnRequestNotif) {
  UI.btnRequestNotif.addEventListener('click', () => NotifManager.requestPermission());
}
if (UI.btnTestNotif) {
  UI.btnTestNotif.addEventListener('click', async () => {
    if (NotifManager.getPermission() !== 'granted') {
      const ok = await NotifManager.requestPermission();
      if (!ok) return;
    } else {
      await NotifManager.notify('تست نوتیفیکیشن ایلرن! ✅', 'سیستم اعلان وب‌اپلیکیشن شما به درستی کار می‌کند.', 'test-' + Date.now());
      showToast('اعلان تستی ارسال شد!', 'success');
    }
  });
}

// ==========================================
// 6. Render Methods
// ==========================================
function renderActiveExercises() {
  UI.listActiveExercises.innerHTML = '';
  const count = State.activeExercises.length;
  UI.tvActiveCountBadge.textContent = toPersianDigits(`${count} تمرین فعال`);
  UI.layoutEmptyActive.style.display = (count === 0) ? 'flex' : 'none';

  State.activeExercises.forEach((ex, idx) => {
    const cd = calculateCountdown(ex.endDate);
    const isNew = State.unseenNewIds.has(ex.exid);

    const card = document.createElement('div');
    card.className = 'exercise-card glass-card';
    card.innerHTML = `
      <div class="card-top-row">
        <div class="course-and-badge">
          <span class="badge-course">${escapeHtml(ex.courseName)}</span>
          ${isNew ? '<span class="badge-new">• جدید</span>' : ''}
        </div>
        <span class="badge-countdown ${cd.class}">${escapeHtml(cd.text)}</span>
      </div>
      <h3 class="card-title">${escapeHtml(ex.title)}</h3>
      <div class="card-info-row">
        <span>مهلت: ${escapeHtml(formatPersianDate(ex.endDate))}</span>
        <span>${ex.grade ? `نمره: ${toPersianDigits(ex.grade)}` : ''}</span>
      </div>
      ${ex.description ? `<p style="font-size: 12px; color: var(--text-secondary); line-height: 1.5;">${escapeHtml(ex.description)}</p>` : ''}
      <div class="card-divider"></div>
      <div class="card-actions-row">
        <button class="btn-card-action" data-action="dl-ex" data-idx="${idx}">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor">
            <path d="M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM17 13l-5 5-5-5h3V9h4v4h3z"/>
          </svg>
          دانلود تمرین
        </button>
        <button class="btn-card-action btn-card-upload" data-action="up-ex" data-idx="${idx}">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor">
            <path d="M9 16h6v-6h4l-7-7-7 7h4zm-4 2h14v2H5z"/>
          </svg>
          ارسال پاسخ
        </button>
        <button class="btn-card-action btn-card-calendar" data-action="cal-ex" data-idx="${idx}" title="افزودن یادآور به تقویم آیفون">
          📅 یادآور
        </button>
      </div>
    `;

    card.querySelector('[data-action="dl-ex"]').addEventListener('click', function () {
      const suggested = extractFilename(ex.filePath, ex.title, true);
      handleDownload(ex.tcInfoId, ex.exGuid, true, suggested, this);
    });
    card.querySelector('[data-action="up-ex"]').addEventListener('click', () => {
      openUploadModal(ex);
    });
    card.querySelector('[data-action="cal-ex"]').addEventListener('click', () => {
      addDeadlineReminder(ex.courseName, ex.title, ex.endDate);
    });

    UI.listActiveExercises.appendChild(card);
  });
}

function renderExpiredExercises() {
  UI.listExpiredExercises.innerHTML = '';
  const count = State.expiredExercises.length;
  UI.tvExpiredCountBadge.textContent = toPersianDigits(`${count} منسوخ`);

  State.expiredExercises.forEach((ex) => {
    const card = document.createElement('div');
    card.className = 'exercise-card glass-card';
    card.style.opacity = '0.78';
    card.innerHTML = `
      <div class="card-top-row">
        <span class="badge-course">${escapeHtml(ex.courseName)}</span>
        <span class="badge-gray">پایان‌یافته</span>
      </div>
      <h4 class="card-title">${escapeHtml(ex.title)}</h4>
      <div class="card-info-row">
        <span>پایان: ${escapeHtml(formatPersianDate(ex.endDate))}</span>
      </div>
      ${ex.exGuid ? `
      <div class="card-divider"></div>
      <div class="card-actions-row">
        <button class="btn-card-action" data-action="dl-exp">دانلود فایل تمرین</button>
      </div>` : ''}
    `;
    const dlBtn = card.querySelector('[data-action="dl-exp"]');
    if (dlBtn) {
      dlBtn.addEventListener('click', function () {
        const suggested = extractFilename(ex.filePath, ex.title, true);
        handleDownload(ex.tcInfoId, ex.exGuid, true, suggested, this);
      });
    }
    UI.listExpiredExercises.appendChild(card);
  });
}

function renderLearningAccordion() {
  UI.listCoursesAccordion.innerHTML = '';
  State.courses.forEach((c) => {
    const isExpanded = State.expandedCourses.has(c.tcInfoId);
    const files = c.learningFiles || [];

    const card = document.createElement('div');
    card.className = 'glass-card';

    const header = document.createElement('div');
    header.className = 'accordion-header';
    header.innerHTML = `
      <svg class="chevron-icon ${isExpanded ? 'expanded' : ''}" viewBox="0 0 24 24" width="24" height="24" fill="currentColor">
        <path d="M16.59 8.59L12 13.17 7.41 8.59 6 10l6 6 6-6z"/>
      </svg>
      <div class="accordion-title-col">
        <h3 class="accordion-title">${escapeHtml(c.name)}</h3>
        <p class="accordion-subtitle">استاد: ${escapeHtml(c.teacherName)} (گروه ${toPersianDigits(c.groupNo)})</p>
      </div>
      <span class="badge-emerald">${toPersianDigits(files.length)} فایل</span>
    `;
    header.addEventListener('click', () => toggleCourse(c.tcInfoId));
    card.appendChild(header);

    const content = document.createElement('div');
    content.className = 'accordion-content';
    content.style.display = isExpanded ? 'flex' : 'none';

    if (files.length === 0) {
      content.innerHTML = '<p style="text-align:center; padding:12px; color:var(--text-secondary); font-size:12px;">هیچ فایل آموزشی برای این درس ثبت نشده است.</p>';
    } else {
      files.forEach((f) => {
        const row = document.createElement('div');
        row.className = 'file-item-row';
        row.innerHTML = `
          <div class="file-info-col">
            <span class="file-name">${escapeHtml(f.title)}</span>
            <span class="file-date">${escapeHtml(formatPersianDate(f.insertDate))}</span>
          </div>
          <button class="btn-card-action">دانلود</button>
        `;
        row.querySelector('button').addEventListener('click', function () {
          const guid = f.fGuid || f.leGuid;
          const suggested = extractFilename(f.filePath, f.title, false);
          handleDownload(c.tcInfoId, guid, false, suggested, this);
        });
        content.appendChild(row);
      });
    }

    card.appendChild(content);
    UI.listCoursesAccordion.appendChild(card);
  });
}

function renderMessages() {
  UI.listMessages.innerHTML = '';
  const count = State.messages.length;
  UI.layoutEmptyMessages.style.display = (count === 0) ? 'flex' : 'none';

  State.messages.forEach((m) => {
    const card = document.createElement('div');
    card.className = 'exercise-card glass-card';
    card.innerHTML = `
      <div class="card-top-row">
        <div class="course-and-badge">
          <span class="badge-course">${escapeHtml(m.courseName)}</span>
          ${!m.isRead ? '<span class="badge-new">• جدید</span>' : ''}
        </div>
        <span style="font-size: 11px; color: var(--text-secondary);">${escapeHtml(formatPersianDate(m.insertDate))}</span>
      </div>
      <h3 class="card-title">${escapeHtml(m.title)}</h3>
      <div class="card-info-row">
        <span>فرستنده: <strong style="color:var(--text-primary);">${escapeHtml(m.senderName)}</strong></span>
      </div>
      <div class="card-divider"></div>
      <p style="font-size: 13px; line-height: 1.6; color: #E2E8F0; white-space: pre-wrap;">${escapeHtml(m.message)}</p>
    `;
    UI.listMessages.appendChild(card);
  });
}

function renderAttendance() {
  UI.listAttendance.innerHTML = '';
  UI.layoutEmptyAttendance.style.display = (State.courses.length === 0) ? 'flex' : 'none';

  State.courses.forEach((c) => {
    const isExpanded = State.expandedAttendance.has(c.tcInfoId);
    const sessions = c.attendanceList || [];
    const presentCount = sessions.filter((s) => s.status).length;
    const absentCount = sessions.filter((s) => !s.status).length;
    const summary = toPersianDigits(`${presentCount} حاضر / ${absentCount} غایب`);

    const card = document.createElement('div');
    card.className = 'glass-card';

    const header = document.createElement('div');
    header.className = 'accordion-header';
    header.innerHTML = `
      <svg class="chevron-icon ${isExpanded ? 'expanded' : ''}" viewBox="0 0 24 24" width="24" height="24" fill="currentColor">
        <path d="M16.59 8.59L12 13.17 7.41 8.59 6 10l6 6 6-6z"/>
      </svg>
      <div class="accordion-title-col">
        <h3 class="accordion-title">${escapeHtml(c.name)}</h3>
        <p class="accordion-subtitle">استاد: ${escapeHtml(c.teacherName)}</p>
      </div>
      <span class="badge-course">${escapeHtml(summary)}</span>
    `;
    header.addEventListener('click', () => toggleAttendance(c.tcInfoId));
    card.appendChild(header);

    const content = document.createElement('div');
    content.className = 'accordion-content';
    content.style.display = isExpanded ? 'flex' : 'none';
    content.innerHTML = sessions.length === 0
      ? '<p style="text-align:center; padding:12px; color:var(--text-secondary); font-size:12px;">هنوز اطلاعات حضور و غیابی برای این درس ثبت نشده است.</p>'
      : sessions.map((s) => `
          <div class="session-row">
            <div class="session-info">
              <span class="session-day-time">${escapeHtml(s.dayName)} ${s.startTime ? ` - ساعت ${toPersianDigits(s.startTime)}` : ''}</span>
              <span class="session-date">${escapeHtml(formatPersianDate(s.insertDate))}</span>
            </div>
            <span class="${s.status ? 'badge-present' : 'badge-absent'}">
              ${s.status ? '✔️ حاضر' : '❌ غایب'}
            </span>
          </div>
        `).join('');

    card.appendChild(content);
    UI.listAttendance.appendChild(card);
  });
}

function renderVirtualClasses() {
  if (!UI.listVirtualClasses) return;
  UI.listVirtualClasses.innerHTML = '';
  if (UI.layoutEmptyVirtual) {
    UI.layoutEmptyVirtual.style.display = (State.courses.length === 0) ? 'flex' : 'none';
  }

  State.courses.forEach((c) => {
    const schedule = String(c.presentDesc || '').replace(/\r\n/g, ' • ').replace(/\n/g, ' • ').replace(/•\s*$/, '').trim();
    const isLive = Boolean(c.onTime);

    const card = document.createElement('div');
    card.className = 'exercise-card glass-card';
    card.innerHTML = `
      <div class="card-top-row">
        <div class="course-and-badge">
          <span class="badge-course">${escapeHtml(c.name)}</span>
        </div>
        <span class="${isLive ? 'badge-present' : 'badge-gray'}">
          ${isLive ? '🟢 فعال' : '🕒 خارج از ساعت'}
        </span>
      </div>
      <div class="card-info-row">
        <span>استاد: <strong style="color:var(--text-primary);">${escapeHtml(c.teacherName)}</strong>${c.groupNo ? ` (گروه ${toPersianDigits(c.groupNo)})` : ''}</span>
      </div>
      ${schedule ? `<div class="card-info-row"><span>🕒 زمان کلاس: ${escapeHtml(toPersianDigits(schedule))}</span></div>` : ''}
      <div class="card-divider"></div>
      <div class="card-actions-row">
        <button class="btn-primary" style="width: 100%; padding: 11px; font-size: 13px;" data-action="join-vc">
          🎥 ورود به کلاس مجازی (Adobe Connect)
        </button>
      </div>
    `;

    card.querySelector('[data-action="join-vc"]').addEventListener('click', function () {
      handleJoinVirtualClass(c, this);
    });

    UI.listVirtualClasses.appendChild(card);
  });
}

function toggleCourse(tcInfoId) {
  if (State.expandedCourses.has(tcInfoId)) {
    State.expandedCourses.delete(tcInfoId);
  } else {
    State.expandedCourses.add(tcInfoId);
  }
  renderLearningAccordion();
}

function toggleAttendance(tcInfoId) {
  if (State.expandedAttendance.has(tcInfoId)) {
    State.expandedAttendance.delete(tcInfoId);
  } else {
    State.expandedAttendance.add(tcInfoId);
  }
  renderAttendance();
}

function updateAllUI() {
  renderActiveExercises();
  renderExpiredExercises();
  renderLearningAccordion();
  renderMessages();
  renderAttendance();
  renderVirtualClasses();
  NotifManager.updateUI();

  if (State.unseenNewIds.size > 0) {
    const n = State.unseenNewIds.size;
    UI.tvNewBannerText.textContent = (n === 1)
      ? '🔔 یک تمرین جدید در سامانه ثبت شده است!'
      : `🔔 ${toPersianDigits(n)} تمرین جدید در سامانه ثبت شده است!`;
    UI.layoutNewBanner.style.display = 'flex';
    NotifManager.updateAppBadge(n);
  } else {
    UI.layoutNewBanner.style.display = 'none';
    NotifManager.updateAppBadge(0);
  }
}

function extractFilename(filePath, fallbackTitle, isExercise) {
  let name = '';
  if (filePath) {
    const parts = String(filePath).split(/[\\/]/);
    name = parts[parts.length - 1] || '';
  }
  if (!name) {
    name = fallbackTitle || 'elearn_file';
    if (isExercise && !name.toLowerCase().endsWith('.pdf')) {
      name += '.pdf';
    }
  }
  return name.replace(/[\\/:*?"<>|]/g, '_').trim();
}

// ==========================================
// 7. Data Parsing, Caching & Notifications
// ==========================================
function parseCoursesData(courses, fromFreshSync = false) {
  State.courses = courses;
  State.activeExercises = [];
  State.expiredExercises = [];
  State.messages = [];

  const newlyAddedExercises = [];
  const newlyAddedMessages = [];
  const currentIds = new Set();
  const currentMsgIds = new Set();
  const isFirstEx = (State.knownExerciseIds.size === 0);
  const isFirstMsg = (State.knownMessageIds.size === 0);

  courses.forEach((c) => {
    if (c.exercises) {
      c.exercises.forEach((ex) => {
        ex.courseName = c.name;
        ex.tcInfoId = ex.tcInfoId || c.tcInfoId;
        currentIds.add(ex.exid);
        const cd = calculateCountdown(ex.endDate);
        if (cd.isExpired) {
          State.expiredExercises.push(ex);
        } else {
          State.activeExercises.push(ex);
          if (fromFreshSync && !isFirstEx && !State.knownExerciseIds.has(ex.exid)) {
            newlyAddedExercises.push(ex);
            State.unseenNewIds.add(ex.exid);
          }
        }
      });
    }

    if (c.messages) {
      c.messages.forEach((m) => {
        m.courseName = c.name;
        const mKey = `${c.tcInfoId}_${m.id}`;
        currentMsgIds.add(mKey);
        State.messages.push(m);
        if (fromFreshSync && !isFirstMsg && !State.knownMessageIds.has(mKey)) {
          newlyAddedMessages.push(m);
        }
      });
    }
  });

  // Sort active exercises by soonest deadline first
  State.activeExercises.sort((a, b) => new Date(a.endDate) - new Date(b.endDate));

  State.knownExerciseIds = currentIds;
  State.knownMessageIds = currentMsgIds;
  localStorage.setItem('elearn_known_ids', JSON.stringify(Array.from(currentIds)));
  localStorage.setItem('elearn_known_msg_ids', JSON.stringify(Array.from(currentMsgIds)));
  localStorage.setItem('elearn_unseen_ids', JSON.stringify(Array.from(State.unseenNewIds)));
  localStorage.setItem('elearn_cached_courses', JSON.stringify(courses));

  if (fromFreshSync) {
    const now = new Date();
    State.lastSyncTs = now.getTime();
    localStorage.setItem('elearn_last_sync_ts', String(State.lastSyncTs));
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    UI.tvLastSync.textContent = toPersianDigits(`آخرین بروزرسانی: امروز ساعت ${timeStr}`);
    localStorage.setItem('elearn_last_sync', UI.tvLastSync.textContent);

    // Fire iOS/Web Notifications for new exercises & messages
    if (newlyAddedExercises.length === 1) {
      const ex = newlyAddedExercises[0];
      NotifManager.notify(`📚 تمرین جدید: ${ex.courseName}`, `${ex.title} — مهلت: ${formatPersianDate(ex.endDate)}`, `new-ex-${ex.exid}`);
    } else if (newlyAddedExercises.length > 1) {
      NotifManager.notify('📚 تمرین‌های جدید در سامانه ایلرن!', `${toPersianDigits(newlyAddedExercises.length)} تمرین جدید ثبت شده است.`, 'new-ex-multi');
    }

    if (newlyAddedMessages.length > 0) {
      const m = newlyAddedMessages[0];
      NotifManager.notify(`📩 پیام جدید از ${m.senderName}`, `${m.courseName}: ${m.title}`, `new-msg-${m.id}`);
    }
  }

  updateAllUI();
  NotifManager.checkDeadlineReminders();
}

// ==========================================
// 8. API Client: Sync, Download, Upload, ICS
// ==========================================
function getApiBase() {
  const proxy = (State.proxyUrl || '').trim().replace(/\/+$/, '');
  return proxy ? proxy : '';
}

function startProgressAnimation(updateCallback) {
  const steps = [
    { p: 15, msg: 'در حال برقراری ارتباط با سامانه دانشگاه...', delay: 200 },
    { p: 35, msg: 'تایید هویت دانشجو در سامانه ایلرن...', delay: 900 },
    { p: 60, msg: 'واکشی لیست دروس و برنامه‌های ترم...', delay: 1800 },
    { p: 85, msg: 'دریافت فایل‌های آموزشی و مهلت تمرین‌ها...', delay: 2800 },
    { p: 93, msg: 'بررسی پیام‌های اساتید و حضور و غیاب...', delay: 3800 }
  ];

  const timers = steps.map(s => setTimeout(() => {
    updateCallback(s.p, s.msg);
  }, s.delay));

  return {
    stop: () => timers.forEach(t => clearTimeout(t)),
    finish: (msg) => {
      timers.forEach(t => clearTimeout(t));
      updateCallback(100, msg || 'اطلاعات با موفقیت دریافت شد!');
    }
  };
}

async function performSync() {
  if (!State.isLoggedIn || State.isDemo || State.isSyncing) return;
  State.isSyncing = true;
  UI.btnSync.classList.add('spinning');
  UI.layoutSyncProgress.style.display = 'flex';
  if (UI.pbSyncIndicator) UI.pbSyncIndicator.style.width = '0%';
  if (UI.tvSyncPercent) UI.tvSyncPercent.textContent = '۰٪';
  UI.tvSyncStatus.textContent = 'در حال اتصال به سامانه ایلرن!...';

  const anim = startProgressAnimation((percent, msg) => {
    UI.tvSyncStatus.textContent = msg;
    if (UI.tvSyncPercent) UI.tvSyncPercent.textContent = toPersianDigits(`${percent}٪`);
    if (UI.pbSyncIndicator) UI.pbSyncIndicator.style.width = `${percent}%`;
  });

  try {
    const endpoint = `${getApiBase()}/api/courses`;
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: State.username, password: State.password })
    });

    const data = await resp.json().catch(() => ({}));

    if (!resp.ok) {
      let errMsg = data.error || `خطای سرور (${resp.status})`;
      if (resp.status === 401 || errMsg === '10') {
        errMsg = 'نام کاربری یا کلمه عبور اشتباه است.';
      }
      throw new Error(errMsg);
    }

    if (data.courses) {
      anim.finish('اطلاعات با موفقیت به‌روزرسانی شد!');
      setTimeout(() => {
        parseCoursesData(data.courses, true);
      }, 450);
    } else {
      throw new Error('اطلاعاتی از سامانه دریافت نشد.');
    }
  } catch (err) {
    anim.stop();
    console.warn('Sync error:', err.message);
    UI.tvSyncStatus.textContent = err.message || 'خطا در برقراری ارتباط با سامانه ایلرن!';
    if (UI.tvSyncPercent) UI.tvSyncPercent.textContent = 'خطا';
    setTimeout(() => {
      UI.layoutSyncProgress.style.display = 'none';
    }, 3500);
  } finally {
    State.isSyncing = false;
    UI.btnSync.classList.remove('spinning');
    setTimeout(() => {
      UI.layoutSyncProgress.style.display = 'none';
    }, 2000);
  }
}

async function handleDownload(tcInfoId, guid, isExercise, suggestedFilename, btnEl) {
  if (State.isDemo) {
    showToast('در حالت نمایشی امکان دانلود فایل واقعی وجود ندارد.', 'error');
    return;
  }
  if (!guid) {
    showToast(isExercise ? 'این تمرین فایلی برای دریافت ندارد.' : 'شناسه فایل یافت نشد.', 'error');
    return;
  }

  const origHtml = btnEl ? btnEl.innerHTML : '';
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = 'در حال دریافت...';
  }
  showToast('در حال دریافت فایل از سرور دانشگاه...');

  try {
    const endpoint = `${getApiBase()}/api/download`;
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: State.username,
        password: State.password,
        tcInfoId: tcInfoId,
        guid: guid,
        isExercise: isExercise,
        filename: suggestedFilename
      })
    });

    if (!resp.ok) {
      const errData = await resp.json().catch(() => ({}));
      throw new Error(errData.error || `خطای دانلود فایل (${resp.status})`);
    }

    const blob = await resp.blob();
    if (!blob || blob.size === 0) {
      throw new Error('فایل دریافت‌شده خالی است.');
    }

    let finalName = suggestedFilename || 'elearn_file';
    const xFileName = resp.headers.get('X-File-Name');
    if (xFileName) {
      try { finalName = decodeURIComponent(xFileName); } catch (e) {}
    }

    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = finalName;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 30000);

    showToast(`فایل «${finalName}» با موفقیت دانلود شد! ✔️`, 'success');
  } catch (err) {
    showToast(err.message || 'خطا در دانلود فایل.', 'error');
  } finally {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.innerHTML = origHtml;
    }
  }
}

// --- Upload Assignment Modal Logic ---
function openUploadModal(ex) {
  if (State.isDemo) {
    showToast('در حالت نمایشی امکان ارسال تمرین وجود ندارد.', 'error');
    return;
  }
  State.uploadTarget = ex;
  State.selectedFile = null;
  UI.tvUploadCourse.textContent = ex.courseName || '';
  UI.tvUploadTitle.textContent = ex.title || '';
  UI.inputUploadFile.value = '';
  UI.inputUploadDesc.value = '';
  UI.tvUploadFilename.textContent = 'برای انتخاب فایل پاسخ لمس کنید';
  UI.tvUploadFilesize.textContent = 'PDF، ZIP، تصویر یا سند (حداکثر ۳ مگابایت)';
  UI.btnPickFile.classList.remove('has-file');
  UI.uploadProgressBox.style.display = 'none';
  UI.btnSubmitUpload.disabled = false;
  UI.btnSubmitUpload.textContent = 'ارسال پاسخ';
  UI.modalUpload.style.display = 'flex';
}

function closeUploadModal() {
  UI.modalUpload.style.display = 'none';
  State.uploadTarget = null;
  State.selectedFile = null;
}

if (UI.btnCloseUpload) UI.btnCloseUpload.addEventListener('click', closeUploadModal);
if (UI.btnCancelUpload) UI.btnCancelUpload.addEventListener('click', closeUploadModal);
if (UI.btnPickFile) {
  UI.btnPickFile.addEventListener('click', () => UI.inputUploadFile.click());
}
if (UI.inputUploadFile) {
  UI.inputUploadFile.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    State.selectedFile = file;
    const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
    UI.tvUploadFilename.textContent = file.name;
    UI.tvUploadFilesize.textContent = toPersianDigits(`حجم فایل: ${sizeMb} مگابایت`);
    UI.btnPickFile.classList.add('has-file');

    if (!State.proxyUrl && file.size > 3.2 * 1024 * 1024) {
      showToast('هشدار: فایل بزرگ‌تر از ۳.۲ مگابایت ممکن است در سرور آنلاین رد شود. فایل را فشرده‌تر کنید.', 'error');
    }
  });
}

if (UI.formUpload) {
  UI.formUpload.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!State.uploadTarget) return;
    if (!State.selectedFile) {
      showToast('لطفاً ابتدا فایل پاسخ را انتخاب کنید.', 'error');
      return;
    }

    const file = State.selectedFile;
    if (!State.proxyUrl && file.size > 3.3 * 1024 * 1024) {
      showToast('حجم فایل بیش از حد مجاز سرور آنلاین (۳.۳ مگابایت) است.', 'error');
      return;
    }

    UI.btnSubmitUpload.disabled = true;
    UI.btnSubmitUpload.textContent = 'در حال ارسال...';
    UI.uploadProgressBox.style.display = 'block';
    UI.tvUploadStatus.textContent = 'در حال خواندن فایل...';
    UI.tvUploadPercent.textContent = toPersianDigits('۲۰٪');
    UI.pbUploadIndicator.style.width = '20%';

    try {
      const base64Data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result || '');
          const commaIdx = result.indexOf(',');
          resolve(commaIdx >= 0 ? result.substring(commaIdx + 1) : result);
        };
        reader.onerror = () => reject(new Error('خطا در خواندن فایل انتخاب‌شده.'));
        reader.readAsDataURL(file);
      });

      UI.tvUploadStatus.textContent = 'در حال آپلود و ثبت در سامانه ایلرن!...';
      UI.tvUploadPercent.textContent = toPersianDigits('۶۵٪');
      UI.pbUploadIndicator.style.width = '65%';

      const endpoint = `${getApiBase()}/api/upload`;
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: State.username,
          password: State.password,
          tcInfoId: State.uploadTarget.tcInfoId,
          excId: State.uploadTarget.exid,
          filename: file.name,
          description: UI.inputUploadDesc.value.trim(),
          fileBase64: base64Data
        })
      });

      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data.error || `خطای ارسال فایل (${resp.status})`);
      }

      UI.tvUploadStatus.textContent = data.message || 'پاسخ تمرین با موفقیت ثبت شد!';
      UI.tvUploadPercent.textContent = toPersianDigits('۱۰۰٪');
      UI.pbUploadIndicator.style.width = '100%';
      showToast(data.message || 'پاسخ تمرین با موفقیت ارسال شد! ✔️', 'success');

      setTimeout(() => {
        closeUploadModal();
      }, 900);
    } catch (err) {
      UI.tvUploadStatus.textContent = err.message || 'خطا در ارسال تمرین!';
      UI.tvUploadPercent.textContent = '✕';
      UI.btnSubmitUpload.disabled = false;
      UI.btnSubmitUpload.textContent = 'تلاش مجدد';
      showToast(err.message || 'خطا در ارسال تمرین.', 'error');
    }
  });
}

// --- Virtual Class (Adobe Connect) Join Handler ---
async function handleJoinVirtualClass(course, btnEl) {
  if (State.isDemo) {
    showToast('در حالت نمایشی امکان ورود به کلاس مجازی واقعی وجود ندارد.', 'error');
    return;
  }
  const guid = course.tcInfoGuid || '';
  if (!guid) {
    showToast('شناسه کلاس مجازی یافت نشد. لطفاً یک بار دکمه رفرش بالا را بزنید.', 'error');
    return;
  }

  const origText = btnEl ? btnEl.textContent : '';
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = 'در حال دریافت لینک کلاس...';
  }
  showToast(`در حال دریافت لینک کلاس مجازی ${course.name}...`);

  // Open window synchronously to avoid iOS Safari popup blocking
  const popupWin = window.open('', '_blank');

  try {
    const endpoint = `${getApiBase()}/api/classlink`;
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: State.username,
        password: State.password,
        tcguid: guid
      })
    });

    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.url) {
      if (popupWin && !popupWin.closed) popupWin.close();
      throw new Error(data.error || `خطا در دریافت لینک کلاس (${resp.status})`);
    }

    showToast('در حال انتقال به Adobe Connect...', 'success');
    if (popupWin && !popupWin.closed) {
      popupWin.location.href = data.url;
    } else {
      window.location.href = data.url;
    }
  } catch (err) {
    if (popupWin && !popupWin.closed) popupWin.close();
    showToast(err.message || 'خطا در اتصال به کلاس مجازی.', 'error');
  } finally {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = origText;
    }
  }
}

// --- Native iOS Calendar (.ics) Reminder Export ---
function addDeadlineReminder(courseName, title, endDateStr) {
  const deadline = new Date(endDateStr);
  if (isNaN(deadline.getTime())) {
    showToast('تاریخ مهلت این تمرین معتبر نیست.', 'error');
    return;
  }

  const start = new Date(deadline.getTime() - 30 * 60 * 1000);
  const fmtICS = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const summary = `مهلت تمرین: ${title} (${courseName})`;
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//elearnyar//iOS Reminder//FA',
    'BEGIN:VEVENT',
    `UID:elearnyar-${Date.now()}@elearn.uk.ac.ir`,
    `DTSTAMP:${fmtICS(new Date())}`,
    `DTSTART:${fmtICS(start)}`,
    `DTEND:${fmtICS(deadline)}`,
    `SUMMARY:${summary}`,
    `DESCRIPTION:یادآور تحویل تمرین سامانه ایلرن! درس ${courseName}`,
    'BEGIN:VALARM',
    'TRIGGER:-P1D',
    'ACTION:DISPLAY',
    `DESCRIPTION:۱ روز تا پایان مهلت ${title}`,
    'END:VALARM',
    'BEGIN:VALARM',
    'TRIGGER:-PT3H',
    'ACTION:DISPLAY',
    `DESCRIPTION:۳ ساعت تا پایان مهلت ${title}`,
    'END:VALARM',
    'BEGIN:VALARM',
    'TRIGGER:-PT1H',
    'ACTION:DISPLAY',
    `DESCRIPTION:۱ ساعت تا پایان مهلت ${title}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `reminder-${Date.now()}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
  showToast('فایل یادآور تقویم آیفون آماده شد (دارای آلارم ۱ روز، ۳ ساعت و ۱ ساعت قبل)! 📅', 'success');
}

// ==========================================
// 9. Demo Mode (Sample Data)
// ==========================================
function loadDemoData() {
  const now = new Date();
  const d3 = new Date(now.getTime() + 3 * 24 * 3600 * 1000).toISOString();
  const d1 = new Date(now.getTime() + 14 * 3600 * 1000).toISOString();
  const dPast = new Date(now.getTime() - 2 * 24 * 3600 * 1000).toISOString();

  const demoCourses = [
    {
      tcInfoId: '101',
      name: 'محاسبات عددی در اپتیک',
      teacherName: 'منصوره امان الهي',
      groupNo: '01',
      exercises: [
        { exid: 'ex_1', title: 'تکلیف سری چهارم: روش‌های نیوتن-رافسون', endDate: d3, grade: 20, exGuid: 'demo1', tcInfoId: '101' }
      ],
      learningFiles: [
        { lid: 'f_1', title: 'اسلایدهای جلسه ۶: درون‌یابی لاگرانژ.pdf', insertDate: '2026-11-10T10:00:00', fGuid: 'df1' },
        { lid: 'f_2', title: 'کدهای متلب روش تنصیف.zip', insertDate: '2026-11-05T14:30:00', fGuid: 'df2' }
      ],
      messages: [
        { id: 'm_1', title: 'کلاس جبرانی روز سه‌شنبه', senderName: 'منصوره امان الهي', insertDate: '2026-11-16T12:00:00', message: 'دانشجویان گرامی، کلاس جبرانی محاسبات عددی روز سه‌شنبه ساعت ۱۰ در سامانه برگزار خواهد شد.', isRead: false }
      ],
      attendanceList: [
        { dayName: 'دوشنبه', startTime: '10:00', insertDate: '2026-11-10', status: true },
        { dayName: 'چهارشنبه', startTime: '10:00', insertDate: '2026-11-12', status: true }
      ]
    },
    {
      tcInfoId: '102',
      name: 'آزمایشگاه الکترونیک ۲',
      teacherName: 'بیژن کی نیا',
      groupNo: '02',
      exercises: [
        { exid: 'ex_2', title: 'گزارش‌کار آزمایش تقویت‌کننده تفاضلی', endDate: d1, grade: 18.5, exGuid: 'demo2', tcInfoId: '102' }
      ],
      learningFiles: [
        { lid: 'f_3', title: 'دستورکار آزمایش چهارم.pdf', insertDate: '2026-11-08T09:00:00', fGuid: 'df3' }
      ],
      messages: [],
      attendanceList: [
        { dayName: 'سه‌شنبه', startTime: '14:00', insertDate: '2026-11-11', status: true },
        { dayName: 'سه‌شنبه', startTime: '14:00', insertDate: '2026-11-04', status: false }
      ]
    },
    {
      tcInfoId: '103',
      name: 'منابع نور و آشکارسازها',
      teacherName: 'حميدرضا مشايخي',
      groupNo: '01',
      exercises: [
        { exid: 'ex_3', title: 'تمرین کلاسی فصل فوتودیودها', endDate: dPast, grade: 20, exGuid: 'demo3', tcInfoId: '103' }
      ],
      learningFiles: [
        { lid: 'f_4', title: 'جزوه کامل آشکارسازهای نوری.pdf', insertDate: '2026-11-01T11:00:00', fGuid: 'df4' }
      ],
      messages: [
        { id: 'm_2', title: 'منبع آزمون میان‌ترم', senderName: 'حميدرضا مشايخي', insertDate: '2026-11-14T18:20:00', message: 'امتحان میان‌ترم از ابتدای فصل ۱ تا پایان بخش ۳ خواهد بود. موفق باشید.', isRead: true }
      ],
      attendanceList: [
        { dayName: 'یکشنبه', startTime: '08:00', insertDate: '2026-11-09', status: true }
      ]
    }
  ];

  State.isLoggedIn = true;
  State.isDemo = true;
  State.username = 'کاربر آزمایشی';
  UI.modalLogin.style.display = 'none';
  parseCoursesData(demoCourses, false);
}

// ==========================================
// 10. Login & Settings Handlers
// ==========================================
UI.btnUseDemo.addEventListener('click', () => {
  loadDemoData();
});

UI.formLogin.addEventListener('submit', async (e) => {
  e.preventDefault();
  const u = UI.inputUsername.value.trim();
  const p = UI.inputPassword.value.trim();
  if (!u || !p) return;

  if (UI.btnDoLogin) UI.btnDoLogin.disabled = true;
  if (UI.btnLoginText) UI.btnLoginText.textContent = 'در حال ارتباط با سرور...';
  if (UI.loginProgressBox) UI.loginProgressBox.style.display = 'block';

  const anim = startProgressAnimation((percent, msg) => {
    if (UI.tvLoginStatus) {
      UI.tvLoginStatus.textContent = msg;
      UI.tvLoginStatus.style.color = 'var(--text-secondary)';
    }
    if (UI.tvLoginPercent) UI.tvLoginPercent.textContent = toPersianDigits(`${percent}٪`);
    if (UI.pbLoginIndicator) UI.pbLoginIndicator.style.width = `${percent}%`;
  });

  try {
    const endpoint = `${getApiBase()}/api/courses`;
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: u, password: p })
    });

    const data = await resp.json().catch(() => ({}));

    if (!resp.ok) {
      let errMsg = data.error || `خطای ورود (${resp.status})`;
      if (resp.status === 401 || errMsg === '10') {
        errMsg = 'نام کاربری یا کلمه عبور اشتباه است.';
      }
      throw new Error(errMsg);
    }

    if (data.courses) {
      anim.finish('اطلاعات با موفقیت دریافت شد!');
      State.username = u;
      State.password = p;
      State.isLoggedIn = true;
      State.isDemo = false;
      localStorage.setItem('elearn_user', u);
      localStorage.setItem('elearn_pass', p);
      localStorage.setItem('elearn_logged_in', 'true');
      UI.tvSettingsUser.textContent = u;

      setTimeout(() => {
        UI.modalLogin.style.display = 'none';
        if (UI.loginProgressBox) UI.loginProgressBox.style.display = 'none';
        if (UI.btnDoLogin) UI.btnDoLogin.disabled = false;
        if (UI.btnLoginText) UI.btnLoginText.textContent = 'ورود و همگام‌سازی';
        parseCoursesData(data.courses, true);
      }, 650);
    } else {
      throw new Error('اطلاعاتی از سامانه دریافت نشد.');
    }
  } catch (err) {
    anim.stop();
    if (UI.tvLoginStatus) {
      UI.tvLoginStatus.textContent = err.message || 'خطا در ورود به سامانه!';
      UI.tvLoginStatus.style.color = '#EF4444';
    }
    if (UI.tvLoginPercent) UI.tvLoginPercent.textContent = '✕';
    if (UI.btnDoLogin) UI.btnDoLogin.disabled = false;
    if (UI.btnLoginText) UI.btnLoginText.textContent = 'تلاش مجدد';
  }
});

UI.btnSync.addEventListener('click', performSync);

UI.btnSettings.addEventListener('click', () => {
  UI.tvSettingsUser.textContent = State.username || 'وارد نشده';
  UI.inputProxyUrl.value = State.proxyUrl || '';
  if (UI.selectSyncInterval) UI.selectSyncInterval.value = String(State.syncIntervalHours || 3);
  NotifManager.updateUI();
  UI.modalSettings.style.display = 'flex';
});

UI.btnCloseSettings.addEventListener('click', () => {
  UI.modalSettings.style.display = 'none';
});

UI.btnSaveSettings.addEventListener('click', () => {
  State.proxyUrl = UI.inputProxyUrl.value.trim();
  localStorage.setItem('elearn_proxy_url', State.proxyUrl);
  if (UI.selectSyncInterval) {
    State.syncIntervalHours = parseInt(UI.selectSyncInterval.value, 10) || 3;
    localStorage.setItem('elearn_sync_interval_h', String(State.syncIntervalHours));
  }
  UI.modalSettings.style.display = 'none';
  showToast('تنظیمات ذخیره شد ✔️', 'success');
});

UI.btnLogout.addEventListener('click', () => {
  localStorage.removeItem('elearn_user');
  localStorage.removeItem('elearn_pass');
  localStorage.removeItem('elearn_logged_in');
  localStorage.removeItem('elearn_cached_courses');
  localStorage.removeItem('elearn_last_sync');
  localStorage.removeItem('elearn_last_sync_ts');
  State.isLoggedIn = false;
  State.isDemo = false;
  State.courses = [];
  State.activeExercises = [];
  State.expiredExercises = [];
  State.messages = [];
  UI.modalSettings.style.display = 'none';
  UI.modalLogin.style.display = 'flex';
  NotifManager.updateAppBadge(0);
  updateAllUI();
});

// ==========================================
// 11. Periodic Background Check (Respecting Interval)
// ==========================================
function maybePeriodicSync() {
  if (!State.isLoggedIn || State.isDemo || State.isSyncing) return;
  if (!navigator.onLine) return;
  const intervalMs = (State.syncIntervalHours || 3) * 3600 * 1000;
  if (State.lastSyncTs > 0 && (Date.now() - State.lastSyncTs) >= intervalMs) {
    performSync();
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    maybePeriodicSync();
    NotifManager.checkDeadlineReminders();
  }
});

setInterval(() => {
  if (State.isLoggedIn && !State.isDemo) {
    maybePeriodicSync();
    NotifManager.checkDeadlineReminders();
  }
}, 5 * 60 * 1000); // check every 5 min while open

// ==========================================
// 12. Initialization
// ==========================================
window.addEventListener('DOMContentLoaded', () => {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').then((reg) => {
      reg.update().catch(() => {});
    }).catch((err) => console.log('SW registration failed:', err));
  }

  const savedUser = localStorage.getItem('elearn_user');
  const savedPass = localStorage.getItem('elearn_pass');
  const savedLoggedIn = localStorage.getItem('elearn_logged_in') === 'true';
  const cachedCourses = localStorage.getItem('elearn_cached_courses');
  const lastSync = localStorage.getItem('elearn_last_sync');

  if (lastSync) UI.tvLastSync.textContent = lastSync;

  if (savedLoggedIn && savedUser && savedPass) {
    State.isLoggedIn = true;
    State.isDemo = false;
    State.username = savedUser;
    State.password = savedPass;
    UI.modalLogin.style.display = 'none';

    if (cachedCourses) {
      try {
        parseCoursesData(JSON.parse(cachedCourses), false);
      } catch (e) {
        console.error(e);
      }
      // Only auto-sync on launch if the configured interval (e.g. 3h) has already passed
      maybePeriodicSync();
    } else {
      performSync();
    }
  } else {
    UI.modalLogin.style.display = 'flex';
  }

  NotifManager.updateUI();
});
