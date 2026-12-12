const GAS_URL = 'https://script.google.com/macros/s/AKfycbwznh7vu8FHOSRfmY05dfbKNzkqg_3PwtbLuo8hJSbfxvDvgd_o-0lq6VOAKXKDeHxqMw/exec';
const LOCAL_PREFS_KEY = 'kitanabung_local_prefs_v3';
const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

let state = {
  settings: {
    name1: 'Nama',
    wa1: '08123456789',
    pin1: '',
    name2: 'Nama',
    wa2: '08123456789',
    pin2: ''
  },
  goals: [],
  transactions: [],
  wishlist: []
};

let localPrefs = loadLocalPrefs();
let currentUser = null; // 'p1' atau 'p2'
let currentTxType = 'deposit';
let currentAmountStr = '';
let enteredPin = '';
let isSettingsLoaded = false;
let isSyncing = false;

function loadLocalPrefs() {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_PREFS_KEY)) || { theme: 'light', privacy: false };
  } catch {
    return { theme: 'light', privacy: false };
  }
}

function saveLocalPrefs() {
  localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(localPrefs));
}

function setLoading(show, text = 'Menyinkronkan data...') {
  const bar = document.getElementById('loading-bar');
  document.getElementById('loading-text').textContent = text;
  bar.classList.toggle('hidden', !show);
}

function formatRp(num) {
  return 'Rp ' + Number(num || 0).toLocaleString('id-ID');
}

function normalizePhone(rawPhone) {
  let digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) {
    digits = '62' + digits.slice(1);
  }
  return digits;
}

function showToast(msg) {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.classList.remove('hidden');
  setTimeout(() => toast.classList.add('hidden'), 2800);
}

function isTxLocked(txDateStr) {
  const txTime = new Date(txDateStr).getTime();
  if (isNaN(txTime)) return false;
  return (Date.now() - txTime) > THREE_DAYS_MS;
}

function getPartnerInfo() {
  const n1 = state.settings.name1 || 'Nama';
  const n2 = state.settings.name2 || 'Nama';
  const w1 = state.settings.wa1 || '08123456789';
  const w2 = state.settings.wa2 || '08123456789';

  if (currentUser === 'p2') {
    return { meKey: 'p2', meName: n2, partnerName: n1, partnerWa: w1 };
  }
  return { meKey: 'p1', meName: n1, partnerName: n2, partnerWa: w2 };
}

// INIT & AUTO-SYNC SAAT TAB / APLIKASI AKTIF KEMBALI
document.addEventListener('DOMContentLoaded', async () => {
  document.getElementById('lock-screen').classList.add('hidden');
  applyTheme();
  applyPrivacy();
  syncSettingsUI();
  renderAll();
  await fetchCloudData(false, true);
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    fetchCloudData(false, false);
  }
});

setInterval(() => {
  if (document.visibilityState === 'visible') {
    fetchCloudData(false, false);
  }
}, 45000);

// CLOUD API (GOOGLE SPREADSHEET)
async function fetchCloudData(showSuccessToast = false, showLoadingOverlay = true) {
  if (isSyncing) return;
  isSyncing = true;
  if (showLoadingOverlay) setLoading(true, 'Memuat data...');

  try {
    const res = await fetch(`${GAS_URL}?t=${Date.now()}`);
    const data = await res.json();
    if (data.status === 'ok') {
      const s = data.settings || {};
      state.settings = {
        name1: String(s.name1 || '').trim() || 'Nama',
        wa1: String(s.wa1 || '').trim() || '08123456789',
        pin1: String(s.pin1 || '').trim(),
        name2: String(s.name2 || '').trim() || 'Nama',
        wa2: String(s.wa2 || '').trim() || '08123456789',
        pin2: String(s.pin2 || '').trim()
      };

      state.goals = (data.goals || []).map(g => ({
        ...g,
        target: Number(g.target || 0)
      }));
      state.transactions = (data.transactions || []).map(t => ({
        ...t,
        amount: Number(t.amount || 0),
        date: String(t.date || new Date().toISOString())
      }));
      state.wishlist = (data.wishlist || []).map(w => ({
        ...w,
        price: Number(w.price || 0),
        done: String(w.done).toLowerCase() === 'true',
        goalId: String(w.goalId || '').trim()
      }));

      isSettingsLoaded = true;
      syncSettingsUI();
      checkPinRequirement();
      renderAll();

      if (showSuccessToast) showToast('Data tersinkron dari Spreadsheet');
    } else if (showLoadingOverlay) {
      showToast('Gagal memuat: ' + (data.message || 'Error'));
    }
  } catch (err) {
    console.error(err);
    if (showLoadingOverlay) {
      showToast('Gagal terhubung ke Spreadsheet. Cek koneksi internet.');
    }
  } finally {
    isSyncing = false;
    if (showLoadingOverlay) setLoading(false);
  }
}

function checkPinRequirement() {
  const hasPin1 = /^\d{4}$/.test(state.settings.pin1);
  const hasPin2 = /^\d{4}$/.test(state.settings.pin2);

  if (!hasPin1 && !hasPin2) {
    if (!currentUser) currentUser = 'p1';
    document.getElementById('lock-screen').classList.add('hidden');
    return;
  }

  if (!currentUser) {
    document.getElementById('lock-subtitle').textContent = 'Masukkan PIN pribadimu untuk masuk';
    document.getElementById('lock-screen').classList.remove('hidden');
  }
}

async function postCloudAction(payload, loadingMsg = 'Menyimpan...') {
  setLoading(true, loadingMsg);
  try {
    const url = `${GAS_URL}?payload=${encodeURIComponent(JSON.stringify(payload))}&t=${Date.now()}`;
    const res = await fetch(url);
    const data = await res.json();
    if (data.status !== 'ok') {
      throw new Error(data.message || 'Gagal menyimpan');
    }
    return true;
  } catch (err) {
    console.error('Error simpan:', err);
    showToast(err.message);
    return false;
  } finally {
    setLoading(false);
  }
}

