(() => {
  const STORAGE_KEY = 'cat_glucose_tracker_v1';
  const MGDL_PER_MMOL = 18.0182;

  const DEFAULT_RANGES = {
    low: 80,        // < 80 低血糖警戒
    targetHigh: 200, // 80 - 200 目標範圍
    high: 280       // > 280 過高警戒
  };

  const DEFAULT_SCHEDULE = [
    { time: '08:00', tag: '餐前' },
    { time: '10:00', tag: '飯後2小時' },
    { time: '12:00', tag: '飯後4小時' },
    { time: '14:00', tag: '飯後6小時' }
  ];

  const TAG_OPTIONS = [
    { value: '餐前', label: '餐前 (空腹)' },
    { value: '飯後2小時', label: '飯後 2 小時' },
    { value: '飯後4小時', label: '飯後 4 小時' },
    { value: '飯後6小時', label: '飯後 6 小時' },
    { value: '餐後', label: '餐後 (其他)' },
    { value: '施打前', label: '胰島素施打前' },
    { value: '施打後', label: '胰島素施打後' },
    { value: '睡前', label: '睡前' },
    { value: '一般', label: '一般隨機' }
  ];

  let state = loadState();
  let selectedRange = '7'; // '1', '7', '14', '30', 'all'
  let chartPoints = []; // cached screen coordinates for hover
  let draftSchedule = [];

  // DOM Elements
  const el = {
    catSelect: document.getElementById('catSelect'),
    addCatBtn: document.getElementById('addCatBtn'),
    unitBtns: document.querySelectorAll('.unit-btn'),
    unitLabels: document.querySelectorAll('.unit-label'),
    exportCsvBtn: document.getElementById('exportCsvBtn'),
    backupBtn: document.getElementById('backupBtn'),

    form: document.getElementById('glucoseForm'),
    recordId: document.getElementById('recordId'),
    glucoseValue: document.getElementById('glucoseValue'),
    measuredAt: document.getElementById('measuredAt'),
    tagSelect: document.getElementById('tagSelect'),
    foodAmount: document.getElementById('foodAmount'),
    foodUnit: document.getElementById('foodUnit'),
    insulinDose: document.getElementById('insulinDose'),
    noteInput: document.getElementById('noteInput'),
    submitBtn: document.getElementById('submitBtn'),
    cancelEditBtn: document.getElementById('cancelEditBtn'),
    editingBadge: document.getElementById('editingBadge'),
    liveStatusPill: document.getElementById('liveStatusPill'),

    legendItems: document.getElementById('legendItems'),
    configRangeBtn: document.getElementById('configRangeBtn'),

    avgSelected: document.getElementById('avgSelected'),
    avgSelectedSub: document.getElementById('avgSelectedSub'),
    avg7d: document.getElementById('avg7d'),
    avg7dSub: document.getElementById('avg7dSub'),
    minMaxVal: document.getElementById('minMaxVal'),
    latestValSub: document.getElementById('latestValSub'),
    inRangePct: document.getElementById('inRangePct'),
    inRangeSub: document.getElementById('inRangeSub'),

    scheduleProgressText: document.getElementById('scheduleProgressText'),
    scheduleSlots: document.getElementById('scheduleSlots'),
    configScheduleBtn: document.getElementById('configScheduleBtn'),
    scheduleModal: document.getElementById('scheduleModal'),
    scheduleForm: document.getElementById('scheduleForm'),
    mealStartTime: document.getElementById('mealStartTime'),
    presetPostMealBtn: document.getElementById('presetPostMealBtn'),
    presetTwiceBtn: document.getElementById('presetTwiceBtn'),
    scheduleCountInput: document.getElementById('scheduleCountInput'),
    addSlotBtn: document.getElementById('addSlotBtn'),
    scheduleEditorList: document.getElementById('scheduleEditorList'),
    resetScheduleBtn: document.getElementById('resetScheduleBtn'),

    rangeTabs: document.querySelectorAll('.tab-btn'),
    chartWrap: document.getElementById('chartWrap'),
    canvas: document.getElementById('glucoseChart'),
    chartEmpty: document.getElementById('chartEmpty'),
    chartTooltip: document.getElementById('chartTooltip'),

    filterTag: document.getElementById('filterTag'),
    searchInput: document.getElementById('searchInput'),
    historyBody: document.getElementById('historyBody'),
    historyCountText: document.getElementById('historyCountText'),

    rangeModal: document.getElementById('rangeModal'),
    rangeForm: document.getElementById('rangeForm'),
    lowThreshold: document.getElementById('lowThreshold'),
    targetHighThreshold: document.getElementById('targetHighThreshold'),
    highThreshold: document.getElementById('highThreshold'),
    resetRangeBtn: document.getElementById('resetRangeBtn'),

    backupModal: document.getElementById('backupModal'),
    exportJsonBtn: document.getElementById('exportJsonBtn'),
    importJsonInput: document.getElementById('importJsonInput'),
    seedDemoBtn: document.getElementById('seedDemoBtn'),
    clearAllBtn: document.getElementById('clearAllBtn')
  };

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.cats) && parsed.cats.length > 0) {
          return {
            unit: parsed.unit === 'mmol/L' ? 'mmol/L' : 'mg/dL',
            activeCatId: parsed.activeCatId || parsed.cats[0].id,
            cats: parsed.cats,
            records: Array.isArray(parsed.records) ? parsed.records : [],
            ranges: { ...DEFAULT_RANGES, ...(parsed.ranges || {}) },
            schedules: parsed.schedules && typeof parsed.schedules === 'object' ? parsed.schedules : {}
          };
        }
      }
    } catch (err) {
      console.warn('無法讀取本機資料，將使用預設值', err);
    }
    const defaultCatId = 'cat_default';
    return {
      unit: 'mg/dL',
      activeCatId: defaultCatId,
      cats: [{ id: defaultCatId, name: '主子' }],
      records: [],
      ranges: { ...DEFAULT_RANGES },
      schedules: {}
    };
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  // Unit conversion helpers (all values stored canonically in mg/dL)
  function toDisplayValue(mgdl) {
    if (state.unit === 'mmol/L') {
      return +(mgdl / MGDL_PER_MMOL).toFixed(1);
    }
    return Math.round(mgdl);
  }

  function formatDisplayValue(mgdl) {
    if (state.unit === 'mmol/L') {
      return (mgdl / MGDL_PER_MMOL).toFixed(1);
    }
    return Math.round(mgdl).toString();
  }

  function fromInputValue(val) {
    const num = parseFloat(val);
    if (Number.isNaN(num) || num <= 0) return null;
    return state.unit === 'mmol/L' ? num * MGDL_PER_MMOL : num;
  }

  function getStatus(mgdl) {
    const r = state.ranges;
    if (mgdl < r.low) return { key: 'low', label: '偏低', color: '#6366f1' };
    if (mgdl <= r.targetHigh) return { key: 'normal', label: '目標內', color: '#10b981' };
    if (mgdl <= r.high) return { key: 'elevated', label: '偏高', color: '#f59e0b' };
    return { key: 'high', label: '過高', color: '#ef4444' };
  }

  function toLocalDatetimeInputValue(date = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function formatDateTime(isoStr) {
    const d = new Date(isoStr);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function formatShortAxisDate(isoStr, is24h) {
    const d = new Date(isoStr);
    const pad = (n) => String(n).padStart(2, '0');
    if (is24h) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function getActiveCatRecords() {
    return state.records
      .filter((r) => r.catId === state.activeCatId)
      .sort((a, b) => new Date(a.measuredAt) - new Date(b.measuredAt));
  }

  function filterByRange(records, rangeKey) {
    if (rangeKey === 'all') return records;
    const days = parseInt(rangeKey, 10);
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    return records.filter((r) => new Date(r.measuredAt).getTime() >= cutoff);
  }

  // Rendering
  function renderAll() {
    renderCatSelector();
    renderUnitUI();
    renderLegend();
    updateLiveStatus();
    renderKPIs();
    renderSchedule();
    renderChart();
    renderHistory();
  }

  function getActiveSchedule() {
    const list = state.schedules && state.schedules[state.activeCatId];
    if (Array.isArray(list) && list.length > 0) {
      return list;
    }
    return DEFAULT_SCHEDULE.map((s) => ({ ...s }));
  }

  function addHoursToTime(timeStr, addHours) {
    const [hStr, mStr] = (timeStr || '08:00').split(':');
    const totalMins = ((parseInt(hStr, 10) || 0) * 60 + (parseInt(mStr, 10) || 0) + addHours * 60) % (24 * 60);
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(Math.floor(totalMins / 60))}:${pad(totalMins % 60)}`;
  }

  function formatTagLabel(tag) {
    const map = {
      '飯後2小時': '飯後 2 小時',
      '飯後4小時': '飯後 4 小時',
      '飯後6小時': '飯後 6 小時'
    };
    return map[tag] || tag;
  }

  function formatFood(r) {
    if (r.foodAmount === null || r.foodAmount === undefined || r.foodAmount === '') return '';
    return `${r.foodAmount} ${r.foodUnit || 'g'}`;
  }

  function renderSchedule() {
    const slots = getActiveSchedule().slice().sort((a, b) => a.time.localeCompare(b.time));
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    const todayRecords = getActiveCatRecords().filter((r) => {
      const d = new Date(r.measuredAt);
      return (
        d.getFullYear() === now.getFullYear() &&
        d.getMonth() === now.getMonth() &&
        d.getDate() === now.getDate()
      );
    });

    const usedRecordIds = new Set();
    let doneCount = 0;

    const html = slots
      .map((slot) => {
        const [sh, sm] = slot.time.split(':').map((n) => parseInt(n, 10) || 0);
        const slotMins = sh * 60 + sm;
        const matched = todayRecords.find((r) => {
          if (usedRecordIds.has(r.id)) return false;
          const d = new Date(r.measuredAt);
          const recMins = d.getHours() * 60 + d.getMinutes();
          return Math.abs(recMins - slotMins) <= 60;
        });

        if (matched) {
          usedRecordIds.add(matched.id);
          doneCount++;
        }

        const badgeText = matched
          ? `✓ ${formatDisplayValue(matched.valueMgdl)}`
          : '待測';

        return `
          <button type="button" class="schedule-slot ${matched ? 'done' : ''}" data-slot-time="${escapeHtml(slot.time)}" data-slot-tag="${escapeHtml(slot.tag)}" title="點擊快速帶入此檢測時段">
            <span class="slot-time">${escapeHtml(slot.time)}</span>
            <span class="slot-tag">${escapeHtml(formatTagLabel(slot.tag))}</span>
            <span class="slot-badge">${badgeText}</span>
          </button>
        `;
      })
      .join('');

    el.scheduleSlots.innerHTML = html;
    el.scheduleProgressText.textContent = `今日進度：${doneCount} / ${slots.length} 次（點擊時段可快速帶入表單，日期 ${todayStr}）`;
  }

  function renderScheduleEditor() {
    el.scheduleCountInput.value = draftSchedule.length;
    el.scheduleEditorList.innerHTML = draftSchedule
      .map((slot, idx) => {
        const options = TAG_OPTIONS.map(
          (opt) => `<option value="${opt.value}" ${opt.value === slot.tag ? 'selected' : ''}>${opt.label}</option>`
        ).join('');
        return `
          <div class="schedule-editor-row" data-idx="${idx}">
            <span class="slot-index">#${idx + 1}</span>
            <input type="time" class="slot-time-input" value="${escapeHtml(slot.time)}" required />
            <select class="slot-tag-select">${options}</select>
            <button type="button" class="icon-btn del slot-del-btn" ${draftSchedule.length <= 1 ? 'disabled' : ''}>刪除</button>
          </div>
        `;
      })
      .join('');
  }

  function renderCatSelector() {
    el.catSelect.innerHTML = state.cats
      .map((c) => `<option value="${c.id}" ${c.id === state.activeCatId ? 'selected' : ''}>🐱 ${escapeHtml(c.name)}</option>`)
      .join('');
  }

  function renderUnitUI() {
    el.unitBtns.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.unit === state.unit);
    });
    el.unitLabels.forEach((span) => {
      span.textContent = state.unit;
    });
    el.glucoseValue.placeholder = state.unit === 'mmol/L' ? '例如：7.2' : '例如：125';
  }

  function renderLegend() {
    const r = state.ranges;
    el.legendItems.innerHTML = `
      <div class="legend-item"><span class="dot" style="background:#6366f1"></span>偏低 &lt; ${formatDisplayValue(r.low)}</div>
      <div class="legend-item"><span class="dot" style="background:#10b981"></span>目標 ${formatDisplayValue(r.low)}–${formatDisplayValue(r.targetHigh)}</div>
      <div class="legend-item"><span class="dot" style="background:#f59e0b"></span>偏高 ${formatDisplayValue(r.targetHigh + 1)}–${formatDisplayValue(r.high)}</div>
      <div class="legend-item"><span class="dot" style="background:#ef4444"></span>過高 &gt; ${formatDisplayValue(r.high)}</div>
    `;
  }

  function updateLiveStatus() {
    const mgdl = fromInputValue(el.glucoseValue.value);
    if (!mgdl) {
      el.liveStatusPill.className = 'status-pill neutral';
      el.liveStatusPill.textContent = '待輸入';
      return;
    }
    const st = getStatus(mgdl);
    el.liveStatusPill.className = `status-pill ${st.key}`;
    el.liveStatusPill.textContent = st.label;
  }

  function renderKPIs() {
    const allCatRecords = getActiveCatRecords();
    const ranged = filterByRange(allCatRecords, selectedRange);
    const last7d = filterByRange(allCatRecords, '7');

    // Selected range average
    if (ranged.length > 0) {
      const avg = ranged.reduce((s, r) => s + r.valueMgdl, 0) / ranged.length;
      el.avgSelected.textContent = formatDisplayValue(avg);
      el.avgSelectedSub.textContent = `共 ${ranged.length} 筆紀錄`;

      const vals = ranged.map((r) => r.valueMgdl);
      const maxV = Math.max(...vals);
      const minV = Math.min(...vals);
      el.minMaxVal.textContent = `${formatDisplayValue(maxV)} / ${formatDisplayValue(minV)}`;

      const inRangeCount = ranged.filter(
        (r) => r.valueMgdl >= state.ranges.low && r.valueMgdl <= state.ranges.targetHigh
      ).length;
      const pct = Math.round((inRangeCount / ranged.length) * 100);
      el.inRangePct.textContent = `${pct}%`;
      el.inRangeSub.textContent = `${inRangeCount} / ${ranged.length} 筆達標`;
    } else {
      el.avgSelected.textContent = '--';
      el.avgSelectedSub.textContent = '共 0 筆紀錄';
      el.minMaxVal.textContent = '-- / --';
      el.inRangePct.textContent = '--%';
      el.inRangeSub.textContent = '目標區間內';
    }

    // 7-day average
    if (last7d.length > 0) {
      const avg7 = last7d.reduce((s, r) => s + r.valueMgdl, 0) / last7d.length;
      el.avg7d.textContent = formatDisplayValue(avg7);
      el.avg7dSub.textContent = `共 ${last7d.length} 筆紀錄`;
    } else {
      el.avg7d.textContent = '--';
      el.avg7dSub.textContent = '共 0 筆紀錄';
    }

    // Latest reading
    if (allCatRecords.length > 0) {
      const latest = allCatRecords[allCatRecords.length - 1];
      el.latestValSub.textContent = `最新：${formatDisplayValue(latest.valueMgdl)} ${state.unit}`;
    } else {
      el.latestValSub.textContent = '最新：--';
    }
  }

  // Interactive HTML5 Canvas Waveform Dashboard
  function renderChart() {
    const allCatRecords = getActiveCatRecords();
    const data = filterByRange(allCatRecords, selectedRange);

    const rect = el.chartWrap.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(300, rect.width);
    const height = Math.max(220, rect.height);

    el.canvas.width = width * dpr;
    el.canvas.height = height * dpr;
    const ctx = el.canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    chartPoints = [];
    el.chartTooltip.classList.add('hidden');

    if (data.length === 0) {
      el.chartEmpty.classList.remove('hidden');
      return;
    }
    el.chartEmpty.classList.add('hidden');

    const pad = { top: 24, right: 24, bottom: 38, left: 48 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const values = data.map((d) => d.valueMgdl);
    const minData = Math.min(...values, state.ranges.low);
    const maxData = Math.max(...values, state.ranges.targetHigh);
    const yMin = Math.max(0, Math.floor((minData - 30) / 20) * 20);
    const yMax = Math.ceil((maxData + 40) / 20) * 20;
    const ySpan = Math.max(40, yMax - yMin);

    const times = data.map((d) => new Date(d.measuredAt).getTime());
    const tMin = times[0];
    const tMax = times[times.length - 1];
    const tSpan = tMax - tMin;

    const xOf = (t, idx) => {
      if (data.length === 1) return pad.left + plotW / 2;
      if (tSpan === 0) return pad.left + (idx / (data.length - 1)) * plotW;
      return pad.left + ((t - tMin) / tSpan) * plotW;
    };
    const yOf = (mgdl) => pad.top + plotH - ((mgdl - yMin) / ySpan) * plotH;

    // 1. Target Safe Range Green Band
    const bandTop = Math.max(pad.top, yOf(state.ranges.targetHigh));
    const bandBottom = Math.min(pad.top + plotH, yOf(state.ranges.low));
    if (bandBottom > bandTop) {
      ctx.fillStyle = 'rgba(16, 185, 129, 0.09)';
      ctx.fillRect(pad.left, bandTop, plotW, bandBottom - bandTop);

      // Dashed target bounds
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad.left, bandTop);
      ctx.lineTo(pad.left + plotW, bandTop);
      ctx.moveTo(pad.left, bandBottom);
      ctx.lineTo(pad.left + plotW, bandBottom);
      ctx.stroke();
      ctx.restore();
    }

    // 2. Horizontal Grid & Y-axis Labels
    const gridSteps = 5;
    ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    for (let i = 0; i <= gridSteps; i++) {
      const val = yMin + (ySpan * i) / gridSteps;
      const y = yOf(val);
      ctx.strokeStyle = '#edf0f6';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + plotW, y);
      ctx.stroke();

      ctx.fillStyle = '#7c879e';
      ctx.fillText(formatDisplayValue(val), pad.left - 8, y);
    }

    // 3. Average Reference Line
    const avgMgdl = values.reduce((a, b) => a + b, 0) / values.length;
    const avgY = yOf(avgMgdl);
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = 'rgba(59, 110, 246, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pad.left, avgY);
    ctx.lineTo(pad.left + plotW, avgY);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#3b6ef6';
    ctx.textAlign = 'left';
    ctx.fillText(`平均 ${formatDisplayValue(avgMgdl)}`, pad.left + 6, Math.max(pad.top + 10, avgY - 9));

    // Compute screen points
    const pts = data.map((rec, i) => ({
      x: xOf(times[i], i),
      y: yOf(rec.valueMgdl),
      record: rec
    }));
    chartPoints = pts;

    // 4. Smooth Area Fill + Waveform Line
    if (pts.length > 1) {
      const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
      grad.addColorStop(0, 'rgba(59, 110, 246, 0.22)');
      grad.addColorStop(1, 'rgba(59, 110, 246, 0.0)');

      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 0; i < pts.length - 1; i++) {
        const xc = (pts[i].x + pts[i + 1].x) / 2;
        const yc = (pts[i].y + pts[i + 1].y) / 2;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
      }
      ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);

      // Stroke waveform
      ctx.strokeStyle = '#3b6ef6';
      ctx.lineWidth = 2.6;
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Fill under curve
      ctx.lineTo(pts[pts.length - 1].x, pad.top + plotH);
      ctx.lineTo(pts[0].x, pad.top + plotH);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
    }

    // 5. Data Points
    pts.forEach((p) => {
      const st = getStatus(p.record.valueMgdl);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = st.color;
      ctx.stroke();
    });

    // 6. X-axis Labels
    ctx.fillStyle = '#7c879e';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const maxLabels = Math.min(pts.length, Math.max(2, Math.floor(plotW / 95)));
    const is24h = selectedRange === '1';
    for (let i = 0; i < maxLabels; i++) {
      const idx = maxLabels === 1 ? 0 : Math.round((i * (pts.length - 1)) / (maxLabels - 1));
      const p = pts[idx];
      ctx.fillText(formatShortAxisDate(p.record.measuredAt, is24h), p.x, pad.top + plotH + 10);
    }
  }

  function handleChartPointer(clientX, clientY) {
    if (chartPoints.length === 0) return;
    const rect = el.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    let nearest = null;
    let minDist = 28;
    for (const p of chartPoints) {
      const dist = Math.hypot(p.x - x, p.y - y);
      if (dist < minDist) {
        minDist = dist;
        nearest = p;
      }
    }

    if (!nearest) {
      el.chartTooltip.classList.add('hidden');
      return;
    }

    const r = nearest.record;
    const st = getStatus(r.valueMgdl);
    const foodStr = formatFood(r);
    const foodText = foodStr ? ` · 進食 ${escapeHtml(foodStr)}` : '';
    const insulinText = r.insulin ? ` · 胰島素 ${r.insulin}U` : '';
    const noteText = r.note ? `<div style="opacity:.85;margin-top:2px;">備註：${escapeHtml(r.note)}</div>` : '';

    el.chartTooltip.innerHTML = `
      <div style="font-weight:700;font-size:.9rem;">
        ${formatDisplayValue(r.valueMgdl)} ${state.unit}
        <span style="color:${st.color};margin-left:4px;">(${st.label})</span>
      </div>
      <div style="opacity:.85;">${formatDateTime(r.measuredAt)}</div>
      <div style="opacity:.85;">${escapeHtml(formatTagLabel(r.tag))}${foodText}${insulinText}</div>
      ${noteText}
    `;
    el.chartTooltip.style.left = `${Math.min(Math.max(nearest.x, 70), rect.width - 70)}px`;
    el.chartTooltip.style.top = `${Math.max(nearest.y, 44)}px`;
    el.chartTooltip.classList.remove('hidden');
  }

  // History Table
  function renderHistory() {
    const tagFilter = el.filterTag.value;
    const q = el.searchInput.value.trim().toLowerCase();

    const list = getActiveCatRecords()
      .slice()
      .reverse()
      .filter((r) => {
        if (tagFilter !== 'all' && r.tag !== tagFilter) return false;
        if (q) {
          const text = `${formatDateTime(r.measuredAt)} ${r.tag} ${r.note || ''}`.toLowerCase();
          if (!text.includes(q)) return false;
        }
        return true;
      });

    el.historyCountText.textContent = `顯示 ${list.length} 筆紀錄`;

    if (list.length === 0) {
      el.historyBody.innerHTML = `<tr class="empty-row"><td colspan="8">尚無符合條件的歷史紀錄</td></tr>`;
      return;
    }

    el.historyBody.innerHTML = list
      .map((r) => {
        const st = getStatus(r.valueMgdl);
        const foodStr = formatFood(r);
        return `
          <tr>
            <td>${formatDateTime(r.measuredAt)}</td>
            <td><span class="val-strong">${formatDisplayValue(r.valueMgdl)}</span> <span style="color:var(--text-muted);font-size:.8rem;">${state.unit}</span></td>
            <td><span class="status-pill ${st.key}">${st.label}</span></td>
            <td><span class="tag-chip">${escapeHtml(formatTagLabel(r.tag))}</span></td>
            <td>${foodStr ? escapeHtml(foodStr) : '<span style="color:#a0a9ba">—</span>'}</td>
            <td>${r.insulin ? `${r.insulin} U` : '—'}</td>
            <td>${r.note ? escapeHtml(r.note) : '<span style="color:#a0a9ba">—</span>'}</td>
            <td class="col-actions">
              <div class="row-actions">
                <button type="button" class="icon-btn" data-edit="${r.id}">編輯</button>
                <button type="button" class="icon-btn del" data-del="${r.id}">刪除</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  // Form Actions
  function resetForm() {
    el.recordId.value = '';
    el.glucoseValue.value = '';
    el.measuredAt.value = toLocalDatetimeInputValue(new Date());
    el.tagSelect.value = '餐前';
    el.foodAmount.value = '';
    el.foodUnit.value = 'g';
    el.insulinDose.value = '';
    el.noteInput.value = '';
    el.submitBtn.textContent = '儲存紀錄';
    el.cancelEditBtn.classList.add('hidden');
    el.editingBadge.classList.add('hidden');
    updateLiveStatus();
  }

  function startEdit(id) {
    const rec = state.records.find((r) => r.id === id);
    if (!rec) return;
    el.recordId.value = rec.id;
    el.glucoseValue.value = toDisplayValue(rec.valueMgdl);
    el.measuredAt.value = toLocalDatetimeInputValue(new Date(rec.measuredAt));
    el.tagSelect.value = rec.tag;
    el.foodAmount.value = rec.foodAmount ?? '';
    el.foodUnit.value = rec.foodUnit || 'g';
    el.insulinDose.value = rec.insulin || '';
    el.noteInput.value = rec.note || '';
    el.submitBtn.textContent = '更新紀錄';
    el.cancelEditBtn.classList.remove('hidden');
    el.editingBadge.classList.remove('hidden');
    updateLiveStatus();
    el.glucoseValue.focus();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Event Listeners
  el.form.addEventListener('submit', (e) => {
    e.preventDefault();
    const mgdl = fromInputValue(el.glucoseValue.value);
    if (!mgdl) return;

    const measuredAtIso = new Date(el.measuredAt.value).toISOString();
    const payload = {
      id: el.recordId.value || `rec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      catId: state.activeCatId,
      valueMgdl: Math.round(mgdl * 10) / 10,
      measuredAt: measuredAtIso,
      tag: el.tagSelect.value,
      foodAmount: el.foodAmount.value !== '' ? parseFloat(el.foodAmount.value) : null,
      foodUnit: el.foodAmount.value !== '' ? el.foodUnit.value : null,
      insulin: el.insulinDose.value ? parseFloat(el.insulinDose.value) : null,
      note: el.noteInput.value.trim()
    };

    const existingIdx = state.records.findIndex((r) => r.id === payload.id);
    if (existingIdx >= 0) {
      state.records[existingIdx] = payload;
    } else {
      state.records.push(payload);
    }

    saveState();
    resetForm();
    renderAll();
  });

  el.cancelEditBtn.addEventListener('click', resetForm);
  el.glucoseValue.addEventListener('input', updateLiveStatus);

  el.catSelect.addEventListener('change', (e) => {
    state.activeCatId = e.target.value;
    saveState();
    resetForm();
    renderAll();
  });

  el.addCatBtn.addEventListener('click', () => {
    const name = prompt('請輸入貓咪名字：');
    if (!name || !name.trim()) return;
    const newCat = { id: `cat_${Date.now()}`, name: name.trim() };
    state.cats.push(newCat);
    state.activeCatId = newCat.id;
    saveState();
    renderAll();
  });

  el.unitBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (state.unit === btn.dataset.unit) return;
      state.unit = btn.dataset.unit;
      saveState();
      renderAll();
    });
  });

  el.rangeTabs.forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedRange = btn.dataset.range;
      el.rangeTabs.forEach((b) => b.classList.toggle('active', b === btn));
      renderKPIs();
      renderChart();
    });
  });

  el.filterTag.addEventListener('change', renderHistory);
  el.searchInput.addEventListener('input', renderHistory);

  el.historyBody.addEventListener('click', (e) => {
    const editId = e.target.dataset.edit;
    const delId = e.target.dataset.del;
    if (editId) {
      startEdit(editId);
    } else if (delId) {
      if (confirm('確定要刪除這筆血糖紀錄嗎？')) {
        state.records = state.records.filter((r) => r.id !== delId);
        saveState();
        renderAll();
      }
    }
  });

  // Canvas interaction
  el.canvas.addEventListener('mousemove', (e) => handleChartPointer(e.clientX, e.clientY));
  el.canvas.addEventListener('mouseleave', () => el.chartTooltip.classList.add('hidden'));
  el.canvas.addEventListener('touchstart', (e) => {
    if (e.touches.length > 0) {
      handleChartPointer(e.touches[0].clientX, e.touches[0].clientY);
    }
  }, { passive: true });

  window.addEventListener('resize', renderChart);

  // Schedule interactions
  el.scheduleSlots.addEventListener('click', (e) => {
    const btn = e.target.closest('.schedule-slot');
    if (!btn) return;
    const timeStr = btn.dataset.slotTime;
    const tagStr = btn.dataset.slotTag;
    const [h, m] = timeStr.split(':').map((n) => parseInt(n, 10) || 0);
    const d = new Date();
    d.setHours(h, m, 0, 0);
    el.measuredAt.value = toLocalDatetimeInputValue(d);
    el.tagSelect.value = tagStr;
    el.glucoseValue.focus();
  });

  el.configScheduleBtn.addEventListener('click', () => {
    draftSchedule = getActiveSchedule().map((s) => ({ ...s }));
    renderScheduleEditor();
    el.scheduleModal.showModal();
  });

  el.scheduleCountInput.addEventListener('change', () => {
    let target = parseInt(el.scheduleCountInput.value, 10);
    if (Number.isNaN(target)) target = 1;
    target = Math.max(1, Math.min(12, target));
    while (draftSchedule.length < target) {
      const last = draftSchedule[draftSchedule.length - 1];
      const nextTime = last ? addHoursToTime(last.time, 2) : '08:00';
      draftSchedule.push({ time: nextTime, tag: '一般' });
    }
    if (draftSchedule.length > target) {
      draftSchedule = draftSchedule.slice(0, target);
    }
    renderScheduleEditor();
  });

  el.addSlotBtn.addEventListener('click', () => {
    if (draftSchedule.length >= 12) return;
    const last = draftSchedule[draftSchedule.length - 1];
    const nextTime = last ? addHoursToTime(last.time, 2) : '08:00';
    draftSchedule.push({ time: nextTime, tag: '一般' });
    renderScheduleEditor();
  });

  el.scheduleEditorList.addEventListener('input', (e) => {
    const row = e.target.closest('.schedule-editor-row');
    if (!row) return;
    const idx = parseInt(row.dataset.idx, 10);
    if (e.target.classList.contains('slot-time-input')) {
      draftSchedule[idx].time = e.target.value;
    } else if (e.target.classList.contains('slot-tag-select')) {
      draftSchedule[idx].tag = e.target.value;
    }
  });

  el.scheduleEditorList.addEventListener('click', (e) => {
    if (!e.target.classList.contains('slot-del-btn')) return;
    if (draftSchedule.length <= 1) return;
    const row = e.target.closest('.schedule-editor-row');
    if (!row) return;
    const idx = parseInt(row.dataset.idx, 10);
    draftSchedule.splice(idx, 1);
    renderScheduleEditor();
  });

  el.presetPostMealBtn.addEventListener('click', () => {
    const start = el.mealStartTime.value || '08:00';
    draftSchedule = [
      { time: start, tag: '餐前' },
      { time: addHoursToTime(start, 2), tag: '飯後2小時' },
      { time: addHoursToTime(start, 4), tag: '飯後4小時' },
      { time: addHoursToTime(start, 6), tag: '飯後6小時' }
    ];
    renderScheduleEditor();
  });

  el.presetTwiceBtn.addEventListener('click', () => {
    const start = el.mealStartTime.value || '08:00';
    draftSchedule = [
      { time: start, tag: '餐前' },
      { time: addHoursToTime(start, 12), tag: '餐前' }
    ];
    renderScheduleEditor();
  });

  el.resetScheduleBtn.addEventListener('click', () => {
    draftSchedule = DEFAULT_SCHEDULE.map((s) => ({ ...s }));
    renderScheduleEditor();
  });

  el.scheduleForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const cleaned = draftSchedule
      .filter((s) => s.time)
      .sort((a, b) => a.time.localeCompare(b.time));
    if (cleaned.length === 0) return;
    if (!state.schedules) state.schedules = {};
    state.schedules[state.activeCatId] = cleaned;
    saveState();
    el.scheduleModal.close();
    renderSchedule();
  });

  // Target Range Settings Modal
  el.configRangeBtn.addEventListener('click', () => {
    el.lowThreshold.value = state.ranges.low;
    el.targetHighThreshold.value = state.ranges.targetHigh;
    el.highThreshold.value = state.ranges.high;
    el.rangeModal.showModal();
  });

  el.rangeForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const low = parseInt(el.lowThreshold.value, 10);
    const targetHigh = parseInt(el.targetHighThreshold.value, 10);
    const high = parseInt(el.highThreshold.value, 10);
    if (low >= targetHigh || targetHigh >= high) {
      alert('請確認數值順序：低血糖 < 目標上限 < 過高警戒');
      return;
    }
    state.ranges = { low, targetHigh, high };
    saveState();
    el.rangeModal.close();
    renderAll();
  });

  el.resetRangeBtn.addEventListener('click', () => {
    el.lowThreshold.value = DEFAULT_RANGES.low;
    el.targetHighThreshold.value = DEFAULT_RANGES.targetHigh;
    el.highThreshold.value = DEFAULT_RANGES.high;
  });

  // CSV Export
  el.exportCsvBtn.addEventListener('click', () => {
    const records = getActiveCatRecords();
    if (records.length === 0) {
      alert('目前沒有可匯出的資料');
      return;
    }
    const cat = state.cats.find((c) => c.id === state.activeCatId);
    const header = ['貓咪', '檢測時間', '血糖(mg/dL)', '血糖(mmol/L)', '狀態', '情境', '進食量', '胰島素(U)', '備註'];
    const rows = records.map((r) => [
      cat ? cat.name : '',
      formatDateTime(r.measuredAt),
      Math.round(r.valueMgdl),
      (r.valueMgdl / MGDL_PER_MMOL).toFixed(1),
      getStatus(r.valueMgdl).label,
      formatTagLabel(r.tag),
      formatFood(r),
      r.insulin ?? '',
      `"${(r.note || '').replace(/"/g, '""')}"`
    ]);
    const csv = '\uFEFF' + [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    downloadFile(csv, `貓咪血糖_${cat ? cat.name : '紀錄'}_${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv;charset=utf-8;');
  });

  // Backup & Restore Modal
  el.backupBtn.addEventListener('click', () => el.backupModal.showModal());

  el.exportJsonBtn.addEventListener('click', () => {
    const json = JSON.stringify(state, null, 2);
    downloadFile(json, `cat-glucose-backup-${new Date().toISOString().slice(0, 10)}.json`, 'application/json');
  });

  el.importJsonInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = JSON.parse(reader.result);
        if (!Array.isArray(imported.cats) || !Array.isArray(imported.records)) {
          throw new Error('格式不正確');
        }
        state = {
          unit: imported.unit === 'mmol/L' ? 'mmol/L' : 'mg/dL',
          activeCatId: imported.activeCatId || imported.cats[0].id,
          cats: imported.cats,
          records: imported.records,
          ranges: { ...DEFAULT_RANGES, ...(imported.ranges || {}) },
          schedules: imported.schedules && typeof imported.schedules === 'object' ? imported.schedules : {}
        };
        saveState();
        renderAll();
        el.backupModal.close();
        alert('備份資料匯入成功！');
      } catch (err) {
        alert('匯入失敗：請確認選擇的是正確的 JSON 備份檔。');
      }
      e.target.value = '';
    };
    reader.readAsText(file);
  });

  el.seedDemoBtn.addEventListener('click', () => {
    const now = Date.now();
    const hour = 3600 * 1000;
    const samples = [
      { h: 140, v: 268, tag: '餐前', food: 45, unit: 'g', ins: 1.5, note: '精神普通' },
      { h: 138, v: 210, tag: '飯後2小時', food: null, unit: null, ins: null, note: '食慾不錯' },
      { h: 136, v: 172, tag: '飯後4小時', food: null, unit: null, ins: null, note: '' },
      { h: 134, v: 158, tag: '飯後6小時', food: null, unit: null, ins: null, note: '' },
      { h: 94, v: 215, tag: '餐前', food: 0.5, unit: '罐', ins: 1.25, note: '微調劑量' },
      { h: 92, v: 168, tag: '飯後2小時', food: null, unit: null, ins: null, note: '活潑討吃' },
      { h: 90, v: 128, tag: '飯後4小時', food: null, unit: null, ins: null, note: '' },
      { h: 88, v: 135, tag: '飯後6小時', food: null, unit: null, ins: null, note: '' },
      { h: 22, v: 162, tag: '餐前', food: 50, unit: 'g', ins: 1.0, note: '' },
      { h: 20, v: 142, tag: '飯後2小時', food: null, unit: null, ins: null, note: '' },
      { h: 18, v: 112, tag: '飯後4小時', food: null, unit: null, ins: null, note: '數值穩定' },
      { h: 16, v: 126, tag: '飯後6小時', food: null, unit: null, ins: null, note: '' },
      { h: 4, v: 138, tag: '一般', food: 35, unit: 'g', ins: null, note: '剛量完' }
    ];
    samples.forEach((s, idx) => {
      state.records.push({
        id: `demo_${now}_${idx}`,
        catId: state.activeCatId,
        valueMgdl: s.v,
        measuredAt: new Date(now - s.h * hour).toISOString(),
        tag: s.tag,
        foodAmount: s.food,
        foodUnit: s.unit,
        insulin: s.ins,
        note: s.note
      });
    });
    saveState();
    el.backupModal.close();
    renderAll();
  });

  el.clearAllBtn.addEventListener('click', () => {
    if (!confirm('確定要清空目前這隻貓咪的所有檢測紀錄嗎？建議先下載備份。')) return;
    state.records = state.records.filter((r) => r.catId !== state.activeCatId);
    saveState();
    el.backupModal.close();
    renderAll();
  });

  function downloadFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  // Initialize
  resetForm();
  renderAll();
})();
