(() => {
  const $ = (id) => document.getElementById(id);

  const USERS = 1000;
  const TOTAL_SEATS = 500;
  const ZONES = [
    { key: 'zone-a', label: 'Zone A', count: 100 },
    { key: 'zone-b', label: 'Zone B', count: 100 },
    { key: 'zone-c', label: 'Zone C', count: 100 },
    { key: 'zone-d', label: 'Zone D', count: 100 },
    { key: 'zone-e', label: 'Zone E', count: 100 },
  ];

  const OPEN_HOUR_24 = 13;
  const OPEN_MINUTE = 0;
  const CHECKIN_CUTOFF_HOUR_24 = 15;
  const CHECKIN_CUTOFF_MINUTE = 0;

  const state = {
    selectedSeatId: null,
    selectedZone: null,
    selectedDateISO: null,
    currentUser: null,
  };

  const USER_SESSION_KEY = 'deskbook.userSession.v1';

  const LS_KEYS = {
    bookings: 'deskbook.bookings.v1',
    userBookings: 'deskbook.userBookings.v1',
    lifecycle: 'deskbook.lifecycle.v1',
    lifecycleLogs: 'deskbook.lifecycleLogs.v1',
    adminSession: 'deskbook.adminSession.v1',
    users: 'deskbook.users.v1',
    activeUser: 'deskbook.activeUser.v1',
  };

  const SAMPLE_USERS = [
    { id: '101', name: 'Alice Johnson', email: 'alice@example.com' },
    { id: '102', name: 'Bob Smith', email: 'bob@example.com' },
    { id: '103', name: 'Clara Davis', email: 'clara@example.com' },
  ];

  const LIFECYCLE = {
    BOOKED: 'BOOKED',
    CHECKED_IN: 'CHECKED_IN',
    WFH: 'WFH',
    CANCELED: 'CANCELED',
  };

  const ADMIN = {
    user: 'admin',
    pass: 'Password-123',
  };

  const SESSION_TTL_MS = 30 * 60 * 1000;

  const seatMeta = [];

  const now = () => new Date();
  const toISODate = (d) => {
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  };
  const isWeekend = (d) => d.getDay() === 0 || d.getDay() === 6;
  const parseISODate = (iso) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
  };

  const readJSON = (key, fallback) => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  };

  const writeJSON = (key, value) => {
    localStorage.setItem(key, JSON.stringify(value));
  };

  function getBookingsStore() {
    return readJSON(LS_KEYS.bookings, {});
  }

  function setBookingsStore(store) {
    writeJSON(LS_KEYS.bookings, store);
  }

  function getUsersStore() {
    return readJSON(LS_KEYS.users, []);
  }

  function seedSampleUsers() {
    const existing = getUsersStore();
    if (Array.isArray(existing) && existing.length) return;
    setUsersStore(SAMPLE_USERS);
  }

  function getCurrentUserSession() {
    try {
      const raw = localStorage.getItem(USER_SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function setUsersStore(store) {
    writeJSON(LS_KEYS.users, Array.isArray(store) ? store : []);
  }

  function getActiveUserId() {
    const raw = localStorage.getItem(LS_KEYS.activeUser);
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;

    const storedUsers = getUsersStore();
    if (Array.isArray(storedUsers) && storedUsers.length) {
      const firstId = Number(storedUsers[0].id);
      return Number.isFinite(firstId) && firstId > 0 ? firstId : 1;
    }

    return 1;
  }

  function setActiveUserId(userId) {
    const parsed = Number(userId);
    if (Number.isFinite(parsed) && parsed > 0) {
      localStorage.setItem(LS_KEYS.activeUser, String(parsed));
      return parsed;
    }
    return 1;
  }

  function getUserBookingsStore() {
    return readJSON(LS_KEYS.userBookings, {});
  }

  function setUserBookingsStore(store) {
    writeJSON(LS_KEYS.userBookings, store);
  }

  function ensureStoresReady() {
    if (!localStorage.getItem(LS_KEYS.bookings)) setBookingsStore({});
    if (!localStorage.getItem(LS_KEYS.userBookings)) setUserBookingsStore({});
    if (!localStorage.getItem(LS_KEYS.lifecycle)) writeJSON(LS_KEYS.lifecycle, {});
    if (!localStorage.getItem(LS_KEYS.lifecycleLogs)) writeJSON(LS_KEYS.lifecycleLogs, []);
    if (!localStorage.getItem(LS_KEYS.users)) setUsersStore([]);
    seedSampleUsers();
  }

  function seatAlreadyBooked(seatId, dateISO) {
    const day = getBookingsStore()[dateISO] || {};
    return Boolean(day[seatId]);
  }

  function userAlreadyBooked(userId, dateISO) {
    return Boolean(getUserBookingsStore()[`${userId}::${dateISO}`]);
  }

  function canSelectDate(dateISO) {
    const d = parseISODate(dateISO);
    if (isWeekend(d)) return { ok: false, reason: 'Weekends are ignored.' };

    const today = new Date();
    let weekdayAhead = 0;
    for (let i = 0; i <= 30; i++) {
      const x = new Date(today);
      x.setDate(today.getDate() + i);
      if (isWeekend(x)) continue;

      weekdayAhead += 1;
      const iso = toISODate(x);
      if (iso === dateISO) {
        return { ok: weekdayAhead <= 5, reason: weekdayAhead <= 5 ? '' : 'Bookings are allowed only within the next 5 weekdays.' };
      }
      if (weekdayAhead >= 5) break;
    }

    return { ok: false, reason: 'Bookings are allowed only within the next 5 weekdays.' };
  }

  function isOpenTimeNow() {
    const t = now();
    const open = new Date(t);
    open.setHours(OPEN_HOUR_24, OPEN_MINUTE, 0, 0);
    return t >= open;
  }

  function canCheckInForDate(dateISO) {
    const selectedDate = parseISODate(dateISO);
    const today = new Date();
    const todayISO = toISODate(today);

    if (dateISO !== todayISO) return false;

    const cutoff = new Date(today);
    cutoff.setHours(CHECKIN_CUTOFF_HOUR_24, CHECKIN_CUTOFF_MINUTE, 0, 0);
    return today < cutoff;
  }

  function setMessage(text, kind) {
    const el = $('message');
    if (!el) return;
    el.textContent = text || '';
    el.classList.remove('ok', 'err');
    if (kind) el.classList.add(kind);
  }

  function formatSeatLabel(seat) {
    return `${seat.id} (${seat.zoneLabel})`;
  }

  function buildSeats() {
    const grid = $('seatGrid');
    if (!grid) return;

    grid.innerHTML = '';
    seatMeta.length = 0;

    const zoneIndices = ZONES.map(() => 0);
    const zoneKeyCycle = [];
    while (zoneKeyCycle.length < TOTAL_SEATS) {
      for (let zi = 0; zi < ZONES.length; zi += 1) {
        const z = ZONES[zi];
        if (zoneIndices[zi] < z.count) {
          zoneKeyCycle.push(z);
          zoneIndices[zi] += 1;
          if (zoneKeyCycle.length >= TOTAL_SEATS) break;
        }
      }
    }

    for (let i = 0; i < TOTAL_SEATS; i += 1) {
      const z = zoneKeyCycle[i];
      seatMeta.push({
        id: String(i + 1).padStart(3, '0'),
        zoneKey: z.key,
        zoneLabel: z.label,
      });
    }

    for (const seat of seatMeta) {
      const div = document.createElement('div');
      div.className = `seat ${seat.zoneKey}`;
      div.dataset.seatId = seat.id;
      div.dataset.zone = seat.zoneKey;
      div.setAttribute('role', 'button');
      div.setAttribute('tabindex', '0');
      div.setAttribute('aria-label', `Seat ${seat.id} in ${seat.zoneLabel}`);
      div.addEventListener('click', () => onSeatClick(seat.id));
      div.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSeatClick(seat.id);
        }
      });
      grid.appendChild(div);
    }
  }

  function getBookingStats(dateISO) {
    const day = getBookingsStore()[dateISO] || {};
    const bookedCount = Object.keys(day).length;
    return {
      total: TOTAL_SEATS,
      booked: bookedCount,
      available: TOTAL_SEATS - bookedCount,
    };
  }

  function renderBookingSummary(dateISO) {
    const host = $('bookingSummary');
    if (!host) return;

    const summary = getBookingStats(dateISO || state.selectedDateISO || '');
    const gate = dateISO ? canSelectDate(dateISO) : { ok: false, reason: 'Choose a date.' };
    const seatLabel = state.selectedSeatId ? `Selected seat ${state.selectedSeatId}` : 'No seat selected';
    const zoneLabel = state.selectedZone || '—';
    const statusText = gate.ok ? 'Open for booking' : gate.reason || 'Unavailable';

    host.innerHTML = `
      <div class="summary-grid">
        <div class="summary-card">
          <div class="summary-label">Availability</div>
          <div class="summary-value">${summary.available}/${summary.total} open</div>
        </div>
        <div class="summary-card">
          <div class="summary-label">Selection</div>
          <div class="summary-value">${seatLabel}</div>
        </div>
        <div class="summary-card">
          <div class="summary-label">Zone</div>
          <div class="summary-value">${zoneLabel}</div>
        </div>
        <div class="summary-card">
          <div class="summary-label">Booking status</div>
          <div class="summary-value">${statusText}</div>
        </div>
      </div>
    `;
  }

  function updateSeatUIForDate(dateISO) {
    const day = getBookingsStore()[dateISO] || {};
    const userStore = getUserBookingsStore();
    const userKey = state.currentUser != null ? `${state.currentUser}::${dateISO}` : null;
    const userHasBooking = Boolean(userKey && userStore[userKey]);
    const selected = state.selectedSeatId;

    document.querySelectorAll('.seat').forEach((el) => {
      const seatId = el.dataset.seatId;
      const isBooked = Boolean(day[seatId]);
      el.classList.toggle('booked', isBooked);
      el.setAttribute('aria-disabled', isBooked ? 'true' : 'false');
      if (!isBooked && selected && seatId === selected) {
        el.classList.add('selected');
      } else {
        el.classList.remove('selected');
      }
    });

    const bookBtn = $('bookBtn');
    if (bookBtn) {
      bookBtn.disabled = !state.selectedSeatId || !canBookNow(dateISO) || userHasBooking;
    }

    renderBookingSummary(dateISO);
  }

  function onSeatClick(seatId) {
    if (!state.currentUser) {
      setMessage('Select a user first.', 'err');
      return;
    }
    if (!state.selectedDateISO) {
      setMessage('Select a booking date first.', 'err');
      return;
    }

    if (seatAlreadyBooked(seatId, state.selectedDateISO)) {
      setMessage('Seat is already booked.', 'err');
      state.selectedSeatId = null;
      state.selectedZone = null;
      updateSeatUIForDate(state.selectedDateISO);
      return;
    }

    if (userAlreadyBooked(state.currentUser, state.selectedDateISO)) {
      setMessage('You already have a booking for this day (one user one booking per day).', 'err');
      state.selectedSeatId = null;
      state.selectedZone = null;
      updateSeatUIForDate(state.selectedDateISO);
      return;
    }

    state.selectedSeatId = seatId;
    const meta = seatMeta.find((s) => s.id === seatId);
    state.selectedZone = meta ? meta.zoneLabel : null;

    document.querySelectorAll('.seat').forEach((el) => {
      const id = el.dataset.seatId;
      if (id === seatId && !el.classList.contains('booked')) {
        el.classList.add('selected');
      } else {
        el.classList.remove('selected');
      }
    });

    const label = formatSeatLabel(meta || { id: seatId, zoneLabel: '' });
    setMessage(`Selected ${label}. Click Book.`, null);
    updateSeatUIForDate(state.selectedDateISO);
  }

  function canBookNow(dateISO) {
    const gate = canSelectDate(dateISO);
    if (!gate.ok) return false;

    const t = now();
    const open = new Date(t);
    open.setHours(OPEN_HOUR_24, OPEN_MINUTE, 0, 0);
    const endTs = new Date(open.getTime() + 24 * 60 * 60 * 1000);
    return t >= open && t <= endTs;
  }

  function getEarliestDefaultDateISO() {
    const t = new Date();
    for (let i = 0; i < 14; i += 1) {
      const x = new Date(t);
      x.setDate(t.getDate() + i);
      if (!isWeekend(x)) return toISODate(x);
    }
    return toISODate(t);
  }

  function bookSelected() {
    if (!state.currentUser) {
      setMessage('Select a user first.', 'err');
      return;
    }
    if (!state.selectedDateISO) {
      setMessage('Select a booking date first.', 'err');
      return;
    }
    if (!state.selectedSeatId) {
      setMessage('Select a seat from the map first.', 'err');
      return;
    }

    const dateISO = state.selectedDateISO;
    const seatId = state.selectedSeatId;

    const gate = canSelectDate(dateISO);
    if (!gate.ok) {
      setMessage(gate.reason || 'Invalid booking date.', 'err');
      return;
    }
    if (!isOpenTimeNow()) {
      setMessage('Booking is not open yet. Booking opens at 1:00 PM.', 'err');
      return;
    }
    if (seatAlreadyBooked(seatId, dateISO)) {
      setMessage('Seat is already booked.', 'err');
      return;
    }
    if (userAlreadyBooked(state.currentUser, dateISO)) {
      setMessage('You already have a booking for this day (one user one booking per day).', 'err');
      return;
    }

    const bookings = getBookingsStore();
    bookings[dateISO] = bookings[dateISO] || {};
    bookings[dateISO][seatId] = state.currentUser;
    setBookingsStore(bookings);

    const userBookings = getUserBookingsStore();
    userBookings[`${state.currentUser}::${dateISO}`] = seatId;
    setUserBookingsStore(userBookings);

    updateLifecycleForUserDate(state.currentUser, dateISO, (prev) => ({
      seatId,
      status: LIFECYCLE.BOOKED,
      createdAt: prev?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      checkinAt: prev?.checkinAt || null,
      wfhAt: prev?.wfhAt || null,
      canceledAt: prev?.canceledAt || null,
    }));
    addLifecycleLog(state.currentUser, dateISO, seatId, LIFECYCLE.BOOKED);

    setMessage(`Booked! Seat ${seatId} for ${dateISO}.`, 'ok');
    state.selectedSeatId = null;
    state.selectedZone = null;
    updateSeatUIForDate(dateISO);
    updateLifecycleButtons();
    renderMyNext5Days();
  }

  function initUserSelect() {
    const display = $('currentUserValue');
    const hint = $('userHint');
    if (!display) return;

    const session = getCurrentUserSession();
    const activeUserId = session?.id != null ? Number(session.id) : getActiveUserId();
    state.currentUser = activeUserId;

    const users = getUsersStore();
    const selectedUser = Array.isArray(users) ? users.find((user) => String(user.id) === String(activeUserId)) : null;
    display.textContent = selectedUser?.name ? `${selectedUser.name} (#${activeUserId})` : `User ${activeUserId}`;
    if (hint) hint.textContent = session ? 'Signed in with the imported user account.' : 'Please sign in from the user login page.';
  }

  function initDatePicker() {
    const input = $('dateInput');
    const hint = $('dateHint');
    if (!input || !hint) return;

    const defaultISO = getEarliestDefaultDateISO();
    state.selectedDateISO = defaultISO;
    input.value = defaultISO;
    hint.textContent = 'Select a weekday within the next 5 weekdays.';

    input.addEventListener('change', () => {
      const iso = input.value;
      state.selectedDateISO = iso;
      state.selectedSeatId = null;
      state.selectedZone = null;
      const gate = canSelectDate(iso);
      setMessage(gate.ok ? 'Date selected. Choose a seat.' : gate.reason || 'Invalid date.', gate.ok ? null : 'err');
      updateSeatUIForDate(iso);
      updateLifecycleButtons();
      renderMyNext5Days();
    });
  }

  function getLifecycleStore() {
    return readJSON(LS_KEYS.lifecycle, {});
  }

  function setLifecycleStore(store) {
    writeJSON(LS_KEYS.lifecycle, store);
  }

  function lifecycleKey(userId, dateISO) {
    return `${userId}::${dateISO}`;
  }

  function getLifecycleForUserDate(userId, dateISO) {
    return getLifecycleStore()[lifecycleKey(userId, dateISO)] || null;
  }

  function updateLifecycleForUserDate(userId, dateISO, mutator) {
    const store = getLifecycleStore();
    const key = lifecycleKey(userId, dateISO);
    const next = mutator(store[key] || {}) || store[key] || {};
    store[key] = next;
    setLifecycleStore(store);
    return next;
  }

  function getLifecycleLogsStore() {
    return readJSON(LS_KEYS.lifecycleLogs, []);
  }

  function setLifecycleLogsStore(logs) {
    writeJSON(LS_KEYS.lifecycleLogs, logs);
  }

  function addLifecycleLog(userId, dateISO, seatId, status) {
    const logs = getLifecycleLogsStore();
    logs.push({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
      userId,
      dateISO,
      seatId,
      status,
      createdAt: new Date().toISOString(),
    });
    setLifecycleLogsStore(logs);
  }

  function getNext5WeekdaysFromToday() {
    const res = [];
    const today = new Date();
    for (let i = 0; res.length < 5 && i <= 40; i += 1) {
      const x = new Date(today);
      x.setDate(today.getDate() + i);
      if (!isWeekend(x)) res.push(toISODate(x));
    }
    return res;
  }

  function seatIdForUserDate(userId, dateISO) {
    const bookings = getBookingsStore();
    const day = bookings[dateISO] || {};
    const seatId = getUserBookingsStore()[`${userId}::${dateISO}`];
    return seatId && day[seatId] ? seatId : seatId || null;
  }

  function renderMyNext5Days() {
    const host = $('myNext5Days');
    if (!host) return;

    host.innerHTML = '';
    if (!state.currentUser) return;

    const days = getNext5WeekdaysFromToday();
    const lifecycle = getLifecycleStore();

    for (const iso of days) {
      const key = lifecycleKey(state.currentUser, iso);
      const record = lifecycle[key];
      const isReleasedState = record?.status === LIFECYCLE.CANCELED || record?.status === LIFECYCLE.WFH;
      const seatId = isReleasedState ? null : (record?.seatId || seatIdForUserDate(state.currentUser, iso));
      const status = record?.status || (seatId ? LIFECYCLE.BOOKED : null);
      const statusPill = status
        ? `<span class="pill ${statusToPillClass(status)}">${status}</span>`
        : '<span class="pill">No booking</span>';

      const card = document.createElement('div');
      card.className = `next-day-card ${iso === state.selectedDateISO ? 'active' : ''}`;
      const d = parseISODate(iso);
      const pretty = d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
      card.innerHTML = `
        <div class="top">
          <div>
            <div class="card-date">${pretty}</div>
            <div class="card-seat">Seat: <b>${seatId || '-'}</b></div>
          </div>
          <div>${statusPill}</div>
        </div>
        <div class="card-actions">
          <button class="btn secondary" type="button" data-select-date="${iso}" ${iso === state.selectedDateISO ? 'disabled' : ''}>Use this date</button>
        </div>
      `;

      card.querySelector('[data-select-date]').addEventListener('click', () => {
        state.selectedDateISO = iso;
        $('dateInput').value = iso;
        state.selectedSeatId = null;
        state.selectedZone = null;
        updateSeatUIForDate(iso);
        updateLifecycleButtons();
        renderMyNext5Days();
        setMessage('Date selected.', null);
      });

      host.appendChild(card);
    }
  }

  function statusToPillClass(status) {
    if (status === LIFECYCLE.CHECKED_IN) return 'ok';
    if (status === LIFECYCLE.WFH || status === LIFECYCLE.CANCELED) return 'err';
    return '';
  }

  function releaseSeatForUserDate(userId, dateISO) {
    const seatId = seatIdForUserDate(userId, dateISO);
    if (!seatId) return null;

    const bookings = getBookingsStore();
    if (bookings[dateISO]?.[seatId]) {
      delete bookings[dateISO][seatId];
      if (Object.keys(bookings[dateISO]).length === 0) delete bookings[dateISO];
      setBookingsStore(bookings);
    }

    const userBookings = getUserBookingsStore();
    delete userBookings[`${userId}::${dateISO}`];
    setUserBookingsStore(userBookings);

    return seatId;
  }

  function updateLifecycleButtons() {
    const dateISO = state.selectedDateISO;
    const userId = state.currentUser;
    const wfhBtn = $('wfhBtn');
    const checkinBtn = $('checkinBtn');
    const cancelBtn = $('cancelBtn');

    if (!wfhBtn || !checkinBtn || !cancelBtn) return;

    wfhBtn.disabled = true;
    checkinBtn.disabled = true;
    cancelBtn.disabled = true;

    if (!dateISO || !userId) return;

    const record = getLifecycleForUserDate(userId, dateISO);
    const bookingsSeat = seatIdForUserDate(userId, dateISO);
    const selectedDate = parseISODate(dateISO);
    const today = new Date();
    const isSelectedToday = toISODate(today) === dateISO;
    const canTime = isSelectedToday ? isOpenTimeNow() : selectedDate > new Date(today.getFullYear(), today.getMonth(), today.getDate());
    if (!canTime) return;

    const checkinAllowed = canCheckInForDate(dateISO);

    const status = record?.status;
    if (!status) {
      wfhBtn.disabled = false;
      return;
    }

    if (status === LIFECYCLE.BOOKED && bookingsSeat) {
      wfhBtn.disabled = false;
      checkinBtn.disabled = !checkinAllowed;
      cancelBtn.disabled = false;
    } else if (status === LIFECYCLE.CHECKED_IN && bookingsSeat) {
      cancelBtn.disabled = false;
    } else if (status === LIFECYCLE.WFH || status === LIFECYCLE.CANCELED) {
      cancelBtn.disabled = false;
    }
  }

  function cancelLifecycle() {
    const userId = state.currentUser;
    const dateISO = state.selectedDateISO;
    if (!userId || !dateISO) return;

    if (!confirm(`Cancel booking for ${dateISO}? The seat will be released.`)) return;

    const seatId = releaseSeatForUserDate(userId, dateISO);
    if (!seatId) {
      setMessage('No booking to cancel for this date.', 'err');
      return;
    }

    updateLifecycleForUserDate(userId, dateISO, (prev) => ({
      seatId,
      status: LIFECYCLE.CANCELED,
      createdAt: prev?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      checkinAt: prev?.checkinAt || null,
      wfhAt: prev?.wfhAt || null,
      canceledAt: new Date().toISOString(),
    }));
    addLifecycleLog(userId, dateISO, seatId, LIFECYCLE.CANCELED);

    state.selectedSeatId = null;
    state.selectedZone = null;
    updateSeatUIForDate(dateISO);
    updateLifecycleButtons();
    renderMyNext5Days();
    setMessage('Booking canceled. Seat is now available again.', 'ok');
  }

  function wfhLifecycle() {
    const userId = state.currentUser;
    const dateISO = state.selectedDateISO;
    if (!userId || !dateISO) return;

    if (!confirm(`Log Work from Home for ${dateISO}?`)) return;

    const seatId = releaseSeatForUserDate(userId, dateISO);
    updateLifecycleForUserDate(userId, dateISO, (prev) => ({
      seatId: seatId || prev?.seatId || null,
      status: LIFECYCLE.WFH,
      createdAt: prev?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      checkinAt: prev?.checkinAt || null,
      wfhAt: new Date().toISOString(),
      canceledAt: prev?.canceledAt || null,
    }));
    addLifecycleLog(userId, dateISO, seatId || null, LIFECYCLE.WFH);

    state.selectedSeatId = null;
    state.selectedZone = null;
    updateSeatUIForDate(dateISO);
    updateLifecycleButtons();
    renderMyNext5Days();
    setMessage(`WFH logged for ${dateISO}.`, 'ok');
  }

  function checkinLifecycle() {
    const userId = state.currentUser;
    const dateISO = state.selectedDateISO;
    if (!userId || !dateISO) return;

    if (!canCheckInForDate(dateISO)) {
      setMessage('Check-in is only available on the booked day before 3:00 PM.', 'err');
      return;
    }

    const seatId = seatIdForUserDate(userId, dateISO);
    if (!seatId) {
      setMessage('No booking found for this date.', 'err');
      return;
    }

    updateLifecycleForUserDate(userId, dateISO, (prev) => {
      if (prev?.status === LIFECYCLE.CANCELED || prev?.status === LIFECYCLE.WFH) return prev;
      return {
        seatId,
        status: LIFECYCLE.CHECKED_IN,
        createdAt: prev?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        checkinAt: new Date().toISOString(),
        wfhAt: prev?.wfhAt || null,
        canceledAt: prev?.canceledAt || null,
      };
    });
    addLifecycleLog(userId, dateISO, seatId, LIFECYCLE.CHECKED_IN);

    renderMyNext5Days();
    updateLifecycleButtons();
    setMessage(`Checked-in logged for seat ${seatId}.`, 'ok');
  }

  function wireActions() {
    const bookBtn = $('bookBtn');
    const clearBtn = $('clearSelectionBtn');
    const wfhBtn = $('wfhBtn');
    const checkinBtn = $('checkinBtn');
    const cancelBtn = $('cancelBtn');

    if (bookBtn) bookBtn.addEventListener('click', bookSelected);
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        state.selectedSeatId = null;
        state.selectedZone = null;
        if (state.selectedDateISO) updateSeatUIForDate(state.selectedDateISO);
        updateLifecycleButtons();
        setMessage('Selection cleared.', null);
      });
    }

    if (wfhBtn) wfhBtn.addEventListener('click', wfhLifecycle);
    if (checkinBtn) checkinBtn.addEventListener('click', checkinLifecycle);
    if (cancelBtn) cancelBtn.addEventListener('click', cancelLifecycle);
  }

  function applyWeekendDisableOnInput() {
    const input = $('dateInput');
    if (!input) return;
    const t = new Date();
    const min = toISODate(t);
    const maxDate = new Date(t);
    maxDate.setDate(maxDate.getDate() + 14);
    input.min = min;
    input.max = toISODate(maxDate);
  }

  function tickOpenClose() {
    setInterval(() => {
      if (!state.selectedDateISO) return;
      const can = canBookNow(state.selectedDateISO);
      const userKey = `${state.currentUser}::${state.selectedDateISO}`;
      const userAlready = Boolean(getUserBookingsStore()[userKey]);
      const bookBtn = $('bookBtn');
      if (bookBtn) bookBtn.disabled = !state.selectedSeatId || !can || userAlready;
    }, 1000);
  }

  function getLifecycleRecordsAll() {
    return getLifecycleLogsStore();
  }

  function adminLogin() {
    const user = ($('adminUser')?.value || '').trim();
    const pass = ($('adminPass')?.value || '').trim();

    if (user === ADMIN.user && pass === ADMIN.pass) {
      const now = new Date().toISOString();
      sessionStorage.setItem(LS_KEYS.adminSession, JSON.stringify({ ok: true, at: now, expiresAt: Date.now() + SESSION_TTL_MS }));
      const panel = $('adminPanel');
      if (panel) panel.hidden = false;
      renderAdminRecords();
      setMessage('Admin access granted.', 'ok');
      return;
    }

    sessionStorage.removeItem(LS_KEYS.adminSession);
    setMessage('Admin login failed.', 'err');
  }

  function adminIsAuthed() {
    try {
      const raw = sessionStorage.getItem(LS_KEYS.adminSession);
      if (!raw) return false;
      const session = JSON.parse(raw);
      if (!session?.ok) return false;
      if (Number(session.expiresAt || 0) < Date.now()) {
        sessionStorage.removeItem(LS_KEYS.adminSession);
        return false;
      }
      return true;
    } catch {
      sessionStorage.removeItem(LS_KEYS.adminSession);
      return false;
    }
  }

  function renderAdminRecords() {
    const host = $('adminRecords');
    if (!host) return;

    const bookings = getBookingsStore();
    const filterType = ($('adminFilter')?.value || 'ALL');
    const records = getLifecycleRecordsAll()
      .filter((r) => (filterType === 'ALL' ? true : String(r.status || '') === filterType))
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));

    host.innerHTML = '';
    if (!records.length) {
      host.innerHTML = '<div class="table-empty">No lifecycle records yet.</div>';
      return;
    }

    for (const r of records) {
      const seatId = r.seatId || '';
      const status = r.status || '';
      const pill = status === LIFECYCLE.CHECKED_IN ? 'ok' : status === LIFECYCLE.WFH || status === LIFECYCLE.CANCELED ? 'err' : '';
      const row = document.createElement('div');
      row.className = 'table-row';
      row.innerHTML = `
        <div class="table-col">
          <div><b>User</b>: ${r.userId}</div>
          <div class="table-meta">${r.dateISO}</div>
        </div>
        <div class="table-col">
          <div><b>Seat</b>: ${seatId || '-'}</div>
          <div class="table-meta">${bookings[r.dateISO]?.[seatId] ? 'Booked' : 'Released'}</div>
        </div>
        <div class="table-col">
          <div class="pill ${pill}">${status}</div>
          <div class="table-meta">${r.createdAt ? new Date(r.createdAt).toLocaleString() : ''}</div>
        </div>
      `;
      host.appendChild(row);
    }
  }

  function bindAdminUI() {
    const adminOpenBtn = $('adminOpenBtn');
    const adminLinkBtn = $('adminLinkBtn');
    const adminLoginBtn = $('adminLoginBtn');
    const adminCloseBtn = $('adminCloseBtn');
    const adminFilter = $('adminFilter');
    const adminPanel = $('adminPanel');

    if (adminLinkBtn) {
      adminLinkBtn.addEventListener('click', () => {
        window.location.href = 'admin.html';
      });
    }

    if (adminOpenBtn) {
      adminOpenBtn.addEventListener('click', () => {
        window.location.href = 'admin.html';
      });
    }

    if (!adminPanel) return;

    adminPanel.hidden = !adminIsAuthed();

    if (adminLoginBtn) {
      adminLoginBtn.addEventListener('click', () => {
        adminLogin();
        if (adminIsAuthed()) renderAdminRecords();
      });
    }
    if (adminCloseBtn) {
      adminCloseBtn.addEventListener('click', () => {
        adminPanel.hidden = true;
      });
    }
    if (adminFilter) {
      adminFilter.addEventListener('change', () => {
        if (adminIsAuthed()) renderAdminRecords();
      });
    }

    if (adminIsAuthed()) renderAdminRecords();
  }

  function init() {
    ensureStoresReady();
    const session = getCurrentUserSession();
    if (!session) {
      setMessage('Please sign in before booking.', 'err');
      window.location.href = 'login.html';
      return;
    }
    applyWeekendDisableOnInput();
    buildSeats();
    initUserSelect();
    initDatePicker();
    wireActions();

    updateSeatUIForDate(state.selectedDateISO || getEarliestDefaultDateISO());
    setMessage(isOpenTimeNow() ? 'Booking is open. Select a seat.' : 'Booking opens at 1:00 PM. Select date & seat.', null);

    tickOpenClose();
    renderMyNext5Days();
    updateLifecycleButtons();
    bindAdminUI();

    window.addEventListener('storage', (event) => {
      if (event.key === LS_KEYS.activeUser) {
        initUserSelect();
        if (state.selectedDateISO) updateSeatUIForDate(state.selectedDateISO);
        renderMyNext5Days();
        updateLifecycleButtons();
        return;
      }
      if (event.key === LS_KEYS.bookings || event.key === LS_KEYS.userBookings || event.key === LS_KEYS.lifecycle || event.key === LS_KEYS.lifecycleLogs || event.key === LS_KEYS.users) {
        initUserSelect();
        if (state.selectedDateISO) updateSeatUIForDate(state.selectedDateISO);
        renderMyNext5Days();
        updateLifecycleButtons();
        if (adminIsAuthed()) renderAdminRecords();
      }
    });
  }

  init();
})();