// DUAL PIN LOCK
function enterPin(digit) {
  if (!isSettingsLoaded) {
    showToast('Tunggu sebentar, sedang memuat pengaturan...');
    return;
  }
  if (enteredPin.length >= 4) return;
  enteredPin += digit;
  updatePinDots();

  if (enteredPin.length === 4) {
    const p1 = state.settings.pin1;
    const p2 = state.settings.pin2;

    if (p1 && enteredPin === p1) {
      currentUser = 'p1';
      unlockSuccess();
    } else if (p2 && enteredPin === p2) {
      currentUser = 'p2';
      unlockSuccess();
    } else {
      document.getElementById('lock-subtitle').textContent = 'PIN salah, coba lagi!';
      setTimeout(() => {
        enteredPin = '';
        updatePinDots();
        document.getElementById('lock-subtitle').textContent = 'Masukkan PIN pribadimu untuk masuk';
      }, 650);
    }
  }
}

function unlockSuccess() {
  document.getElementById('lock-screen').classList.add('hidden');
  enteredPin = '';
  updatePinDots();
  renderAll();
  const info = getPartnerInfo();
  showToast(`Selamat datang, ${info.meName}`);
}

function lockApp() {
  const hasPin = /^\d{4}$/.test(state.settings.pin1) || /^\d{4}$/.test(state.settings.pin2);
  if (!hasPin) {
    showToast('Atur PIN 4 digit dulu di menu Riwayat > Pengaturan');
    switchTab('history');
    return;
  }
  currentUser = null;
  enteredPin = '';
  updatePinDots();
  document.getElementById('lock-subtitle').textContent = 'Masukkan PIN pribadimu untuk masuk';
  document.getElementById('lock-screen').classList.remove('hidden');
}

function deletePin() {
  enteredPin = enteredPin.slice(0, -1);
  updatePinDots();
}

function clearPin() {
  enteredPin = '';
  updatePinDots();
}

function updatePinDots() {
  const dots = document.querySelectorAll('#pin-dots span');
  dots.forEach((dot, idx) => {
    dot.classList.toggle('filled', idx < enteredPin.length);
  });
}

// THEME & PRIVACY
function applyTheme() {
  document.documentElement.setAttribute('data-theme', localPrefs.theme || 'light');
}

function toggleTheme() {
  localPrefs.theme = localPrefs.theme === 'light' ? 'dark' : 'light';
  saveLocalPrefs();
  applyTheme();
}

function applyPrivacy() {
  document.body.classList.toggle('privacy-masked', !!localPrefs.privacy);
}

function togglePrivacy() {
  localPrefs.privacy = !localPrefs.privacy;
  saveLocalPrefs();
  applyPrivacy();
  showToast(localPrefs.privacy ? 'Saldo disembunyikan' : 'Saldo ditampilkan');
}

// NAVIGATION
function switchTab(tabName) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById(`view-${tabName}`).classList.add('active');
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
}

// CALCULATIONS (TERMASUK TABUNGAN UMUM & PER CELENGAN)
function getGoalStats(goalId) {
  const targetGoal = String(goalId || 'general');
  const txs = state.transactions.filter(t => String(t.goalId || 'general') === targetGoal);
  let p1 = 0, p2 = 0;
  txs.forEach(t => {
    const amt = Number(t.amount || 0);
    if (t.type === 'deposit') {
      if (t.person === 'p1') p1 += amt;
      else if (t.person === 'p2') p2 += amt;
    } else if (t.type === 'jajan') {
      p1 -= amt / 2;
      p2 -= amt / 2;
    } else {
      if (t.person === 'p1') p1 -= amt;
      else if (t.person === 'p2') p2 -= amt;
    }
  });
  return {
    p1: Math.max(0, Math.round(p1)),
    p2: Math.max(0, Math.round(p2)),
    total: Math.max(0, Math.round(p1 + p2))
  };
}

function calculateStreak() {
  if (!state.transactions.length) return 0;
  const dates = [...new Set(
    state.transactions
      .filter(t => t.type === 'deposit')
      .map(t => String(t.date).slice(0, 10))
  )].sort().reverse();
  if (!dates.length) return 0;
  let streak = 1;
  for (let i = 0; i < dates.length - 1; i++) {
    const d1 = new Date(dates[i]);
    const d2 = new Date(dates[i + 1]);
    const diffDays = Math.round((d1 - d2) / (1000 * 60 * 60 * 24));
    if (diffDays === 1) streak++;
    else break;
  }
  return streak;
}

// RENDERING
function renderAll() {
  const name1 = state.settings.name1 || 'Nama';
  const name2 = state.settings.name2 || 'Nama';
  const info = getPartnerInfo();

  document.getElementById('active-user-badge').textContent = `Akun: ${info.meName}`;
  document.getElementById('couple-title').textContent = `${name1} & ${name2}`;
  document.getElementById('name-p1-card').textContent = name1;
  document.getElementById('name-p2-card').textContent = name2;
  document.getElementById('radio-p1-name').textContent = name1;
  document.getElementById('radio-p2-name').textContent = name2;
  document.getElementById('opt-p1').textContent = name1;
  document.getElementById('opt-p2').textContent = name2;

  let totalSaved = 0, totalTarget = 0, totalP1 = 0, totalP2 = 0;
  state.transactions.forEach(t => {
    const amt = Number(t.amount || 0);
    if (t.type === 'deposit') {
      totalSaved += amt;
      if (t.person === 'p1') totalP1 += amt;
      else if (t.person === 'p2') totalP2 += amt;
    } else if (t.type === 'jajan') {
      totalSaved -= amt;
      totalP1 -= amt / 2;
      totalP2 -= amt / 2;
    } else {
      totalSaved -= amt;
      if (t.person === 'p1') totalP1 -= amt;
      else if (t.person === 'p2') totalP2 -= amt;
    }
  });

  totalP1 = Math.max(0, Math.round(totalP1));
  totalP2 = Math.max(0, Math.round(totalP2));

  state.goals.forEach(g => {
    totalTarget += Number(g.target || 0);
  });

  document.getElementById('total-balance').textContent = formatRp(totalSaved);
  document.getElementById('streak-badge').textContent = `${calculateStreak()} Hari Streak`;

  if (totalTarget > 0) {
    const overallPct = Math.min(100, Math.max(0, Math.round((totalSaved / totalTarget) * 100)));
    document.getElementById('total-progress-bar').style.width = `${overallPct}%`;
    document.getElementById('total-progress-text').textContent = `${overallPct}% dari total target`;
    document.getElementById('total-target-text').textContent = `Target: ${formatRp(totalTarget)}`;
  } else {
    document.getElementById('total-progress-bar').style.width = totalSaved > 0 ? '100%' : '0%';
    document.getElementById('total-progress-text').textContent = 'Tabungan Umum';
    document.getElementById('total-target-text').textContent = 'Tanpa target khusus';
  }

  const sumContrib = totalP1 + totalP2;
  const pct1 = sumContrib > 0 ? Math.round((totalP1 / sumContrib) * 100) : 0;
  const pct2 = sumContrib > 0 ? 100 - pct1 : 0;
  document.getElementById('contrib-p1').textContent = formatRp(totalP1);
  document.getElementById('contrib-p2').textContent = formatRp(totalP2);
  document.getElementById('pct-p1').textContent = `${pct1}%`;
  document.getElementById('pct-p2').textContent = `${pct2}%`;

  renderGoals();
  renderWishlist();
  populateGoalSelects();
  populateMonthSelect();
  renderHistory();
}

function renderGoals() {
  const homeSection = document.getElementById('home-goals-section');
  const homeList = document.getElementById('home-goals-list');
  const allList = document.getElementById('all-goals-list');
  const name1 = state.settings.name1 || 'Nama';
  const name2 = state.settings.name2 || 'Nama';

  if (!state.goals.length) {
    homeSection.classList.add('hidden');
    allList.innerHTML = `
      <div class="goal-card" style="text-align:center; padding:24px 16px;">
        <div class="goal-title">Belum Ada Celengan Target</div>
        <p class="section-desc" style="margin:6px 0 14px;">Kamu sudah bisa langsung setor ke Tabungan Umum, atau buat celengan target khusus di sini.</p>
        <button class="btn-sm-primary" onclick="openGoalModal()">+ Tambah Celengan</button>
      </div>
    `;
    return;
  }

  homeSection.classList.remove('hidden');
  homeList.innerHTML = '';
  allList.innerHTML = '';

  const orderedGoals = [...state.goals].reverse();

  orderedGoals.forEach((g, idx) => {
    const stats = getGoalStats(g.id);
    const pct = g.target > 0 ? Math.min(100, Math.max(0, Math.round((stats.total / g.target) * 100))) : 0;
    const halfTarget = g.target / 2;

    const splitHtml = g.split === 'split'
      ? `<div class="split-info">
           <span>${name1}: <strong class="money-value">${formatRp(stats.p1)}</strong> / ${formatRp(halfTarget)}</span>
           <span>${name2}: <strong class="money-value">${formatRp(stats.p2)}</strong> / ${formatRp(halfTarget)}</span>
         </div>`
      : `<div class="split-info">
           <span>${name1}: <strong class="money-value">${formatRp(stats.p1)}</strong></span>
           <span>${name2}: <strong class="money-value">${formatRp(stats.p2)}</strong></span>
         </div>`;

    const cardHtml = `
      <div class="goal-card">
        <div class="goal-top">
          <div class="goal-title-wrap">
            <div class="goal-emoji">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--primary)" stroke-width="2.2"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>
            </div>
            <div>
              <div class="goal-title">${g.title}</div>
              <div class="goal-holder">Disimpan di: ${g.holder || 'Rekening Bersama'}</div>
            </div>
          </div>
          <span class="goal-badge">${g.split === 'split' ? '50:50' : 'Bebas'} • ${pct}%</span>
        </div>
        <div class="goal-amounts">
          <strong class="money-value">${formatRp(stats.total)}</strong>
          <span class="money-value">Target ${formatRp(g.target)}</span>
        </div>
        <div class="goal-bar-bg">
          <div class="goal-bar-fill" style="width: ${pct}%"></div>
        </div>
        ${splitHtml}
        <div class="goal-footer-actions">
          <button class="action-pill setor" onclick="quickSetorGoal('${g.id}')">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
            Setor
          </button>
          <button class="action-pill chat" onclick="shareWhatsAppGoal('${g.id}')">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path></svg>
            Chat
          </button>
          <button class="action-pill edit" onclick="openEditGoalModal('${g.id}')" title="Edit Celengan">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
          </button>
          <button class="action-pill hapus" onclick="deleteGoal('${g.id}')" title="Hapus Celengan">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
          </button>
        </div>
      </div>
    `;

    if (idx < 3) homeList.innerHTML += cardHtml;
    allList.innerHTML += cardHtml;
  });
}

function populateMonthSelect() {
  const monthSelect = document.getElementById('filter-month');
  if (!monthSelect) return;
  const currentVal = monthSelect.value || 'all';

  const months = [...new Set(
    state.transactions
      .map(t => String(t.date || '').slice(0, 7))
      .filter(m => /^\d{4}-\d{2}$/.test(m))
  )].sort().reverse();

  const formatter = new Intl.DateTimeFormat('id-ID', { month: 'short', year: 'numeric' });
  monthSelect.innerHTML = `<option value="all">Semua Bulan</option>` +
    months.map(ym => {
      const [y, m] = ym.split('-');
      const label = formatter.format(new Date(Number(y), Number(m) - 1, 1));
      return `<option value="${ym}">${label}</option>`;
    }).join('');

  monthSelect.value = months.includes(currentVal) ? currentVal : 'all';
}

function renderHistory() {
  const homeTx = document.getElementById('home-tx-list');
  const fullTx = document.getElementById('full-tx-list');
  const fGoal = document.getElementById('filter-goal').value;
  const fPerson = document.getElementById('filter-person').value;
  const fMonth = document.getElementById('filter-month') ? document.getElementById('filter-month').value : 'all';

  const sorted = [...state.transactions].sort((a, b) => new Date(b.date) - new Date(a.date));

  homeTx.innerHTML = sorted.slice(0, 4).map(t => buildTxItemHTML(t)).join('') || '<p class="section-desc">Belum ada catatan nabung.</p>';

  const filtered = sorted.filter(t => {
    if (fGoal !== 'all' && String(t.goalId) !== fGoal) return false;
    if (fPerson !== 'all' && t.person !== fPerson) return false;
    if (fMonth !== 'all' && String(t.date || '').slice(0, 7) !== fMonth) return false;
    return true;
  });

  let sumIn = 0;
  let sumOut = 0;
  filtered.forEach(t => {
    const amt = Number(t.amount || 0);
    if (t.type === 'deposit') sumIn += amt;
    else sumOut += amt;
  });
  const elIn = document.getElementById('hist-sum-in');
  const elOut = document.getElementById('hist-sum-out');
  if (elIn) elIn.textContent = formatRp(sumIn);
  if (elOut) elOut.textContent = formatRp(sumOut);

  fullTx.innerHTML = filtered.map(t => buildTxItemHTML(t)).join('') || '<p class="section-desc">Belum ada transaksi tercatat pada filter ini.</p>';
}

function buildTxItemHTML(t) {
  const goal = state.goals.find(g => String(g.id) === String(t.goalId));
  const goalLabel = goal ? goal.title : 'Tabungan Umum';
  const dateStr = new Date(t.date).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
  const sign = t.type === 'deposit' ? '+' : '−';
  const locked = isTxLocked(t.date);

  let avatarHtml = '';
  let actorLabel = '';

  if (t.type === 'jajan' || t.person === 'both') {
    avatarHtml = `
      <div class="tx-jajan-icon">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--warning)" stroke-width="2.2"><path d="M18 8h1a4 4 0 0 1 0 8h-1"></path><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"></path><line x1="6" y1="1" x2="6" y2="4"></line><line x1="10" y1="1" x2="10" y2="4"></line><line x1="14" y1="1" x2="14" y2="4"></line></svg>
      </div>`;
    actorLabel = 'Jajan Berdua';
  } else {
    const isP1 = t.person === 'p1';
    const personName = isP1 ? (state.settings.name1 || 'Nama') : (state.settings.name2 || 'Nama');
    const avatarSrc = isP1 ? 'images/1.jpeg' : 'images/2.jpeg';
    const fallback = `https://ui-avatars.com/api/?name=${encodeURIComponent(personName)}&background=${isP1 ? '6366f1' : 'ec4899'}&color=fff`;
    avatarHtml = `<img class="tx-avatar" src="${avatarSrc}" alt="${personName}" onerror="this.src='${fallback}'">`;
    actorLabel = personName;
  }

  const actionBtnHtml = locked
    ? `<button class="btn-tx-del" style="opacity: 0.45;" onclick="showToast('Transaksi > 3 hari terkunci. Hapus lewat Spreadsheet.')" title="Terkunci (> 3 hari)">
         <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>
       </button>`
    : `<button class="btn-tx-del" onclick="deleteTx('${t.id}')" title="Hapus">
         <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
       </button>`;

  return `
    <div class="tx-item">
      <div class="tx-left">
        ${avatarHtml}
        <div class="tx-info">
          <div class="tx-title">${t.type === 'jajan' ? (t.note || 'Jajan Berdua') : goalLabel}</div>
          <div class="tx-sub">${actorLabel} • ${dateStr}${t.type !== 'jajan' && t.note ? ' • ' + t.note : ' • ' + goalLabel}</div>
        </div>
      </div>
      <div class="tx-right">
        <div class="tx-amount ${t.type} money-value">${sign}${formatRp(t.amount)}</div>
        ${actionBtnHtml}
      </div>
    </div>
  `;
}

function renderWishlist() {
  const box = document.getElementById('wishlist-container');
  if (!state.wishlist.length) {
    box.innerHTML = '<p class="section-desc">Belum ada wishlist. Yuk tulis impian kalian berdua!</p>';
    return;
  }

  const activeItems = state.wishlist.filter(w => !w.done);
  const doneItems = state.wishlist.filter(w => w.done);

  const buildActiveCard = (w) => {
    const linkedGoal = w.goalId ? state.goals.find(g => String(g.id) === String(w.goalId)) : null;

    if (linkedGoal) {
      const stats = getGoalStats(linkedGoal.id);
      const targetVal = Number(linkedGoal.target || w.price || 0);
      const isFull = targetVal > 0 && stats.total >= targetVal;
      const pct = targetVal > 0 ? Math.min(100, Math.max(0, Math.round((stats.total / targetVal) * 100))) : 0;

      return `
        <div class="wish-card">
          <div class="wish-top">
            <div>
              <div class="goal-title">${w.title}</div>
              <div class="tx-sub money-value">Target: ${formatRp(targetVal)}${w.note ? ' • ' + w.note : ''}</div>
            </div>
            <span class="wish-linked-badge">Sedang Ditabung</span>
          </div>

          <div class="wish-saving-box">
            <div class="wish-saving-meta">
              <span>Terkumpul: <strong class="money-value">${formatRp(stats.total)}</strong></span>
              <span>${pct}%${isFull ? ' • Penuh' : ''}</span>
            </div>
            <div class="wish-saving-bar-bg">
              <div class="wish-saving-bar-fill ${isFull ? 'full' : ''}" style="width: ${pct}%"></div>
            </div>
          </div>

          <div class="wish-footer-linked">
            <button class="wish-btn-done ${isFull ? 'ready' : 'locked-wait'}" onclick="confirmWishDone('${w.id}')">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>
              ${isFull ? 'Konfirmasi Terpenuhi' : 'Menunggu Penuh'}
            </button>
            <button class="wish-btn-goto" onclick="switchTab('goals')" title="Setor lewat menu Beranda atau Celengan">
              Celengan
            </button>
            <button class="wish-icon-btn del" onclick="deleteWish('${w.id}')" title="Hapus Wishlist">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
            </button>
          </div>
        </div>
      `;
    }

    return `
      <div class="wish-card">
        <div class="wish-top">
          <div>
            <div class="goal-title">${w.title}</div>
            <div class="tx-sub money-value">Estimasi: ${formatRp(w.price)}${w.note ? ' • ' + w.note : ''}</div>
          </div>
        </div>

        <div class="wish-footer-actions">
          <button class="wish-btn-done" onclick="confirmWishDone('${w.id}')">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>
            Terpenuhi
          </button>
          <button class="wish-btn-save" onclick="convertWishToGoal('${w.id}')">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="16"></line><line x1="8" y1="12" x2="16" y2="12"></line></svg>
            Nabungin
          </button>
          <button class="wish-icon-btn edit" onclick="openEditWishModal('${w.id}')" title="Edit Wishlist">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
          </button>
          <button class="wish-icon-btn del" onclick="deleteWish('${w.id}')" title="Hapus Wishlist">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
          </button>
        </div>
      </div>
    `;
  };

  const buildDoneCard = (w) => `
    <div class="wish-card fulfilled">
      <div class="wish-top">
        <div>
          <div class="goal-title">${w.title}</div>
          <div class="tx-sub money-value">Estimasi: ${formatRp(w.price)}${w.note ? ' • ' + w.note : ''}</div>
        </div>
        <span class="wish-done-badge">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>
          Terpenuhi
        </span>
      </div>
      <div class="wish-footer-locked">
        <span class="wish-locked-label">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>
          Impian tercapai &amp; dikunci
        </span>
        <button class="wish-icon-btn del" style="width: 34px; height: 34px;" onclick="deleteWish('${w.id}')" title="Hapus Riwayat Wishlist">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
        </button>
      </div>
    </div>
  `;

  let html = activeItems.map(buildActiveCard).join('');

  if (doneItems.length) {
    html += `<div class="wish-section-divider">Sudah Terpenuhi (${doneItems.length})</div>`;
    html += doneItems.map(buildDoneCard).join('');
  }

  box.innerHTML = html;
}

function populateGoalSelects() {
  const txSelect = document.getElementById('tx-goal');
  const filterSelect = document.getElementById('filter-goal');
  const currentFilter = filterSelect.value;

  txSelect.innerHTML = `<option value="general">Tabungan Umum (Tanpa Target)</option>` +
    state.goals.map(g => `<option value="${g.id}">${g.title}</option>`).join('');

  filterSelect.innerHTML = `<option value="all">Semua Tabungan</option>` +
    `<option value="general">Tabungan Umum</option>` +
    state.goals.map(g => `<option value="${g.id}">${g.title}</option>`).join('');
  filterSelect.value = currentFilter || 'all';
}

// MODALS, OVERDRAFT HINT & CUSTOM KEYPAD
function openTxModal(type = 'deposit') {
  setTxType(type);
  const activeKey = currentUser || 'p1';
  const radio = document.querySelector(`input[name="tx-person"][value="${activeKey}"]`);
  if (radio) radio.checked = true;

  currentAmountStr = '';
  updateAmountDisplay();
  document.getElementById('tx-note').value = '';
  document.getElementById('modal-tx').classList.remove('hidden');
  updateAvailableSaldoHint();
}

function quickSetorGoal(goalId) {
  openTxModal('deposit');
  document.getElementById('tx-goal').value = goalId;
  updateAvailableSaldoHint();
}

function setTxType(type) {
  currentTxType = type;
  document.getElementById('tab-deposit').classList.toggle('active', type === 'deposit');
  document.getElementById('tab-jajan').classList.toggle('active', type === 'jajan');
  document.getElementById('tab-withdraw').classList.toggle('active', type === 'withdraw');

  const personGroup = document.getElementById('tx-person-group');
  const jajanBanner = document.getElementById('jajan-info-banner');
  const noteInput = document.getElementById('tx-note');
  const noteLabel = document.getElementById('tx-note-label');
  const titleEl = document.getElementById('modal-tx-title');

  if (type === 'deposit') {
    titleEl.textContent = 'Setor Tabungan';
    personGroup.classList.remove('hidden');
    jajanBanner.classList.add('hidden');
    noteLabel.textContent = 'Catatan (Opsional)';
    noteInput.placeholder = 'Misal: Sisa uang jajan hari ini';
  } else if (type === 'jajan') {
    titleEl.textContent = 'Catat Jajan Berdua';
    personGroup.classList.add('hidden');
    jajanBanner.classList.remove('hidden');
    noteLabel.textContent = 'Jajan Apa / Di Mana? (Wajib)';
    noteInput.placeholder = 'Misal: Mie ayam & es teh berdua';
  } else {
    titleEl.textContent = 'Tarik Dana Pribadi';
    personGroup.classList.remove('hidden');
    jajanBanner.classList.add('hidden');
    noteLabel.textContent = 'Alasan Penarikan (Wajib)';
    noteInput.placeholder = 'Misal: Keperluan mendadak';
  }
  updateAvailableSaldoHint();
}

function updateAvailableSaldoHint() {
  const hintEl = document.getElementById('tx-saldo-hint');
  if (!hintEl) return;

  if (currentTxType === 'deposit') {
    hintEl.classList.add('hidden');
    return;
  }

  const goalId = document.getElementById('tx-goal').value || 'general';
  const stats = getGoalStats(goalId);

  if (currentTxType === 'jajan') {
    hintEl.textContent = `Saldo tersedia di sumber ini: ${formatRp(stats.total)}`;
    hintEl.classList.remove('hidden');
  } else {
    const person = document.querySelector('input[name="tx-person"]:checked')?.value || 'p1';
    const personName = person === 'p1' ? (state.settings.name1 || 'Nama') : (state.settings.name2 || 'Nama');
    const maxPerson = person === 'p1' ? stats.p1 : stats.p2;
    hintEl.textContent = `Saldo ${personName} di sumber ini: ${formatRp(maxPerson)}`;
    hintEl.classList.remove('hidden');
  }
}

function appendDigit(d) {
  if (currentAmountStr.length >= 11) return;
  if (currentAmountStr === '' && (d === '0' || d === '000')) return;
  currentAmountStr += d;
  updateAmountDisplay();
}

function backspaceDigit() {
  currentAmountStr = currentAmountStr.slice(0, -1);
  updateAmountDisplay();
}

function updateAmountDisplay() {
  const val = Number(currentAmountStr || 0);
  document.getElementById('tx-amount-display').textContent = formatRp(val);
}

async function submitTransaction() {
  const amount = Number(currentAmountStr || 0);
  if (amount <= 0) {
    showToast('Masukkan nominal terlebih dahulu');
    return;
  }
  const goalId = document.getElementById('tx-goal').value || 'general';
  const person = currentTxType === 'jajan'
    ? 'both'
    : document.querySelector('input[name="tx-person"]:checked').value;
  const note = document.getElementById('tx-note').value.trim();

  // PENCEGAHAN SALDO MINUS (OVERDRAFT CHECK)
  if (currentTxType === 'jajan') {
    if (!note) {
      showToast('Tulis jajan apa dulu ya!');
      return;
    }
    const stats = getGoalStats(goalId);
    if (amount > stats.total) {
      showToast(`Saldo tidak cukup! Maksimal jajan: ${formatRp(stats.total)}`);
      return;
    }
  }

  if (currentTxType === 'withdraw') {
    if (!note) {
      showToast('Isi alasan penarikan dana dulu ya!');
      return;
    }
    const stats = getGoalStats(goalId);
    const maxPerson = person === 'p1' ? stats.p1 : stats.p2;
    const personName = person === 'p1' ? (state.settings.name1 || 'Nama') : (state.settings.name2 || 'Nama');
    if (amount > maxPerson) {
      showToast(`Saldo ${personName} di sumber ini hanya ${formatRp(maxPerson)}`);
      return;
    }
  }

  const newTx = {
    id: 't_' + Date.now(),
    goalId,
    person,
    type: currentTxType,
    amount,
    note,
    date: new Date().toISOString()
  };

  const ok = await postCloudAction({ action: 'add_transaction', data: newTx }, 'Menyimpan ke Spreadsheet...');
  if (!ok) return;

  state.transactions.push(newTx);
  closeModal('modal-tx');
  renderAll();

  if (currentTxType === 'deposit') {
    showToast('Setoran tersimpan');
  } else if (currentTxType === 'jajan') {
    showToast('Pengeluaran jajan berdua tercatat');
  } else {
    showToast('Penarikan pribadi dicatat');
  }
}

async function deleteTx(id) {
  const tx = state.transactions.find(t => String(t.id) === String(id));
  if (tx && isTxLocked(tx.date)) {
    showToast('Transaksi > 3 hari terkunci. Hapus langsung di Spreadsheet.');
    return;
  }

  if (!confirm('Hapus catatan transaksi ini dari Spreadsheet?')) return;
  const ok = await postCloudAction({ action: 'delete_transaction', id }, 'Menghapus transaksi...');
  if (!ok) return;

  state.transactions = state.transactions.filter(t => String(t.id) !== String(id));
  renderAll();
  showToast('Transaksi dihapus');
}

// GOALS CRUD (TAMBAH & EDIT CELENGAN)
function openGoalModal() {
  document.getElementById('modal-goal-title').textContent = 'Buat Celengan Baru';
  document.getElementById('btn-submit-goal').textContent = 'Buat Celengan';
  document.getElementById('goal-edit-id').value = '';
  document.getElementById('goal-title').value = '';
  document.getElementById('goal-target').value = '';
  document.getElementById('goal-split').value = 'free';
  document.getElementById('goal-holder').value = '';
  document.getElementById('modal-goal').classList.remove('hidden');
}

function openEditGoalModal(id) {
  const goal = state.goals.find(g => String(g.id) === String(id));
  if (!goal) return;

  document.getElementById('modal-goal-title').textContent = 'Edit Celengan';
  document.getElementById('btn-submit-goal').textContent = 'Simpan Perubahan';
  document.getElementById('goal-edit-id').value = goal.id;
  document.getElementById('goal-title').value = goal.title;
  document.getElementById('goal-target').value = goal.target;
  document.getElementById('goal-split').value = goal.split || 'free';
  document.getElementById('goal-holder').value = goal.holder || '';
  document.getElementById('modal-goal').classList.remove('hidden');
}

async function submitGoal() {
  const editId = document.getElementById('goal-edit-id').value.trim();
  const title = document.getElementById('goal-title').value.trim();
  const target = Number(document.getElementById('goal-target').value);
  const split = document.getElementById('goal-split').value;
  const holder = document.getElementById('goal-holder').value.trim();

  if (!title || target <= 0) {
    showToast('Lengkapi nama tujuan dan target nominal');
    return;
  }

  if (editId) {
    const updatedGoal = { id: editId, title, icon: '', target, split, holder };
    const ok = await postCloudAction({ action: 'update_goal', data: updatedGoal }, 'Memperbarui celengan...');
    if (!ok) return;

    const existing = state.goals.find(g => String(g.id) === editId);
    if (existing) {
      existing.title = title;
      existing.target = target;
      existing.split = split;
      existing.holder = holder;
    }
    state.wishlist.forEach(w => {
      if (String(w.goalId) === editId) {
        w.title = title;
        w.price = target;
      }
    });

    closeModal('modal-goal');
    renderAll();
    showToast('Celengan diperbarui');
    return;
  }

  const newGoal = {
    id: 'g_' + Date.now(),
    title,
    icon: '',
    target,
    split,
    holder
  };

  const ok = await postCloudAction({ action: 'add_goal', data: newGoal }, 'Membuat celengan...');
  if (!ok) return;

  state.goals.push(newGoal);
  closeModal('modal-goal');
  renderAll();
  showToast('Celengan baru tersimpan');
}

async function deleteGoal(id) {
  if (!confirm('Hapus celengan ini? Transaksi di dalamnya akan tetap tersimpan di Tabungan Umum.')) return;
  const ok = await postCloudAction({ action: 'delete_goal', id }, 'Menghapus celengan...');
  if (!ok) return;

  state.goals = state.goals.filter(g => String(g.id) !== String(id));
  state.transactions.forEach(t => {
    if (String(t.goalId) === String(id)) t.goalId = 'general';
  });
  state.wishlist.forEach(w => {
    if (String(w.goalId) === String(id)) w.goalId = '';
  });
  renderAll();
  showToast('Celengan dihapus');
}

// WISHLIST CRUD
function openWishModal() {
  document.getElementById('modal-wish-title').textContent = 'Tambah Wishlist Berdua';
  document.getElementById('btn-submit-wish').textContent = 'Simpan Wishlist';
  document.getElementById('wish-edit-id').value = '';
  document.getElementById('wish-title').value = '';
  document.getElementById('wish-price').value = '';
  document.getElementById('wish-note').value = '';
  document.getElementById('modal-wish').classList.remove('hidden');
}

function openEditWishModal(id) {
  const wish = state.wishlist.find(w => String(w.id) === String(id));
  if (!wish) return;
  if (wish.done) {
    showToast('Wishlist yang sudah terpenuhi terkunci permanen');
    return;
  }

  document.getElementById('modal-wish-title').textContent = 'Edit Wishlist';
  document.getElementById('btn-submit-wish').textContent = 'Simpan Perubahan';
  document.getElementById('wish-edit-id').value = wish.id;
  document.getElementById('wish-title').value = wish.title;
  document.getElementById('wish-price').value = wish.price;
  document.getElementById('wish-note').value = wish.note || '';
  document.getElementById('modal-wish').classList.remove('hidden');
}

async function submitWish() {
  const editId = document.getElementById('wish-edit-id').value.trim();
  const title = document.getElementById('wish-title').value.trim();
  const price = Number(document.getElementById('wish-price').value);
  const note = document.getElementById('wish-note').value.trim();

  if (!title || price <= 0) {
    showToast('Isi nama barang dan estimasi harga');
    return;
  }

  if (editId) {
    const existing = state.wishlist.find(w => String(w.id) === editId);
    if (existing && existing.done) {
      showToast('Wishlist sudah terpenuhi dan terkunci permanen');
      closeModal('modal-wish');
      return;
    }

    const updatedWish = {
      id: editId,
      title,
      price,
      note,
      done: false,
      goalId: existing ? (existing.goalId || '') : ''
    };
    const ok = await postCloudAction({ action: 'update_wish', data: updatedWish }, 'Memperbarui wishlist...');
    if (!ok) return;

    if (existing) {
      existing.title = title;
      existing.price = price;
      existing.note = note;
    }
    closeModal('modal-wish');
    renderWishlist();
    showToast('Wishlist diperbarui');
    return;
  }

  const newWish = { id: 'w_' + Date.now(), title, price, note, done: false, goalId: '' };
  const ok = await postCloudAction({ action: 'add_wish', data: newWish }, 'Menyimpan wishlist...');
  if (!ok) return;

  state.wishlist.push(newWish);
  closeModal('modal-wish');
  renderWishlist();
  showToast('Wishlist ditambahkan');
}

async function confirmWishDone(id) {
  const wish = state.wishlist.find(w => String(w.id) === String(id));
  if (!wish || wish.done) return;

  const linkedGoal = wish.goalId ? state.goals.find(g => String(g.id) === String(wish.goalId)) : null;
  if (linkedGoal) {
    const stats = getGoalStats(linkedGoal.id);
    const targetVal = Number(linkedGoal.target || wish.price || 0);
    if (stats.total < targetVal) {
      const kurang = formatRp(targetVal - stats.total);
      showToast(`Celengan belum penuh (kurang ${kurang}). Setor lewat Beranda / Celengan.`);
      return;
    }
  }

  const yakin = confirm(
    `Apakah kamu yakin wishlist "${wish.title}" sudah terpenuhi?\n\n` +
    `Setelah dikonfirmasi, item ini akan dipindahkan ke daftar bawah dan dikunci permanen (tidak bisa dibatalkan atau diedit lagi).`
  );
  if (!yakin) return;

  const updated = { ...wish, done: true };
  const ok = await postCloudAction({ action: 'update_wish', data: updated }, 'Mengonfirmasi terpenuhi...');
  if (!ok) return;

  wish.done = true;
  renderWishlist();
  showToast('Selamat! Wishlist ditandai terpenuhi & dikunci');
}

async function convertWishToGoal(id) {
  const wish = state.wishlist.find(w => String(w.id) === String(id));
  if (!wish) return;
  if (wish.done) {
    showToast('Wishlist sudah terpenuhi');
    return;
  }
  if (wish.goalId && state.goals.some(g => String(g.id) === String(wish.goalId))) {
    renderAll();
    switchTab('home');
    showToast('Celengan sudah dibuat. Silakan setor di Beranda atau Celengan.');
    return;
  }

  const newGoal = {
    id: 'g_' + Date.now(),
    title: wish.title,
    icon: '',
    target: wish.price,
    split: 'split',
    holder: 'Tabungan Bersama'
  };

  const okGoal = await postCloudAction({ action: 'add_goal', data: newGoal }, 'Membuat celengan...');
  if (!okGoal) return;

  const updatedWish = { ...wish, goalId: newGoal.id };
  const okWish = await postCloudAction({ action: 'update_wish', data: updatedWish }, 'Menghubungkan wishlist...');
  if (!okWish) return;

  state.goals.push(newGoal);
  wish.goalId = newGoal.id;
  renderAll();
  switchTab('home');
  showToast('Celengan dibuat & tampil di Beranda serta Celengan');
}

async function deleteWish(id) {
  if (!confirm('Hapus item wishlist ini?')) return;
  const ok = await postCloudAction({ action: 'delete_wish', id }, 'Menghapus wishlist...');
  if (!ok) return;
  state.wishlist = state.wishlist.filter(w => String(w.id) !== String(id));
  renderWishlist();
  showToast('Wishlist dihapus');
}

// LANGSUNG TAMPILKAN PILIHAN APLIKASI WA BAWAAN HP (SEKALI KLIK)
function openWhatsApp(rawPhone, msg) {
  const phone = normalizePhone(rawPhone);
  const encodedText = encodeURIComponent(msg);
  const query = phone ? `phone=${phone}&text=${encodedText}` : `text=${encodedText}`;
  const isAndroid = /Android/i.test(navigator.userAgent);

  if (isAndroid) {
    window.location.href = `intent://send?${query}#Intent;scheme=whatsapp;end`;
  } else {
    window.location.href = `whatsapp://send?${query}`;
  }
}

function shareWhatsAppGoal(goalId) {
  const g = state.goals.find(x => String(x.id) === String(goalId));
  if (!g) return;
  const stats = getGoalStats(goalId);
  const sisa = Math.max(0, g.target - stats.total);
  const pct = Math.min(100, Math.max(0, Math.round((stats.total / g.target) * 100)));
  const partner = getPartnerInfo();
  const n1 = state.settings.name1 || 'Nama';
  const n2 = state.settings.name2 || 'Nama';

  const msg = `Halo ${partner.partnerName}, update celengan *${g.title}* kita:\n` +
    `- Terkumpul: *${formatRp(stats.total)}* (${pct}%)\n` +
    `- ${n1}: ${formatRp(stats.p1)}\n` +
    `- ${n2}: ${formatRp(stats.p2)}\n` +
    `- Kurang *${formatRp(sisa)}* lagi menuju target.\n\nSemangat nabung bareng.`;

  openWhatsApp(partner.partnerWa, msg);
}

// SETTINGS & EXPORT
function syncSettingsUI() {
  document.getElementById('set-name1').value = state.settings.name1 || 'Nama';
  document.getElementById('set-wa1').value = state.settings.wa1 || '08123456789';
  document.getElementById('set-pin1').value = state.settings.pin1 || '';
  document.getElementById('set-name2').value = state.settings.name2 || 'Nama';
  document.getElementById('set-wa2').value = state.settings.wa2 || '08123456789';
  document.getElementById('set-pin2').value = state.settings.pin2 || '';
}

async function saveSettings() {
  const name1 = document.getElementById('set-name1').value.trim() || 'Nama';
  const wa1 = document.getElementById('set-wa1').value.trim() || '08123456789';
  const pin1 = document.getElementById('set-pin1').value.trim();
  const name2 = document.getElementById('set-name2').value.trim() || 'Nama';
  const wa2 = document.getElementById('set-wa2').value.trim() || '08123456789';
  const pin2 = document.getElementById('set-pin2').value.trim();

  if ((pin1 && !/^\d{4}$/.test(pin1)) || (pin2 && !/^\d{4}$/.test(pin2))) {
    showToast('PIN harus 4 digit angka (atau kosongkan)');
    return;
  }
  if (pin1 && pin2 && pin1 === pin2) {
    showToast('PIN Anggota 1 dan Anggota 2 tidak boleh sama');
    return;
  }

  const newSettings = { name1, wa1, pin1, name2, wa2, pin2 };
  const ok = await postCloudAction({ action: 'save_settings', data: newSettings }, 'Menyimpan pengaturan...');
  if (!ok) return;

  state.settings = newSettings;
  checkPinRequirement();
  renderAll();
  showToast('Pengaturan & PIN tersimpan ke Spreadsheet');
}

function exportCSV() {
  let csv = 'Tanggal,Tabungan,Pelaku,Jenis,Nominal,Catatan\n';
  const n1 = state.settings.name1 || 'Nama';
  const n2 = state.settings.name2 || 'Nama';
  state.transactions.forEach(t => {
    const g = state.goals.find(x => String(x.id) === String(t.goalId));
    const goalLabel = g ? g.title : 'Tabungan Umum';
    const person = t.type === 'jajan' || t.person === 'both'
      ? 'Jajan Berdua'
      : (t.person === 'p1' ? n1 : n2);
    const type = t.type === 'deposit' ? 'Setor' : (t.type === 'jajan' ? 'Jajan Berdua' : 'Tarik Pribadi');
    csv += `"${String(t.date).slice(0,10)}","${goalLabel}","${person}","${type}",${t.amount},"${(t.note || '').replace(/"/g, '""')}"\n`;
  });
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Laporan-Tabungan-Berdua-${new Date().toISOString().slice(0,10)}.csv`;
  a.click();
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}
