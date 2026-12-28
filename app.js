(() => {
  'use strict';

  const STORAGE_KEY = 'flowboard_personal_kanban_v1';
  const SYNC_CONFIG_KEY = 'flowboard_cloud_sync_v1';
  const GIST_FILENAME = 'flowboard-data.json';
  const NEWS_GIST_FILENAME = 'flowboard-news.json';

  const COLUMNS = [
    { id: 'backlog', title: '待办箱', color: '#64748b', placeholder: '+ 快速收集想法，回车添加' },
    { id: 'today', title: '今日聚焦', color: '#2563eb', placeholder: '+ 添加今天要推进的事' },
    { id: 'doing', title: '进行中', color: '#d97706', placeholder: '+ 正在执行（严控 WIP）' },
    { id: 'done', title: '已完成', color: '#059669', placeholder: '+ 记录已完成事项' }
  ];

  const QUADRANTS = [
    { id: 'p0', title: 'P0 · 紧急且重要', sub: '立刻推进', color: '#ef4444' },
    { id: 'p1', title: 'P1 · 重要不紧急', sub: '安排时间块', color: '#f97316' },
    { id: 'p2', title: 'P2 · 紧急不重要', sub: '限时快速处理', color: '#3b82f6' },
    { id: 'p3', title: 'P3 · 不紧急不重要', sub: '酌情延后/舍弃', color: '#94a3b8' }
  ];

  const PRIORITY_LABELS = { p0: '紧急', p1: '高', p2: '中', p3: '低' };
  const PRIORITY_ORDER = { p0: 0, p1: 1, p2: 2, p3: 3 };
  const RECURRENCE_LABELS = { none: '', daily: '每日', weekdays: '工作日', weekly: '每周', monthly: '每月' };

  function toISODate(dateObj) {
    const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function todayISO(offsetDays = 0) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    return toISODate(d);
  }

  function currentMonthISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }

  function shiftMonthISO(monthStr, delta) {
    const [y, m] = monthStr.split('-').map(Number);
    const d = new Date(y, (m || 1) - 1 + delta, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }

  function dateToWeekISO(dateInput) {
    const d = dateInput instanceof Date ? new Date(dateInput.getTime()) : new Date(String(dateInput) + 'T00:00:00');
    if (Number.isNaN(d.getTime())) return currentWeekISO();
    const tmp = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const dayNum = tmp.getUTCDay() || 7;
    tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil(((tmp - yearStart) / 86400000 + 1) / 7);
    return `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
  }

  function currentWeekISO() {
    return dateToWeekISO(new Date());
  }

  function parseWeekKey(raw) {
    const s = String(raw || '').trim();
    if (!s) return currentWeekISO();
    const mIso = s.match(/^(20\d{2})[-/]?W(\d{1,2})$/i);
    if (mIso) return `${mIso[1]}-W${String(Number(mIso[2])).padStart(2, '0')}`;
    const mCn = s.match(/(20\d{2})\s*年?\s*第?\s*(\d{1,2})\s*周/);
    if (mCn) return `${mCn[1]}-W${String(Number(mCn[2])).padStart(2, '0')}`;
    const mDate = s.match(/(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (mDate) {
      const iso = `${mDate[1]}-${String(Number(mDate[2])).padStart(2, '0')}-${String(Number(mDate[3])).padStart(2, '0')}`;
      return dateToWeekISO(iso);
    }
    return s;
  }

  function nextRecurrenceDate(baseDateStr, recurrence) {
    const d = baseDateStr ? new Date(baseDateStr + 'T00:00:00') : new Date();
    if (recurrence === 'daily') {
      d.setDate(d.getDate() + 1);
    } else if (recurrence === 'weekdays') {
      d.setDate(d.getDate() + 1);
      while (d.getDay() === 0 || d.getDay() === 6) {
        d.setDate(d.getDate() + 1);
      }
    } else if (recurrence === 'weekly') {
      d.setDate(d.getDate() + 7);
    } else if (recurrence === 'monthly') {
      const origDay = d.getDate();
      d.setDate(1);
      d.setMonth(d.getMonth() + 1);
      const maxDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      d.setDate(Math.min(origDay, maxDay));
    }
    return toISODate(d);
  }

  function createId(prefix = 't') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function defaultBoards() {
    return [
      { id: 'work', name: '工作' },
      { id: 'personal', name: '个人成长' }
    ];
  }

  function defaultState() {
    return {
      theme: 'light',
      wipLimit: 3,
      focusMinutesToday: 25,
      focusDate: todayISO(),
      boards: defaultBoards(),
      activeBoardId: 'work',
      archive: [],
      okrs: [],
      products: [],
      newsFeedUrl: '',
      news: [
        {
          id: 'welcome_news_1',
          title: '欢迎使用「资讯窗口」：支持同步接收你手机的每日资讯推送',
          summary: '点击右上角「接入设置」可查看推送接入代码，或配置外部 JSON 订阅地址。看到有价值的资讯，点下方「转成任务」可直接加入待办箱。',
          url: '',
          source: '系统引导',
          publishedAt: Date.now(),
          read: false,
          saved: false
        }
      ],
      updatedAt: Date.now(),
      tasks: [
        {
          id: createId(),
          boardId: 'work',
          title: '梳理本周核心 OKR 与 3 件最重要的事',
          desc: '聚焦高杠杆产出，把不紧急不重要的事项先放回待办箱。',
          column: 'doing',
          priority: 'p0',
          mit: true,
          due: todayISO(0),
          recurrence: 'weekly',
          tags: ['深度工作', '复盘'],
          subtasks: [
            { id: createId('s'), text: '回顾上周未完成事项', done: true },
            { id: createId('s'), text: '确定本周 Top 3 目标', done: true },
            { id: createId('s'), text: '拆解到每日时间块', done: false }
          ],
          pomodoros: 1,
          estPomodoros: 3,
          createdAt: Date.now() - 3600000,
          completedAt: null
        },
        {
          id: createId(),
          boardId: 'work',
          title: '输出核心方案文档 V1',
          desc: '包含背景、目标、关键里程碑和风险预案。',
          column: 'today',
          priority: 'p1',
          mit: true,
          due: todayISO(1),
          recurrence: 'none',
          tags: ['深度工作'],
          subtasks: [
            { id: createId('s'), text: '列出一级大纲', done: true },
            { id: createId('s'), text: '补充数据支撑与排期', done: false }
          ],
          pomodoros: 0,
          estPomodoros: 4,
          createdAt: Date.now() - 7200000,
          completedAt: null
        },
        {
          id: createId(),
          boardId: 'work',
          title: '同步项目进度 & 确认依赖排期',
          desc: '15 分钟高效对齐，会议前先发议程。',
          column: 'today',
          priority: 'p2',
          mit: false,
          due: todayISO(0),
          recurrence: 'daily',
          tags: ['沟通'],
          subtasks: [],
          pomodoros: 0,
          estPomodoros: 1,
          createdAt: Date.now() - 10800000,
          completedAt: null
        },
        {
          id: createId(),
          boardId: 'work',
          title: '整理常用工具与效率快捷键清单',
          desc: '',
          column: 'backlog',
          priority: 'p3',
          mit: false,
          due: '',
          recurrence: 'none',
          tags: ['学习'],
          subtasks: [],
          pomodoros: 0,
          estPomodoros: 0,
          createdAt: Date.now() - 14400000,
          completedAt: null
        },
        {
          id: createId(),
          boardId: 'work',
          title: '清空收件箱与待回复消息',
          desc: '遵循两分钟原则，能立刻回复的直接处理完。',
          column: 'done',
          priority: 'p2',
          mit: false,
          due: todayISO(0),
          recurrence: 'daily',
          tags: ['沟通'],
          subtasks: [],
          pomodoros: 1,
          estPomodoros: 1,
          createdAt: Date.now() - 18000000,
          completedAt: Date.now() - 1200000
        }
      ]
    };
  }

  function normalizeState(raw) {
    const base = defaultState();
    if (!raw || !Array.isArray(raw.tasks)) return base;

    const boards = Array.isArray(raw.boards) && raw.boards.length > 0 ? raw.boards : defaultBoards();
    const defaultBoardId = boards[0].id;
    const activeBoardId = boards.some(b => b.id === raw.activeBoardId) ? raw.activeBoardId : defaultBoardId;

    const normalizeTask = t => ({
      id: t.id || createId(),
      boardId: t.boardId || defaultBoardId,
      title: t.title || '未命名任务',
      desc: t.desc || '',
      column: t.column || 'backlog',
      priority: t.priority || 'p2',
      mit: Boolean(t.mit),
      due: t.due || '',
      recurrence: t.recurrence || 'none',
      tags: Array.isArray(t.tags) ? t.tags : [],
      subtasks: Array.isArray(t.subtasks) ? t.subtasks : [],
      pomodoros: Number(t.pomodoros) || 0,
      estPomodoros: Number(t.estPomodoros) || 0,
      deferredDate: t.deferredDate || '',
      createdAt: t.createdAt || Date.now(),
      completedAt: t.completedAt || null
    });

    const isSameDay = raw.focusDate === todayISO();
    return {
      theme: raw.theme === 'dark' ? 'dark' : 'light',
      wipLimit: Math.max(1, Math.min(10, Number(raw.wipLimit) || 3)),
      focusMinutesToday: isSameDay ? Number(raw.focusMinutesToday) || 0 : 0,
      focusDate: todayISO(),
      boards,
      activeBoardId,
      okrs: Array.isArray(raw.okrs)
        ? raw.okrs.map(o => ({
            id: o.id || createId('okr'),
            boardId: o.boardId || defaultBoardId,
            month: o.month || currentMonthISO(),
            title: o.title || '未命名目标',
            note: o.note || '',
            weight: o.weight || 'p1',
            krs: Array.isArray(o.krs)
              ? o.krs.map(k => ({
                  id: k.id || createId('kr'),
                  title: k.title || '',
                  current: Number(k.current) || 0,
                  target: Math.max(1, Number(k.target) || 100),
                  unit: k.unit || '%'
                }))
              : [],
            createdAt: o.createdAt || Date.now()
          }))
        : [],
      products: Array.isArray(raw.products)
        ? raw.products.map(p => ({
            id: p.id || createId('prod'),
            boardId: p.boardId || defaultBoardId,
            name: p.name || '未命名产品',
            channel: p.channel || '',
            productType: p.productType || '',
            status: p.status || 'optimizing',
            focus: p.focus || '',
            metrics: Array.isArray(p.metrics)
              ? p.metrics.map(m => ({
                  id: m.id || createId('m'),
                  name: m.name || '',
                  current: Number(m.current) || 0,
                  target: Math.max(0.01, Number(m.target) || 10),
                  unit: m.unit || ''
                }))
              : [],
            logs: Array.isArray(p.logs) ? p.logs : [],
            createdAt: p.createdAt || Date.now(),
            updatedAt: p.updatedAt || Date.now()
          }))
        : [],
      newsFeedUrl: typeof raw.newsFeedUrl === 'string' ? raw.newsFeedUrl : '',
      news: Array.isArray(raw.news) ? raw.news : base.news,
      updatedAt: Number(raw.updatedAt) || Date.now(),
      tasks: raw.tasks.map(normalizeTask),
      archive: Array.isArray(raw.archive) ? raw.archive.map(normalizeTask) : []
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      return normalizeState(JSON.parse(raw));
    } catch {
      return defaultState();
    }
  }

  let state = loadState();
  const undoStack = [];
  let fileHandle = null;

  function pushUndoSnapshot() {
    undoStack.push(
      JSON.stringify({
        boards: state.boards,
        activeBoardId: state.activeBoardId,
        tasks: state.tasks,
        archive: state.archive,
        okrs: state.okrs,
        products: state.products
      })
    );
    if (undoStack.length > 30) undoStack.shift();
    updateUndoBtn();
  }

  function undo() {
    if (undoStack.length === 0) return;
    const prev = JSON.parse(undoStack.pop());
    state.boards = prev.boards;
    state.activeBoardId = prev.activeBoardId;
    state.tasks = prev.tasks;
    state.archive = prev.archive;
    state.okrs = prev.okrs || [];
    state.products = prev.products || [];
    saveState();
    render();
    updateUndoBtn();
    showToast('已撤销上一步操作');
  }

  async function syncToLocalFile() {
    if (!fileHandle) return;
    try {
      const writable = await fileHandle.createWritable();
      await writable.write(JSON.stringify(state, null, 2));
      await writable.close();
      els.syncStatus.hidden = false;
      els.syncStatus.textContent = `已同步: ${fileHandle.name}`;
      els.fileSyncBtn.classList.add('synced');
    } catch {
      els.syncStatus.hidden = false;
      els.syncStatus.textContent = '本地同步权限失效';
      els.fileSyncBtn.classList.remove('synced');
    }
  }

  function loadSyncConfig() {
    try {
      const raw = localStorage.getItem(SYNC_CONFIG_KEY);
      if (!raw) return { token: '', gistId: '', lastSyncAt: 0, lastRemoteUpdatedAt: 0 };
      const parsed = JSON.parse(raw);
      return {
        token: parsed.token || '',
        gistId: parsed.gistId || '',
        lastSyncAt: Number(parsed.lastSyncAt) || 0,
        lastRemoteUpdatedAt: Number(parsed.lastRemoteUpdatedAt) || 0
      };
    } catch {
      return { token: '', gistId: '', lastSyncAt: 0, lastRemoteUpdatedAt: 0 };
    }
  }

  let syncConfig = loadSyncConfig();
  let cloudPushTimer = null;
  let lastAutoPullAt = 0;

  function saveSyncConfig() {
    localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(syncConfig));
  }

  function saveState(skipCloudPush = false) {
    if (!skipCloudPush) {
      state.updatedAt = Date.now();
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    syncToLocalFile();
    if (!skipCloudPush && syncConfig.token && syncConfig.gistId) {
      clearTimeout(cloudPushTimer);
      cloudPushTimer = setTimeout(() => {
        cloudPushTimer = null;
        pushToGist(true);
      }, 800);
    }
  }

  // UI state
  const ui = {
    view: 'kanban', // 'kanban' | 'okr' | 'products'
    search: '',
    priority: 'all', // 'all' | 'mit' | 'p0' | 'p1' | 'p2' | 'p3'
    tag: 'all',
    draggingId: null,
    editingSubtasks: [],
    editingKrs: [],
    editingMetrics: [],
    okrMonth: currentMonthISO(),
    productStatus: 'all', // 'all' | 'optimizing' | 'watching' | 'achieved'
    reportScope: 'today', // 'today' | 'week' | 'year'
    newsFilter: 'all' // 'all' | 'unread' | 'saved'
  };

  // Focus timer state
  const timer = {
    taskId: null,
    mode: 'focus', // 'focus' | 'break'
    durationMin: 25,
    remainingSec: 25 * 60,
    running: false,
    intervalId: null
  };

  // DOM refs
  const els = {
    todayDate: document.getElementById('todayDate'),
    boardTabs: document.getElementById('boardTabs'),
    statDone: document.getElementById('statDone'),
    statWip: document.getElementById('statWip'),
    statWipPill: document.getElementById('statWipPill'),
    statFocus: document.getElementById('statFocus'),
    board: document.getElementById('board'),
    okrView: document.getElementById('okrView'),
    okrPrevMonthBtn: document.getElementById('okrPrevMonthBtn'),
    okrNextMonthBtn: document.getElementById('okrNextMonthBtn'),
    okrThisMonthBtn: document.getElementById('okrThisMonthBtn'),
    okrMonthTitle: document.getElementById('okrMonthTitle'),
    okrOverallPct: document.getElementById('okrOverallPct'),
    okrOverallBar: document.getElementById('okrOverallBar'),
    okrCountBadge: document.getElementById('okrCountBadge'),
    copyOkrBtn: document.getElementById('copyOkrBtn'),
    newOkrBtn: document.getElementById('newOkrBtn'),
    okrGrid: document.getElementById('okrGrid'),
    okrModalBackdrop: document.getElementById('okrModalBackdrop'),
    okrModalTitle: document.getElementById('okrModalTitle'),
    closeOkrModalBtn: document.getElementById('closeOkrModalBtn'),
    cancelOkrBtn: document.getElementById('cancelOkrBtn'),
    deleteOkrBtn: document.getElementById('deleteOkrBtn'),
    okrForm: document.getElementById('okrForm'),
    okrIdInput: document.getElementById('okrIdInput'),
    okrMonthInput: document.getElementById('okrMonthInput'),
    okrWeightInput: document.getElementById('okrWeightInput'),
    okrTitleInput: document.getElementById('okrTitleInput'),
    okrNoteInput: document.getElementById('okrNoteInput'),
    okrKrsEditor: document.getElementById('okrKrsEditor'),
    newKrTitleInput: document.getElementById('newKrTitleInput'),
    newKrCurrentInput: document.getElementById('newKrCurrentInput'),
    newKrTargetInput: document.getElementById('newKrTargetInput'),
    newKrUnitInput: document.getElementById('newKrUnitInput'),
    addKrBtn: document.getElementById('addKrBtn'),
    productsView: document.getElementById('productsView'),
    productStatusFilters: document.getElementById('productStatusFilters'),
    productCountBadge: document.getElementById('productCountBadge'),
    importProductsBtn: document.getElementById('importProductsBtn'),
    copyProductsBtn: document.getElementById('copyProductsBtn'),
    newProductBtn: document.getElementById('newProductBtn'),
    productsGrid: document.getElementById('productsGrid'),
    productModalBackdrop: document.getElementById('productModalBackdrop'),
    productModalTitle: document.getElementById('productModalTitle'),
    closeProductModalBtn: document.getElementById('closeProductModalBtn'),
    cancelProductBtn: document.getElementById('cancelProductBtn'),
    deleteProductBtn: document.getElementById('deleteProductBtn'),
    productForm: document.getElementById('productForm'),
    productIdInput: document.getElementById('productIdInput'),
    productNameInput: document.getElementById('productNameInput'),
    productChannelInput: document.getElementById('productChannelInput'),
    productTypeInput: document.getElementById('productTypeInput'),
    productStatusInput: document.getElementById('productStatusInput'),
    productFocusInput: document.getElementById('productFocusInput'),
    fillPresetMetricsBtn: document.getElementById('fillPresetMetricsBtn'),
    productMetricsEditor: document.getElementById('productMetricsEditor'),
    newMetricNameInput: document.getElementById('newMetricNameInput'),
    newMetricCurrentInput: document.getElementById('newMetricCurrentInput'),
    newMetricTargetInput: document.getElementById('newMetricTargetInput'),
    newMetricUnitInput: document.getElementById('newMetricUnitInput'),
    addMetricBtn: document.getElementById('addMetricBtn'),
    productLogModalBackdrop: document.getElementById('productLogModalBackdrop'),
    productLogModalTitle: document.getElementById('productLogModalTitle'),
    closeProductLogBtn: document.getElementById('closeProductLogBtn'),
    cancelProductLogBtn: document.getElementById('cancelProductLogBtn'),
    productLogForm: document.getElementById('productLogForm'),
    logProductIdInput: document.getElementById('logProductIdInput'),
    logWeekInput: document.getElementById('logWeekInput'),
    logMetricsInputs: document.getElementById('logMetricsInputs'),
    logNoteInput: document.getElementById('logNoteInput'),
    productImportModalBackdrop: document.getElementById('productImportModalBackdrop'),
    closeProductImportBtn: document.getElementById('closeProductImportBtn'),
    cancelProductImportBtn: document.getElementById('cancelProductImportBtn'),
    uploadProductCsvBtn: document.getElementById('uploadProductCsvBtn'),
    productCsvFileInput: document.getElementById('productCsvFileInput'),
    downloadProductTplBtn: document.getElementById('downloadProductTplBtn'),
    productTablePasteInput: document.getElementById('productTablePasteInput'),
    confirmProductImportBtn: document.getElementById('confirmProductImportBtn'),
    viewSwitcher: document.getElementById('viewSwitcher'),
    searchInput: document.getElementById('searchInput'),
    searchClearBtn: document.getElementById('searchClearBtn'),
    priorityFilters: document.getElementById('priorityFilters'),
    tagFilters: document.getElementById('tagFilters'),
    wipLimitInput: document.getElementById('wipLimitInput'),
    syncStatus: document.getElementById('syncStatus'),

    newTaskBtn: document.getElementById('newTaskBtn'),
    newsBtn: document.getElementById('newsBtn'),
    newsUnreadBadge: document.getElementById('newsUnreadBadge'),
    reviewBtn: document.getElementById('reviewBtn'),
    archiveBtn: document.getElementById('archiveBtn'),
    undoBtn: document.getElementById('undoBtn'),
    cloudSyncBtn: document.getElementById('cloudSyncBtn'),
    fileSyncBtn: document.getElementById('fileSyncBtn'),
    exportBtn: document.getElementById('exportBtn'),
    importBtn: document.getElementById('importBtn'),
    importFileInput: document.getElementById('importFileInput'),
    themeToggleBtn: document.getElementById('themeToggleBtn'),
    themeIcon: document.getElementById('themeIcon'),
    shortcutsBtn: document.getElementById('shortcutsBtn'),

    // Focus bar & Zen mode
    focusBar: document.getElementById('focusBar'),
    focusModeBadge: document.getElementById('focusModeBadge'),
    focusTaskName: document.getElementById('focusTaskName'),
    focusDurationSelect: document.getElementById('focusDurationSelect'),
    focusClock: document.getElementById('focusClock'),
    focusToggleBtn: document.getElementById('focusToggleBtn'),
    focusResetBtn: document.getElementById('focusResetBtn'),
    zenModeBtn: document.getElementById('zenModeBtn'),
    zenOverlay: document.getElementById('zenOverlay'),
    zenModeLabel: document.getElementById('zenModeLabel'),
    exitZenBtn: document.getElementById('exitZenBtn'),
    zenTaskTitle: document.getElementById('zenTaskTitle'),
    zenTaskDesc: document.getElementById('zenTaskDesc'),
    zenClock: document.getElementById('zenClock'),
    zenToggleBtn: document.getElementById('zenToggleBtn'),
    zenSwitchBreakBtn: document.getElementById('zenSwitchBreakBtn'),
    zenCompleteTaskBtn: document.getElementById('zenCompleteTaskBtn'),
    zenSubtasks: document.getElementById('zenSubtasks'),

    // Task modal
    taskModalBackdrop: document.getElementById('taskModalBackdrop'),
    modalTitle: document.getElementById('modalTitle'),
    closeTaskModalBtn: document.getElementById('closeTaskModalBtn'),
    cancelTaskBtn: document.getElementById('cancelTaskBtn'),
    deleteTaskBtn: document.getElementById('deleteTaskBtn'),
    taskForm: document.getElementById('taskForm'),
    taskIdInput: document.getElementById('taskIdInput'),
    taskTitleInput: document.getElementById('taskTitleInput'),
    taskMitInput: document.getElementById('taskMitInput'),
    taskColumnInput: document.getElementById('taskColumnInput'),
    taskPriorityInput: document.getElementById('taskPriorityInput'),
    taskDueInput: document.getElementById('taskDueInput'),
    taskRecurrenceInput: document.getElementById('taskRecurrenceInput'),
    taskEstPomoInput: document.getElementById('taskEstPomoInput'),
    taskTagsInput: document.getElementById('taskTagsInput'),
    taskDescInput: document.getElementById('taskDescInput'),
    subtasksList: document.getElementById('subtasksList'),
    newSubtaskInput: document.getElementById('newSubtaskInput'),
    addSubtaskBtn: document.getElementById('addSubtaskBtn'),

    // Review modal
    reviewModalBackdrop: document.getElementById('reviewModalBackdrop'),
    closeReviewBtn: document.getElementById('closeReviewBtn'),
    reviewSummary: document.getElementById('reviewSummary'),
    reportScopeTabs: document.getElementById('reportScopeTabs'),
    reportAllBoardsCheck: document.getElementById('reportAllBoardsCheck'),
    reportOutput: document.getElementById('reportOutput'),
    rolloverBtn: document.getElementById('rolloverBtn'),
    copyReportBtn: document.getElementById('copyReportBtn'),

    // Archive modal
    archiveModalBackdrop: document.getElementById('archiveModalBackdrop'),
    closeArchiveBtn: document.getElementById('closeArchiveBtn'),
    archiveSearchInput: document.getElementById('archiveSearchInput'),
    copyYearArchiveBtn: document.getElementById('copyYearArchiveBtn'),
    archiveList: document.getElementById('archiveList'),

    // Cloud sync modal
    syncModalBackdrop: document.getElementById('syncModalBackdrop'),
    closeSyncBtn: document.getElementById('closeSyncBtn'),
    closeSyncFooterBtn: document.getElementById('closeSyncFooterBtn'),
    cloudSyncBanner: document.getElementById('cloudSyncBanner'),
    gistTokenInput: document.getElementById('gistTokenInput'),
    gistIdInput: document.getElementById('gistIdInput'),
    saveCloudSyncBtn: document.getElementById('saveCloudSyncBtn'),
    pullCloudBtn: document.getElementById('pullCloudBtn'),
    pushCloudBtn: document.getElementById('pushCloudBtn'),
    pairingCodeInput: document.getElementById('pairingCodeInput'),
    applyPairingBtn: document.getElementById('applyPairingBtn'),
    copyPairingBtn: document.getElementById('copyPairingBtn'),
    disconnectCloudBtn: document.getElementById('disconnectCloudBtn'),

    // News drawer
    newsDrawerBackdrop: document.getElementById('newsDrawerBackdrop'),
    newsDrawer: document.querySelector('#newsDrawerBackdrop .drawer'),
    newsSourceStatus: document.getElementById('newsSourceStatus'),
    newsWideBtn: document.getElementById('newsWideBtn'),
    newsRefreshBtn: document.getElementById('newsRefreshBtn'),
    newsConfigToggleBtn: document.getElementById('newsConfigToggleBtn'),
    closeNewsBtn: document.getElementById('closeNewsBtn'),
    newsConfigPanel: document.getElementById('newsConfigPanel'),
    newsFeedUrlInput: document.getElementById('newsFeedUrlInput'),
    saveNewsUrlBtn: document.getElementById('saveNewsUrlBtn'),
    copyPushCurlBtn: document.getElementById('copyPushCurlBtn'),
    newsPushSnippet: document.getElementById('newsPushSnippet'),
    manualNewsTitleInput: document.getElementById('manualNewsTitleInput'),
    manualNewsUrlInput: document.getElementById('manualNewsUrlInput'),
    addManualNewsBtn: document.getElementById('addManualNewsBtn'),
    newsFilterTabs: document.getElementById('newsFilterTabs'),
    markAllReadBtn: document.getElementById('markAllReadBtn'),
    readTodayNewsBtn: document.getElementById('readTodayNewsBtn'),
    newsPlayerNextBtn: document.getElementById('newsPlayerNextBtn'),
    newsPlayerStopBtn: document.getElementById('newsPlayerStopBtn'),
    newsVoiceSelect: document.getElementById('newsVoiceSelect'),
    newsReadRateSelect: document.getElementById('newsReadRateSelect'),
    newsPlayerStatus: document.getElementById('newsPlayerStatus'),
    newsList: document.getElementById('newsList'),

    // Shortcuts modal
    shortcutsModalBackdrop: document.getElementById('shortcutsModalBackdrop'),
    closeShortcutsBtn: document.getElementById('closeShortcutsBtn'),

    toast: document.getElementById('toast')
  };

  function updateUndoBtn() {
    els.undoBtn.disabled = undoStack.length === 0;
  }

  let toastTimer = null;
  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2600);
  }

  async function copyText(text, successMsg) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      showToast(successMsg);
    } catch {
      showToast('复制失败，请手动复制');
    }
  }

  async function copyRichText(plainText, htmlText, successMsg) {
    try {
      if (navigator.clipboard && navigator.clipboard.write && typeof ClipboardItem !== 'undefined') {
        const item = new ClipboardItem({
          'text/plain': new Blob([plainText], { type: 'text/plain' }),
          'text/html': new Blob([htmlText], { type: 'text/html' })
        });
        await navigator.clipboard.write([item]);
        showToast(successMsg);
        return;
      }
    } catch {
      // Fall back to plain text copy
    }
    await copyText(plainText, successMsg);
  }

  // Theme
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    els.themeIcon.innerHTML =
      state.theme === 'dark'
        ? '<circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line>'
        : '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>';
  }

  function toggleTheme() {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    saveState();
    applyTheme();
  }

  function renderDate() {
    const now = new Date();
    const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    els.todayDate.textContent = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 · ${weekdays[now.getDay()]}`;
  }

  // Multi-board Tabs
  function renderBoardTabs() {
    els.boardTabs.innerHTML = '';
    state.boards.forEach(b => {
      const btn = document.createElement('button');
      btn.className = `board-tab ${b.id === state.activeBoardId ? 'active' : ''}`;
      btn.textContent = b.name;
      btn.onclick = () => {
        state.activeBoardId = b.id;
        ui.tag = 'all';
        saveState();
        render();
      };

      if (state.boards.length > 1) {
        const del = document.createElement('span');
        del.className = 'board-tab-del';
        del.innerHTML = '&times;';
        del.title = `删除看板「${b.name}」`;
        del.onclick = e => {
          e.stopPropagation();
          const count = state.tasks.filter(t => t.boardId === b.id).length;
          if (confirm(`确定删除看板「${b.name}」吗？${count ? `（其中 ${count} 条任务也会被删除）` : ''}`)) {
            pushUndoSnapshot();
            state.boards = state.boards.filter(item => item.id !== b.id);
            state.tasks = state.tasks.filter(t => t.boardId !== b.id);
            if (state.activeBoardId === b.id) state.activeBoardId = state.boards[0].id;
            saveState();
            render();
            showToast(`已删除看板「${b.name}」`);
          }
        };
        btn.appendChild(del);
      }

      els.boardTabs.appendChild(btn);
    });

    const addBtn = document.createElement('button');
    addBtn.className = 'board-tab board-tab-add';
    addBtn.textContent = '+';
    addBtn.title = '新建看板';
    addBtn.onclick = () => {
      const name = prompt('输入新看板名称（如：副业、项目A）：');
      if (!name || !name.trim()) return;
      pushUndoSnapshot();
      const id = createId('b');
      state.boards.push({ id, name: name.trim().slice(0, 12) });
      state.activeBoardId = id;
      saveState();
      render();
      showToast(`已创建看板「${name.trim()}」`);
    };
    els.boardTabs.appendChild(addBtn);
  }

  function currentBoardTasks() {
    return state.tasks.filter(t => t.boardId === state.activeBoardId);
  }

  function boardNameById(id) {
    const b = state.boards.find(x => x.id === id);
    return b ? b.name : '默认';
  }

  // Completed items query (Done + Archive)
  function getAllCompletedTasks(includeAllBoards = true) {
    const doneTasks = state.tasks.filter(t => t.column === 'done');
    const combined = [...doneTasks, ...state.archive];
    const filtered = includeAllBoards ? combined : combined.filter(t => t.boardId === state.activeBoardId);
    return filtered.sort((a, b) => (b.completedAt || b.createdAt || 0) - (a.completedAt || a.createdAt || 0));
  }

  function formatCompletedLine(idx, t, includeBoardPrefix = false) {
    const boardTag = includeBoardPrefix ? `[${boardNameById(t.boardId)}] ` : '';
    const descLines = (t.desc || '')
      .split(/\r?\n/)
      .map(s => s.trim())
      .filter(Boolean);
    if (descLines.length === 0) return `${idx}. ${boardTag}${t.title}`;
    return `${idx}. ${boardTag}${t.title}\n   · ${descLines.join('\n   · ')}`;
  }

  function formatCompletedHtmlItem(idx, t, includeBoardPrefix = false) {
    const boardTag = includeBoardPrefix ? `[${boardNameById(t.boardId)}] ` : '';
    const descLines = (t.desc || '')
      .split(/\r?\n/)
      .map(s => s.trim())
      .filter(Boolean);
    const titleHtml = `<div style="font-size:14px;line-height:1.6;color:#1d1d1f;margin-top:4px;">${idx}. ${escapeHtml(
      boardTag + t.title
    )}</div>`;
    if (descLines.length === 0) return titleHtml;
    const descHtml = `<div style="font-size:12px;line-height:1.5;color:#6e6e73;padding-left:18px;margin-bottom:4px;">${descLines
      .map(line => `· ${escapeHtml(line)}`)
      .join('<br/>')}</div>`;
    return titleHtml + descHtml;
  }

  function getFilteredCompleted(scope = 'year', includeAllBoards = true) {
    const now = new Date();
    const currentYear = now.getFullYear();
    const todayStr = todayISO();
    const weekAgo = new Date();
    weekAgo.setDate(now.getDate() - 6);
    const weekAgoStr = toISODate(weekAgo);

    const completed = getAllCompletedTasks(includeAllBoards).filter(t => {
      const dt = toISODate(t.completedAt || t.createdAt || Date.now());
      if (scope === 'today') return dt === todayStr;
      if (scope === 'week') return dt >= weekAgoStr && dt <= todayStr;
      return dt.startsWith(String(currentYear));
    });
    return { completed, currentYear, todayStr, weekAgoStr };
  }

  function buildCompletedMarkdown(scope = 'year', includeAllBoards = true) {
    const { completed, currentYear, todayStr, weekAgoStr } = getFilteredCompleted(scope, includeAllBoards);

    if (scope === 'today') {
      if (completed.length === 0) return '今日暂无已完成项';
      return completed.map((t, i) => formatCompletedLine(i + 1, t, false)).join('\n');
    }

    const title =
      scope === 'week'
        ? `本周完成汇总 (${weekAgoStr} ~ ${todayStr})`
        : `${currentYear} 年已完成事项汇总 (共 ${completed.length} 项)`;

    const lines = [title, ''];
    if (completed.length === 0) {
      lines.push('暂无已完成记录');
      return lines.join('\n');
    }

    const groups = new Map();
    completed.forEach(t => {
      const dt = toISODate(t.completedAt || t.createdAt || Date.now());
      if (!groups.has(dt)) groups.set(dt, []);
      groups.get(dt).push(t);
    });

    groups.forEach((items, dt) => {
      lines.push(`${dt}`);
      items.forEach((t, i) => {
        lines.push(formatCompletedLine(i + 1, t, includeAllBoards));
      });
      lines.push('');
    });

    return lines.join('\n').trim();
  }

  function buildCompletedHtml(scope = 'year', includeAllBoards = true) {
    const { completed, currentYear, todayStr, weekAgoStr } = getFilteredCompleted(scope, includeAllBoards);

    if (scope === 'today') {
      if (completed.length === 0) return '<div style="font-size:14px;">今日暂无已完成项</div>';
      return `<div>${completed.map((t, i) => formatCompletedHtmlItem(i + 1, t, false)).join('')}</div>`;
    }

    const title =
      scope === 'week'
        ? `本周完成汇总 (${weekAgoStr} ~ ${todayStr})`
        : `${currentYear} 年已完成事项汇总 (共 ${completed.length} 项)`;

    if (completed.length === 0) {
      return `<div style="font-size:14px;"><strong>${escapeHtml(title)}</strong><br/>暂无已完成记录</div>`;
    }

    const groups = new Map();
    completed.forEach(t => {
      const dt = toISODate(t.completedAt || t.createdAt || Date.now());
      if (!groups.has(dt)) groups.set(dt, []);
      groups.get(dt).push(t);
    });

    const parts = [`<div style="font-size:15px;font-weight:700;margin-bottom:8px;">${escapeHtml(title)}</div>`];
    groups.forEach((items, dt) => {
      parts.push(`<div style="font-size:13px;font-weight:600;color:#424245;margin-top:10px;">${escapeHtml(dt)}</div>`);
      items.forEach((t, i) => parts.push(formatCompletedHtmlItem(i + 1, t, includeAllBoards)));
    });
    return `<div>${parts.join('')}</div>`;
  }

  // Stats
  function renderStats() {
    const todayStr = todayISO();
    const doneToday = getAllCompletedTasks(false).filter(
      t => toISODate(t.completedAt || t.createdAt || Date.now()) === todayStr
    ).length;

    const doingCount = currentBoardTasks().filter(t => t.column === 'doing').length;

    els.statDone.textContent = doneToday;
    els.statWip.textContent = `${doingCount}/${state.wipLimit}`;
    els.statWipPill.classList.toggle('wip-over', doingCount > state.wipLimit);
    els.statFocus.textContent = `${state.focusMinutesToday}m`;
    els.wipLimitInput.value = state.wipLimit;
  }

  function renderTagFilters() {
    const tagSet = new Set();
    currentBoardTasks().forEach(t => (t.tags || []).forEach(tag => tagSet.add(tag)));
    const tags = Array.from(tagSet);

    if (ui.tag !== 'all' && !tagSet.has(ui.tag)) ui.tag = 'all';

    els.tagFilters.innerHTML = '';
    if (tags.length === 0) return;

    const allBtn = document.createElement('button');
    allBtn.className = `chip ${ui.tag === 'all' ? 'active' : ''}`;
    allBtn.textContent = '全部标签';
    allBtn.onclick = () => {
      ui.tag = 'all';
      renderWorkspace();
      renderTagFilters();
    };
    els.tagFilters.appendChild(allBtn);

    tags.slice(0, 7).forEach(tag => {
      const btn = document.createElement('button');
      btn.className = `chip ${ui.tag === tag ? 'active' : ''}`;
      btn.textContent = `#${tag}`;
      btn.onclick = () => {
        ui.tag = ui.tag === tag ? 'all' : tag;
        renderWorkspace();
        renderTagFilters();
      };
      els.tagFilters.appendChild(btn);
    });
  }

  function matchesFilter(task) {
    if (ui.priority === 'mit' && !task.mit) return false;
    if (ui.priority !== 'all' && ui.priority !== 'mit' && task.priority !== ui.priority) return false;
    if (ui.tag !== 'all' && !(task.tags || []).includes(ui.tag)) return false;
    if (ui.search) {
      const q = ui.search.toLowerCase();
      const hay = `${task.title} ${task.desc || ''} ${(task.tags || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }

  function formatDue(dueStr, isDone) {
    if (!dueStr) return null;
    const today = todayISO();
    const tomorrow = todayISO(1);
    if (dueStr < today && !isDone) return { text: `逾期 ${dueStr.slice(5)}`, cls: 'due-overdue' };
    if (dueStr === today) return { text: '今天', cls: isDone ? '' : 'due-today' };
    if (dueStr === tomorrow) return { text: '明天', cls: '' };
    return { text: dueStr.slice(5), cls: '' };
  }

  // Sort column helper
  function sortColumnTasks(colId) {
    pushUndoSnapshot();
    const otherTasks = state.tasks.filter(t => !(t.boardId === state.activeBoardId && t.column === colId));
    const colTasks = state.tasks.filter(t => t.boardId === state.activeBoardId && t.column === colId);

    colTasks.sort((a, b) => {
      if (a.mit !== b.mit) return a.mit ? -1 : 1;
      const pa = PRIORITY_ORDER[a.priority] ?? 2;
      const pb = PRIORITY_ORDER[b.priority] ?? 2;
      if (pa !== pb) return pa - pb;
      if (a.due && b.due) return a.due.localeCompare(b.due);
      if (a.due) return -1;
      if (b.due) return 1;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });

    state.tasks = [...colTasks, ...otherTasks];
    saveState();
    render();
    showToast('已按 MIT → 优先级 → 截止日排序');
  }

  // Archive all done tasks in current board
  function archiveDoneTasks() {
    const doneTasks = currentBoardTasks().filter(t => t.column === 'done');
    if (doneTasks.length === 0) return;
    pushUndoSnapshot();
    doneTasks.forEach(t => {
      if (!t.completedAt) t.completedAt = Date.now();
    });
    state.archive.unshift(...doneTasks);
    state.tasks = state.tasks.filter(t => !(t.boardId === state.activeBoardId && t.column === 'done'));
    saveState();
    render();
    showToast(`已归档 ${doneTasks.length} 条已完成任务`);
  }

  function renderWorkspace() {
    els.board.hidden = ui.view !== 'kanban';
    els.okrView.hidden = ui.view !== 'okr';
    els.productsView.hidden = ui.view !== 'products';
    if (ui.view === 'kanban') renderBoard();
    else if (ui.view === 'okr') renderOkrView();
    else renderProductsView();
  }

  // Render Kanban Board
  function renderBoard() {
    els.board.innerHTML = '';
    const boardTasks = currentBoardTasks();

    COLUMNS.forEach(col => {
      const allColTasks = boardTasks.filter(t => t.column === col.id);
      // Keep MIT pinned visually on top while preserving relative order
      const visibleTasks = allColTasks.filter(matchesFilter).sort((a, b) => (b.mit ? 1 : 0) - (a.mit ? 1 : 0));
      const isWipExceeded = col.id === 'doing' && allColTasks.length > state.wipLimit;

      const colEl = document.createElement('section');
      colEl.className = `column ${isWipExceeded ? 'wip-exceeded' : ''}`;
      colEl.dataset.column = col.id;

      const header = document.createElement('div');
      header.className = 'column-header';
      header.innerHTML = `
        <div class="column-title-wrap">
          <span class="col-accent" style="background:${col.color}"></span>
          <h2 class="column-title">${col.title}</h2>
          <span class="column-count">${
            col.id === 'doing' ? `${allColTasks.length}/${state.wipLimit}` : allColTasks.length
          }</span>
        </div>
        <div class="column-actions"></div>
      `;

      const actionsEl = header.querySelector('.column-actions');

      if (col.id === 'done') {
        // Copy this year's completed items (for daily/yearly report)
        const copyYearBtn = document.createElement('button');
        copyYearBtn.className = 'col-action-btn copy-btn';
        copyYearBtn.title = '一键复制今年所有已完成项（含归档，Markdown 格式）';
        copyYearBtn.textContent = '复制今年';
        copyYearBtn.onclick = () => {
          const md = buildCompletedMarkdown('year', true);
          const html = buildCompletedHtml('year', true);
          copyRichText(md, html, '已复制今年所有已完成项！');
        };
        actionsEl.appendChild(copyYearBtn);

        const copyTodayBtn = document.createElement('button');
        copyTodayBtn.className = 'col-action-btn';
        copyTodayBtn.title = '一键复制今日已完成（带序号与小字说明）';
        copyTodayBtn.textContent = '复制今日';
        copyTodayBtn.onclick = () => {
          const md = buildCompletedMarkdown('today', true);
          const html = buildCompletedHtml('today', true);
          copyRichText(md, html, '已复制今日已完成清单！');
        };
        actionsEl.appendChild(copyTodayBtn);

        if (allColTasks.length > 0) {
          const archBtn = document.createElement('button');
          archBtn.className = 'col-action-btn';
          archBtn.title = '将已完成任务移入归档库';
          archBtn.textContent = '归档';
          archBtn.onclick = archiveDoneTasks;
          actionsEl.appendChild(archBtn);
        }
      } else if (allColTasks.length > 1) {
        const sortBtn = document.createElement('button');
        sortBtn.className = 'col-action-btn';
        sortBtn.title = '按 MIT / 优先级 / 截止日一键排序';
        sortBtn.textContent = '⇅';
        sortBtn.onclick = () => sortColumnTasks(col.id);
        actionsEl.appendChild(sortBtn);
      }

      const addColBtn = document.createElement('button');
      addColBtn.className = 'col-action-btn';
      addColBtn.title = '在此列新建任务';
      addColBtn.textContent = '+';
      addColBtn.onclick = () => openTaskModal(null, col.id);
      actionsEl.appendChild(addColBtn);

      colEl.appendChild(header);

      // Quick add
      const quickAdd = document.createElement('div');
      quickAdd.className = 'quick-add';
      const quickInput = document.createElement('input');
      quickInput.type = 'text';
      quickInput.className = 'quick-add-input';
      quickInput.placeholder = col.placeholder;
      quickInput.addEventListener('keydown', e => {
        if (e.key === 'Enter' && quickInput.value.trim()) {
          addQuickTask(quickInput.value.trim(), col.id);
          quickInput.value = '';
        }
      });
      quickAdd.appendChild(quickInput);
      colEl.appendChild(quickAdd);

      // Body
      const body = document.createElement('div');
      body.className = 'column-body';

      if (visibleTasks.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = allColTasks.length === 0 ? '暂无任务，拖拽或快速添加' : '无匹配筛选条件的任务';
        body.appendChild(empty);
      } else {
        visibleTasks.forEach(task => body.appendChild(createCardElement(task)));
      }

      colEl.addEventListener('dragover', e => {
        e.preventDefault();
        colEl.classList.add('drag-over');
      });
      colEl.addEventListener('dragleave', e => {
        if (!colEl.contains(e.relatedTarget)) colEl.classList.remove('drag-over');
      });
      colEl.addEventListener('drop', e => {
        e.preventDefault();
        colEl.classList.remove('drag-over');
        const taskId = e.dataTransfer.getData('text/plain') || ui.draggingId;
        if (!taskId) return;
        moveTask(taskId, col.id);
      });

      colEl.appendChild(body);
      els.board.appendChild(colEl);
    });
  }

  // Monthly OKR View
  function formatNum(v) {
    const n = Number(v) || 0;
    return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)));
  }

  function formatKrGap(kr) {
    const cur = Number(kr.current) || 0;
    const target = Number(kr.target) || 0;
    const unit = kr.unit || '';
    const diff = Number((target - cur).toFixed(2));
    if (diff > 0) return { text: `还差 ${formatNum(diff)}${unit}`, done: false };
    if (diff === 0) return { text: '已达成 ✓', done: true };
    return { text: `超额 +${formatNum(Math.abs(diff))}${unit} ✓`, done: true };
  }

  function calcKrPct(kr) {
    const target = Math.max(1, Number(kr.target) || 100);
    const cur = Math.max(0, Number(kr.current) || 0);
    return Math.min(100, Math.round((cur / target) * 100));
  }

  function calcOkrPct(okr) {
    if (!okr.krs || okr.krs.length === 0) return 0;
    const sum = okr.krs.reduce((acc, kr) => acc + calcKrPct(kr), 0);
    return Math.round(sum / okr.krs.length);
  }

  function formatMonthLabel(monthStr) {
    const [y, m] = monthStr.split('-');
    return `${y}年${Number(m)}月`;
  }

  function currentMonthOkrs() {
    return (state.okrs || []).filter(o => o.boardId === state.activeBoardId && o.month === ui.okrMonth);
  }

  function renderOkrView() {
    els.okrMonthTitle.textContent = formatMonthLabel(ui.okrMonth);
    const list = currentMonthOkrs().filter(o => {
      if (!ui.search) return true;
      const q = ui.search.toLowerCase();
      const hay = `${o.title} ${o.note || ''} ${(o.krs || []).map(k => k.title).join(' ')}`.toLowerCase();
      return hay.includes(q);
    });

    const totalKrs = list.reduce((acc, o) => acc + (o.krs ? o.krs.length : 0), 0);
    const overallPct =
      list.length === 0 ? 0 : Math.round(list.reduce((acc, o) => acc + calcOkrPct(o), 0) / list.length);

    els.okrOverallPct.textContent = `${overallPct}%`;
    els.okrOverallBar.style.width = `${overallPct}%`;
    els.okrCountBadge.textContent = `${list.length} O · ${totalKrs} KR`;

    els.okrGrid.innerHTML = '';
    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'okr-empty';
      empty.innerHTML = `
        <div>${formatMonthLabel(ui.okrMonth)}「${escapeHtml(boardNameById(state.activeBoardId))}」还没有设定月度 OKR</div>
      `;
      const btn = document.createElement('button');
      btn.className = 'btn btn-primary';
      btn.textContent = '+ 新增本月第一个目标 (O)';
      btn.onclick = () => openOkrModal(null);
      empty.appendChild(btn);
      els.okrGrid.appendChild(empty);
      return;
    }

    list.forEach((okr, idx) => {
      const pct = calcOkrPct(okr);
      const card = document.createElement('article');
      card.className = `okr-card ${okr.weight || 'p1'}`;

      const head = document.createElement('div');
      head.className = 'okr-card-head';
      head.innerHTML = `
        <div class="okr-card-title-wrap">
          <span class="okr-o-badge">O${idx + 1}</span>
          <h3 class="okr-card-title">${escapeHtml(okr.title)}</h3>
        </div>
      `;
      const editBtn = document.createElement('button');
      editBtn.className = 'btn btn-ghost btn-sm';
      editBtn.textContent = '编辑';
      editBtn.onclick = () => openOkrModal(okr);
      head.appendChild(editBtn);
      card.appendChild(head);

      if (okr.note) {
        const noteEl = document.createElement('div');
        noteEl.className = 'okr-card-note';
        noteEl.textContent = okr.note;
        card.appendChild(noteEl);
      }

      const prog = document.createElement('div');
      prog.className = 'okr-card-progress';
      prog.innerHTML = `
        <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
        <span>${pct}%</span>
      `;
      card.appendChild(prog);

      const krList = document.createElement('div');
      krList.className = 'okr-kr-list';

      (okr.krs || []).forEach((kr, kIdx) => {
        const krPct = calcKrPct(kr);
        const step = kr.target >= 50 && kr.unit === '%' ? 10 : 1;

        const row = document.createElement('div');
        row.className = 'okr-kr-row';

        const top = document.createElement('div');
        top.className = 'okr-kr-top';
        const titleEl = document.createElement('div');
        titleEl.className = 'okr-kr-title';
        titleEl.textContent = `KR${kIdx + 1} · ${kr.title}`;

        const toTaskBtn = document.createElement('button');
        toTaskBtn.className = 'col-action-btn copy-btn';
        toTaskBtn.textContent = '+ 转任务';
        toTaskBtn.title = '一键拆解到「今日聚焦」执行';
        toTaskBtn.onclick = () => {
          pushUndoSnapshot();
          state.tasks.unshift({
            id: createId(),
            boardId: state.activeBoardId,
            title: kr.title,
            desc: `关联月度 OKR（${formatMonthLabel(okr.month)}）：${okr.title}`,
            column: 'today',
            priority: okr.weight || 'p1',
            mit: false,
            due: todayISO(),
            recurrence: 'none',
            tags: ['OKR'],
            subtasks: [],
            pomodoros: 0,
            estPomodoros: 0,
            deferredDate: '',
            createdAt: Date.now(),
            completedAt: null
          });
          saveState();
          renderStats();
          showToast('已拆解到「今日聚焦」');
        };

        top.appendChild(titleEl);
        top.appendChild(toTaskBtn);
        row.appendChild(top);

        // Current vs Target vs Gap strip
        const unit = kr.unit || '';
        const gapInfo = formatKrGap(kr);
        const metrics = document.createElement('div');
        metrics.className = 'okr-kr-metrics';
        metrics.innerHTML = `
          <span class="okr-metric-chip">当前 <strong class="kr-cur-val">${formatNum(kr.current)}${escapeHtml(unit)}</strong></span>
          <span class="okr-metric-chip">目标 <strong>${formatNum(kr.target)}${escapeHtml(unit)}</strong></span>
          <span class="okr-gap-badge ${gapInfo.done ? 'done' : ''}">${escapeHtml(gapInfo.text)}</span>
        `;
        row.appendChild(metrics);

        const controls = document.createElement('div');
        controls.className = 'okr-kr-controls';

        const minusBtn = document.createElement('button');
        minusBtn.className = 'okr-step-btn';
        minusBtn.textContent = '−';
        minusBtn.onclick = () => {
          kr.current = Math.max(0, Number(((Number(kr.current) || 0) - step).toFixed(2)));
          saveState();
          renderOkrView();
        };

        const curInput = document.createElement('input');
        curInput.type = 'number';
        curInput.step = 'any';
        curInput.className = 'okr-kr-cur-input';
        curInput.title = '直接输入当前最新数据';
        curInput.value = formatNum(kr.current);
        curInput.onchange = () => {
          kr.current = Math.max(0, Number(curInput.value) || 0);
          saveState();
          renderOkrView();
        };

        const plusBtn = document.createElement('button');
        plusBtn.className = 'okr-step-btn';
        plusBtn.textContent = '+';
        plusBtn.onclick = () => {
          kr.current = Number(((Number(kr.current) || 0) + step).toFixed(2));
          saveState();
          renderOkrView();
        };

        const range = document.createElement('input');
        range.type = 'range';
        range.className = 'okr-kr-range';
        range.min = 0;
        range.max = kr.target;
        range.step = kr.target >= 50 && kr.unit === '%' ? 5 : kr.target >= 100 ? Math.max(1, Math.round(kr.target / 100)) : 1;
        range.value = Math.min(kr.target, kr.current);
        range.oninput = () => {
          kr.current = Number(range.value);
          curInput.value = formatNum(kr.current);
          const curValEl = metrics.querySelector('.kr-cur-val');
          if (curValEl) curValEl.textContent = `${formatNum(kr.current)}${unit}`;
          const g = formatKrGap(kr);
          const gapEl = metrics.querySelector('.okr-gap-badge');
          if (gapEl) {
            gapEl.textContent = g.text;
            gapEl.classList.toggle('done', g.done);
          }
          pctEl.textContent = `${calcKrPct(kr)}%`;
        };
        range.onchange = () => {
          saveState();
          renderOkrView();
        };

        const pctEl = document.createElement('span');
        pctEl.className = 'okr-kr-pct';
        pctEl.textContent = `${krPct}%`;

        controls.appendChild(minusBtn);
        controls.appendChild(curInput);
        controls.appendChild(plusBtn);
        controls.appendChild(range);
        controls.appendChild(pctEl);
        row.appendChild(controls);

        krList.appendChild(row);
      });

      card.appendChild(krList);
      els.okrGrid.appendChild(card);
    });
  }

  function renderOkrKrsEditor() {
    els.okrKrsEditor.innerHTML = '';
    ui.editingKrs.forEach((kr, idx) => {
      const row = document.createElement('div');
      row.className = 'okr-kr-edit-row';

      const titleIn = document.createElement('input');
      titleIn.type = 'text';
      titleIn.value = kr.title;
      titleIn.placeholder = 'KR 描述';
      titleIn.oninput = () => (ui.editingKrs[idx].title = titleIn.value);

      const currentIn = document.createElement('input');
      currentIn.type = 'number';
      currentIn.step = 'any';
      currentIn.value = formatNum(kr.current);
      currentIn.title = '当前数据';
      currentIn.oninput = () => (ui.editingKrs[idx].current = Math.max(0, Number(currentIn.value) || 0));

      const targetIn = document.createElement('input');
      targetIn.type = 'number';
      targetIn.step = 'any';
      targetIn.min = 0.01;
      targetIn.value = formatNum(kr.target);
      targetIn.title = '目标值';
      targetIn.oninput = () => (ui.editingKrs[idx].target = Math.max(0.01, Number(targetIn.value) || 1));

      const unitIn = document.createElement('input');
      unitIn.type = 'text';
      unitIn.value = kr.unit || '%';
      unitIn.oninput = () => (ui.editingKrs[idx].unit = unitIn.value.trim());

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'subtask-del';
      delBtn.innerHTML = '&times;';
      delBtn.onclick = () => {
        ui.editingKrs.splice(idx, 1);
        renderOkrKrsEditor();
      };

      row.appendChild(titleIn);
      row.appendChild(currentIn);
      row.appendChild(targetIn);
      row.appendChild(unitIn);
      row.appendChild(delBtn);
      els.okrKrsEditor.appendChild(row);
    });
  }

  function addKrFromInput() {
    const title = els.newKrTitleInput.value.trim();
    if (!title) return;
    const current = Math.max(0, Number(els.newKrCurrentInput.value) || 0);
    const target = Math.max(0.01, Number(els.newKrTargetInput.value) || 100);
    const unit = els.newKrUnitInput.value.trim() || '%';
    ui.editingKrs.push({ id: createId('kr'), title, current, target, unit });
    els.newKrTitleInput.value = '';
    els.newKrCurrentInput.value = 0;
    renderOkrKrsEditor();
    els.newKrTitleInput.focus();
  }

  function openOkrModal(okr = null) {
    if (okr) {
      els.okrModalTitle.textContent = '编辑月度目标 (O)';
      els.okrIdInput.value = okr.id;
      els.okrMonthInput.value = okr.month || ui.okrMonth;
      els.okrWeightInput.value = okr.weight || 'p1';
      els.okrTitleInput.value = okr.title;
      els.okrNoteInput.value = okr.note || '';
      els.deleteOkrBtn.hidden = false;
      ui.editingKrs = (okr.krs || []).map(k => ({ ...k }));
    } else {
      els.okrModalTitle.textContent = '新增月度目标 (O)';
      els.okrIdInput.value = '';
      els.okrMonthInput.value = ui.okrMonth;
      els.okrWeightInput.value = 'p1';
      els.okrTitleInput.value = '';
      els.okrNoteInput.value = '';
      els.deleteOkrBtn.hidden = true;
      ui.editingKrs = [];
    }
    els.newKrTitleInput.value = '';
    els.newKrCurrentInput.value = 0;
    els.newKrTargetInput.value = 100;
    els.newKrUnitInput.value = '%';
    renderOkrKrsEditor();
    els.okrModalBackdrop.hidden = false;
    setTimeout(() => els.okrTitleInput.focus(), 30);
  }

  function closeOkrModal() {
    els.okrModalBackdrop.hidden = true;
  }

  els.okrPrevMonthBtn.addEventListener('click', () => {
    ui.okrMonth = shiftMonthISO(ui.okrMonth, -1);
    renderOkrView();
  });
  els.okrNextMonthBtn.addEventListener('click', () => {
    ui.okrMonth = shiftMonthISO(ui.okrMonth, 1);
    renderOkrView();
  });
  els.okrThisMonthBtn.addEventListener('click', () => {
    ui.okrMonth = currentMonthISO();
    renderOkrView();
  });
  els.newOkrBtn.addEventListener('click', () => openOkrModal(null));
  els.closeOkrModalBtn.addEventListener('click', closeOkrModal);
  els.cancelOkrBtn.addEventListener('click', closeOkrModal);
  els.okrModalBackdrop.addEventListener('click', e => {
    if (e.target === els.okrModalBackdrop) closeOkrModal();
  });

  els.addKrBtn.addEventListener('click', addKrFromInput);
  els.newKrTitleInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addKrFromInput();
    }
  });

  els.okrForm.addEventListener('submit', e => {
    e.preventDefault();
    const title = els.okrTitleInput.value.trim();
    if (!title) return;
    if (els.newKrTitleInput.value.trim()) addKrFromInput();

    pushUndoSnapshot();
    const id = els.okrIdInput.value;
    const cleanKrs = ui.editingKrs
      .map(k => ({
        id: k.id || createId('kr'),
        title: String(k.title || '').trim(),
        current: Math.max(0, Number(k.current) || 0),
        target: Math.max(1, Number(k.target) || 100),
        unit: String(k.unit || '%').trim()
      }))
      .filter(k => k.title);

    const payload = {
      month: els.okrMonthInput.value || ui.okrMonth,
      weight: els.okrWeightInput.value || 'p1',
      title,
      note: els.okrNoteInput.value.trim(),
      krs: cleanKrs
    };

    if (id) {
      const existing = state.okrs.find(o => o.id === id);
      if (existing) Object.assign(existing, payload);
      showToast('月度目标已更新');
    } else {
      state.okrs.push({
        id: createId('okr'),
        boardId: state.activeBoardId,
        ...payload,
        createdAt: Date.now()
      });
      showToast('已新增月度目标');
    }

    ui.okrMonth = payload.month;
    saveState();
    closeOkrModal();
    renderOkrView();
  });

  els.deleteOkrBtn.addEventListener('click', () => {
    const id = els.okrIdInput.value;
    if (!id) return;
    if (confirm('确定删除这个月度目标及全部 KR 吗？（可用 Cmd/Ctrl+Z 撤销）')) {
      pushUndoSnapshot();
      state.okrs = state.okrs.filter(o => o.id !== id);
      saveState();
      closeOkrModal();
      renderOkrView();
      showToast('月度目标已删除');
    }
  });

  els.copyOkrBtn.addEventListener('click', () => {
    const list = currentMonthOkrs();
    if (list.length === 0) {
      showToast('本月暂无 OKR 可复制');
      return;
    }
    const label = `${formatMonthLabel(ui.okrMonth)} ${boardNameById(state.activeBoardId)} OKR`;
    const plainLines = [label, ''];
    const htmlParts = [`<div style="font-size:15px;font-weight:700;margin-bottom:8px;">${escapeHtml(label)}</div>`];

    list.forEach((okr, i) => {
      const pct = calcOkrPct(okr);
      plainLines.push(`O${i + 1}. ${okr.title}（达成率 ${pct}%）`);
      htmlParts.push(
        `<div style="font-size:14px;font-weight:600;color:#1d1d1f;margin-top:6px;">O${i + 1}. ${escapeHtml(
          okr.title
        )}（达成率 ${pct}%）</div>`
      );
      (okr.krs || []).forEach((kr, j) => {
        const kPct = calcKrPct(kr);
        const gap = formatKrGap(kr);
        const unit = kr.unit || '';
        const line = `KR${j + 1}：${kr.title}（当前 ${formatNum(kr.current)}${unit} / 目标 ${formatNum(
          kr.target
        )}${unit} · ${gap.text} · ${kPct}%）`;
        plainLines.push(`   · ${line}`);
        htmlParts.push(
          `<div style="font-size:12px;color:#6e6e73;padding-left:18px;line-height:1.6;">· ${escapeHtml(line)}</div>`
        );
      });
    });

    copyRichText(plainLines.join('\n'), `<div>${htmlParts.join('')}</div>`, '已复制本月 OKR 进度！');
  });

  // Product Watchlist View (产品关注)
  const PRODUCT_STATUS_LABELS = {
    optimizing: '🔥 重点优化',
    watching: '👀 观察中',
    achieved: '✅ 已达标'
  };

  const PRODUCT_TYPE_LABELS = {
    spot: '📦 现货',
    custom: '🛠 定制'
  };

  const STANDARD_METRIC_ORDER = [
    '展现量',
    '点击量',
    '点击率',
    '广告消耗',
    '询盘量',
    '询盘成本',
    '线索数',
    '单次点击成本'
  ];

  function sortProductMetrics(metrics) {
    return [...(metrics || [])].sort((a, b) => {
      const ia = STANDARD_METRIC_ORDER.indexOf(a.name);
      const ib = STANDARD_METRIC_ORDER.indexOf(b.name);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return 0;
    });
  }

  function currentBoardProducts() {
    return (state.products || []).filter(p => p.boardId === state.activeBoardId);
  }

  function reorderProduct(draggedId, targetId) {
    if (!draggedId || !targetId || draggedId === targetId) return;
    const fromIdx = state.products.findIndex(p => p.id === draggedId);
    const toIdx = state.products.findIndex(p => p.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    pushUndoSnapshot();
    const [moved] = state.products.splice(fromIdx, 1);
    const insertIdx = state.products.findIndex(p => p.id === targetId);
    state.products.splice(insertIdx, 0, moved);
    saveState();
    renderProductsView();
  }

  function shiftProductOrder(prodId, delta) {
    const boardProds = currentBoardProducts();
    const pos = boardProds.findIndex(p => p.id === prodId);
    const swapPos = pos + delta;
    if (pos === -1 || swapPos < 0 || swapPos >= boardProds.length) return;
    const idA = boardProds[pos].id;
    const idB = boardProds[swapPos].id;
    const idxA = state.products.findIndex(p => p.id === idA);
    const idxB = state.products.findIndex(p => p.id === idB);
    if (idxA === -1 || idxB === -1) return;
    pushUndoSnapshot();
    const tmp = state.products[idxA];
    state.products[idxA] = state.products[idxB];
    state.products[idxB] = tmp;
    saveState();
    renderProductsView();
  }

  function renderProductsView() {
    const all = currentBoardProducts();
    const list = all.filter(p => {
      if (ui.productStatus === 'spot' || ui.productStatus === 'custom') {
        if (p.productType !== ui.productStatus) return false;
      } else if (ui.productStatus !== 'all' && p.status !== ui.productStatus) {
        return false;
      }
      if (ui.search) {
        const q = ui.search.toLowerCase();
        const typeLabel = PRODUCT_TYPE_LABELS[p.productType] || '';
        const hay = `${p.name} ${p.channel || ''} ${typeLabel} ${p.focus || ''} ${(p.metrics || [])
          .map(m => m.name)
          .join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    els.productCountBadge.textContent = `${list.length} 款产品`;
    els.productsGrid.innerHTML = '';

    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'okr-empty';
      empty.innerHTML = `<div>「${escapeHtml(boardNameById(state.activeBoardId))}」还没有登记关注优化的产品</div>`;
      const btn = document.createElement('button');
      btn.className = 'btn btn-primary';
      btn.textContent = '+ 新增第一款关注产品';
      btn.onclick = () => openProductModal(null);
      empty.appendChild(btn);
      els.productsGrid.appendChild(empty);
      return;
    }

    let draggingProdId = null;

    list.forEach((prod, listIdx) => {
      const card = document.createElement('article');
      card.className = `prod-card status-${prod.status || 'optimizing'}`;
      card.draggable = true;
      card.dataset.prodId = prod.id;

      card.addEventListener('dragstart', e => {
        draggingProdId = prod.id;
        card.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', prod.id);
      });
      card.addEventListener('dragend', () => {
        draggingProdId = null;
        card.classList.remove('dragging');
        els.productsGrid.querySelectorAll('.prod-card.drag-over').forEach(el => el.classList.remove('drag-over'));
      });
      card.addEventListener('dragover', e => {
        if (!draggingProdId || draggingProdId === prod.id) return;
        e.preventDefault();
        card.classList.add('drag-over');
      });
      card.addEventListener('dragleave', e => {
        if (!card.contains(e.relatedTarget)) card.classList.remove('drag-over');
      });
      card.addEventListener('drop', e => {
        e.preventDefault();
        card.classList.remove('drag-over');
        const fromId = draggingProdId || e.dataTransfer.getData('text/plain');
        if (fromId && fromId !== prod.id) reorderProduct(fromId, prod.id);
      });

      const head = document.createElement('div');
      head.className = 'okr-card-head';
      head.innerHTML = `
        <div style="min-width:0">
          <h3 class="okr-card-title">${escapeHtml(prod.name)}</h3>
          <div class="prod-badges">
            ${
              prod.productType && PRODUCT_TYPE_LABELS[prod.productType]
                ? `<span class="badge type-${prod.productType}">${PRODUCT_TYPE_LABELS[prod.productType]}</span>`
                : ''
            }
            <span class="badge ${
              prod.status === 'optimizing' ? 'p0' : prod.status === 'achieved' ? 'recur' : 'p2'
            }">${PRODUCT_STATUS_LABELS[prod.status] || '🔥 重点优化'}</span>
            ${prod.channel ? `<span class="badge">${escapeHtml(prod.channel)}</span>` : ''}
          </div>
        </div>
      `;

      const headBtns = document.createElement('div');
      headBtns.className = 'okr-topbar-actions';

      const logBtn = document.createElement('button');
      logBtn.className = 'btn btn-primary btn-sm';
      logBtn.textContent = '+ 记录数据';
      logBtn.onclick = () => openProductLogModal(prod);

      const toTaskBtn = document.createElement('button');
      toTaskBtn.className = 'btn btn-ghost btn-sm';
      toTaskBtn.textContent = '+ 转任务';
      toTaskBtn.title = '一键生成优化任务到「今日聚焦」';
      toTaskBtn.onclick = () => {
        pushUndoSnapshot();
        state.tasks.unshift({
          id: createId(),
          boardId: state.activeBoardId,
          title: `优化产品：${prod.name}`,
          desc: [prod.channel ? `渠道：${prod.channel}` : '', prod.focus ? `优化方向：${prod.focus}` : '']
            .filter(Boolean)
            .join('\n'),
          column: 'today',
          priority: prod.status === 'optimizing' ? 'p0' : 'p1',
          mit: false,
          due: todayISO(),
          recurrence: 'none',
          tags: ['产品优化'],
          subtasks: [],
          pomodoros: 0,
          estPomodoros: 0,
          deferredDate: '',
          createdAt: Date.now(),
          completedAt: null
        });
        saveState();
        renderStats();
        showToast('已生成优化任务到「今日聚焦」');
      };

      const upBtn = document.createElement('button');
      upBtn.className = 'icon-btn';
      upBtn.style.width = '26px';
      upBtn.style.height = '26px';
      upBtn.style.fontSize = '12px';
      upBtn.textContent = '↑';
      upBtn.title = '前移一位';
      upBtn.disabled = listIdx === 0;
      upBtn.onclick = () => shiftProductOrder(prod.id, -1);

      const downBtn = document.createElement('button');
      downBtn.className = 'icon-btn';
      downBtn.style.width = '26px';
      downBtn.style.height = '26px';
      downBtn.style.fontSize = '12px';
      downBtn.textContent = '↓';
      downBtn.title = '后移一位';
      downBtn.disabled = listIdx === list.length - 1;
      downBtn.onclick = () => shiftProductOrder(prod.id, 1);

      const editBtn = document.createElement('button');
      editBtn.className = 'btn btn-ghost btn-sm';
      editBtn.textContent = '编辑';
      editBtn.onclick = () => openProductModal(prod);

      headBtns.appendChild(upBtn);
      headBtns.appendChild(downBtn);
      headBtns.appendChild(logBtn);
      headBtns.appendChild(toTaskBtn);
      headBtns.appendChild(editBtn);
      head.appendChild(headBtns);
      card.appendChild(head);

      if (prod.focus) {
        const focusEl = document.createElement('div');
        focusEl.className = 'okr-card-note';
        focusEl.textContent = prod.focus;
        card.appendChild(focusEl);
      }

      // Metrics tiles (always in uniform standard order)
      const orderedMetrics = sortProductMetrics(prod.metrics);
      if (orderedMetrics.length > 0) {
        const grid = document.createElement('div');
        grid.className = 'prod-metrics-grid';
        orderedMetrics.forEach(m => {
          const pct = calcKrPct(m);
          const gap = formatKrGap(m);
          const unit = m.unit || '';
          const tile = document.createElement('div');
          tile.className = 'prod-metric-tile';
          tile.innerHTML = `
            <div class="prod-metric-name">${escapeHtml(m.name)}</div>
            <div class="prod-metric-vals">
              <span class="prod-metric-cur">${formatNum(m.current)}${escapeHtml(unit)}</span>
              <span class="prod-metric-target">目标 ${formatNum(m.target)}${escapeHtml(unit)}</span>
            </div>
            <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
            <span class="okr-gap-badge ${gap.done ? 'done' : ''}" style="align-self:flex-start">${escapeHtml(
            gap.text
          )}</span>
          `;
          grid.appendChild(tile);
        });
        card.appendChild(grid);
      }

      // Weekly Data Table (by week, newest first, with WoW delta)
      const logs = [...(prod.logs || [])].sort((a, b) =>
        String(b.week || dateToWeekISO(b.date || todayISO())).localeCompare(
          String(a.week || dateToWeekISO(a.date || todayISO()))
        )
      );
      const logsBox = document.createElement('div');
      logsBox.className = 'prod-logs-box';
      logsBox.innerHTML = `<div class="prod-logs-head"><span>周度数据趋势 (共 ${logs.length} 周)</span></div>`;

      if (logs.length === 0) {
        const emptyLog = document.createElement('div');
        emptyLog.className = 'form-hint';
        emptyLog.textContent = '暂无周数据，可点「+ 记录数据」或顶部「📥 表格导入」按周录入。';
        logsBox.appendChild(emptyLog);
      } else {
        const metrics = orderedMetrics;
        const tableWrap = document.createElement('div');
        tableWrap.className = 'prod-weekly-wrap';
        const table = document.createElement('table');
        table.className = 'prod-weekly-table';

        const thead = document.createElement('thead');
        const headRow = document.createElement('tr');
        headRow.innerHTML =
          '<th>周次</th>' +
          metrics.map(m => `<th>${escapeHtml(m.name)}${m.unit ? `(${escapeHtml(m.unit)})` : ''}</th>`).join('') +
          '<th>优化备注</th><th></th>';
        thead.appendChild(headRow);
        table.appendChild(thead);

        const tbody = document.createElement('tbody');
        logs.slice(0, 8).forEach((lg, rowIdx) => {
          const prevLg = logs[rowIdx + 1];
          const wk = lg.week || (lg.date ? dateToWeekISO(lg.date) : currentWeekISO());
          const tr = document.createElement('tr');

          const wkTd = document.createElement('td');
          wkTd.innerHTML = `<strong>${escapeHtml(wk)}</strong>`;
          tr.appendChild(wkTd);

          metrics.forEach(m => {
            const td = document.createElement('td');
            const val = lg.values && lg.values[m.name] !== undefined ? Number(lg.values[m.name]) : null;
            if (val === null || Number.isNaN(val)) {
              td.textContent = '—';
            } else {
              let deltaHtml = '';
              if (prevLg && prevLg.values && prevLg.values[m.name] !== undefined) {
                const prevVal = Number(prevLg.values[m.name]);
                const diff = Number((val - prevVal).toFixed(2));
                if (diff > 0) deltaHtml = `<span class="wow-delta up">↑${formatNum(diff)}</span>`;
                else if (diff < 0) deltaHtml = `<span class="wow-delta down">↓${formatNum(Math.abs(diff))}</span>`;
              }
              td.innerHTML = `${formatNum(val)}${deltaHtml}`;
            }
            tr.appendChild(td);
          });

          const noteTd = document.createElement('td');
          noteTd.className = 'prod-weekly-note-cell';
          noteTd.textContent = lg.note || lg.snapshot || '—';
          tr.appendChild(noteTd);

          const actTd = document.createElement('td');
          const delBtn = document.createElement('button');
          delBtn.className = 'subtask-del';
          delBtn.style.fontSize = '13px';
          delBtn.innerHTML = '&times;';
          delBtn.title = '删除本周记录';
          delBtn.onclick = () => {
            pushUndoSnapshot();
            prod.logs = (prod.logs || []).filter(x => x.id !== lg.id);
            prod.updatedAt = Date.now();
            saveState();
            renderProductsView();
          };
          actTd.appendChild(delBtn);
          tr.appendChild(actTd);

          tbody.appendChild(tr);
        });

        table.appendChild(tbody);
        tableWrap.appendChild(table);
        logsBox.appendChild(tableWrap);
      }

      card.appendChild(logsBox);
      els.productsGrid.appendChild(card);
    });
  }

  function renderProductMetricsEditor() {
    els.productMetricsEditor.innerHTML = '';
    ui.editingMetrics.forEach((m, idx) => {
      const row = document.createElement('div');
      row.className = 'okr-kr-edit-row';

      const nameIn = document.createElement('input');
      nameIn.type = 'text';
      nameIn.value = m.name;
      nameIn.placeholder = '指标名';
      nameIn.oninput = () => (ui.editingMetrics[idx].name = nameIn.value);

      const curIn = document.createElement('input');
      curIn.type = 'number';
      curIn.step = 'any';
      curIn.value = formatNum(m.current);
      curIn.oninput = () => (ui.editingMetrics[idx].current = Math.max(0, Number(curIn.value) || 0));

      const targetIn = document.createElement('input');
      targetIn.type = 'number';
      targetIn.step = 'any';
      targetIn.min = 0.01;
      targetIn.value = formatNum(m.target);
      targetIn.oninput = () => (ui.editingMetrics[idx].target = Math.max(0.01, Number(targetIn.value) || 1));

      const unitIn = document.createElement('input');
      unitIn.type = 'text';
      unitIn.value = m.unit || '';
      unitIn.oninput = () => (ui.editingMetrics[idx].unit = unitIn.value.trim());

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'subtask-del';
      delBtn.innerHTML = '&times;';
      delBtn.onclick = () => {
        ui.editingMetrics.splice(idx, 1);
        renderProductMetricsEditor();
      };

      row.appendChild(nameIn);
      row.appendChild(curIn);
      row.appendChild(targetIn);
      row.appendChild(unitIn);
      row.appendChild(delBtn);
      els.productMetricsEditor.appendChild(row);
    });
  }

  function addMetricFromInput() {
    const name = els.newMetricNameInput.value.trim();
    if (!name) return;
    const current = Math.max(0, Number(els.newMetricCurrentInput.value) || 0);
    const target = Math.max(0.01, Number(els.newMetricTargetInput.value) || 10);
    const unit = els.newMetricUnitInput.value.trim();
    ui.editingMetrics.push({ id: createId('m'), name, current, target, unit });
    els.newMetricNameInput.value = '';
    els.newMetricCurrentInput.value = 0;
    renderProductMetricsEditor();
    els.newMetricNameInput.focus();
  }

  function openProductModal(prod = null) {
    if (prod) {
      els.productModalTitle.textContent = '编辑关注产品';
      els.productIdInput.value = prod.id;
      els.productNameInput.value = prod.name;
      els.productChannelInput.value = prod.channel || '';
      els.productTypeInput.value = prod.productType || '';
      els.productStatusInput.value = prod.status || 'optimizing';
      els.productFocusInput.value = prod.focus || '';
      els.deleteProductBtn.hidden = false;
      ui.editingMetrics = (prod.metrics || []).map(m => ({ ...m }));
    } else {
      els.productModalTitle.textContent = '新增关注产品';
      els.productIdInput.value = '';
      els.productNameInput.value = '';
      els.productChannelInput.value = '';
      els.productTypeInput.value = '';
      els.productStatusInput.value = 'optimizing';
      els.productFocusInput.value = '';
      els.deleteProductBtn.hidden = true;
      ui.editingMetrics = [];
    }
    els.newMetricNameInput.value = '';
    els.newMetricCurrentInput.value = 0;
    els.newMetricTargetInput.value = 10;
    els.newMetricUnitInput.value = '%';
    renderProductMetricsEditor();
    els.productModalBackdrop.hidden = false;
    setTimeout(() => els.productNameInput.focus(), 30);
  }

  function closeProductModal() {
    els.productModalBackdrop.hidden = true;
  }

  function openProductLogModal(prod) {
    els.productLogModalTitle.textContent = `记录周数据 · ${prod.name}`;
    els.logProductIdInput.value = prod.id;
    els.logWeekInput.value = currentWeekISO();
    els.logNoteInput.value = '';

    els.logMetricsInputs.innerHTML = '';
    (prod.metrics || []).forEach(m => {
      const row = document.createElement('div');
      row.className = 'log-metric-row';
      row.innerHTML = `<span>${escapeHtml(m.name)} (目标 ${formatNum(m.target)}${escapeHtml(m.unit || '')})</span>`;
      const inp = document.createElement('input');
      inp.type = 'number';
      inp.step = 'any';
      inp.dataset.metricId = m.id;
      inp.value = formatNum(m.current);
      row.appendChild(inp);
      els.logMetricsInputs.appendChild(row);
    });
    if (!prod.metrics || prod.metrics.length === 0) {
      els.logMetricsInputs.innerHTML = '<div class="form-hint">该产品未设置量化指标，可直接填写下方优化日志。</div>';
    }

    els.productLogModalBackdrop.hidden = false;
    setTimeout(() => els.logNoteInput.focus(), 30);
  }

  function closeProductLogModal() {
    els.productLogModalBackdrop.hidden = true;
  }

  els.productStatusFilters.addEventListener('click', e => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    ui.productStatus = btn.dataset.status;
    els.productStatusFilters.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
    btn.classList.add('active');
    renderProductsView();
  });

  els.newProductBtn.addEventListener('click', () => openProductModal(null));
  els.closeProductModalBtn.addEventListener('click', closeProductModal);
  els.cancelProductBtn.addEventListener('click', closeProductModal);
  els.productModalBackdrop.addEventListener('click', e => {
    if (e.target === els.productModalBackdrop) closeProductModal();
  });

  els.fillPresetMetricsBtn.addEventListener('click', () => {
    const existingNames = new Set(ui.editingMetrics.map(m => m.name));
    const presets = [
      { name: '日均访客', current: 0, target: 300, unit: '人' },
      { name: '点击率', current: 0, target: 5, unit: '%' },
      { name: '日询盘量', current: 0, target: 15, unit: '条' },
      { name: '转化率', current: 0, target: 3, unit: '%' }
    ];
    presets.forEach(p => {
      if (!existingNames.has(p.name)) ui.editingMetrics.push({ id: createId('m'), ...p });
    });
    renderProductMetricsEditor();
  });

  els.addMetricBtn.addEventListener('click', addMetricFromInput);
  els.newMetricNameInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addMetricFromInput();
    }
  });

  els.productForm.addEventListener('submit', e => {
    e.preventDefault();
    const name = els.productNameInput.value.trim();
    if (!name) return;
    if (els.newMetricNameInput.value.trim()) addMetricFromInput();

    pushUndoSnapshot();
    const id = els.productIdInput.value;
    const cleanMetrics = ui.editingMetrics
      .map(m => ({
        id: m.id || createId('m'),
        name: String(m.name || '').trim(),
        current: Math.max(0, Number(m.current) || 0),
        target: Math.max(0.01, Number(m.target) || 10),
        unit: String(m.unit || '').trim()
      }))
      .filter(m => m.name);

    const payload = {
      name,
      channel: els.productChannelInput.value.trim(),
      productType: els.productTypeInput.value || '',
      status: els.productStatusInput.value || 'optimizing',
      focus: els.productFocusInput.value.trim(),
      metrics: cleanMetrics,
      updatedAt: Date.now()
    };

    if (id) {
      const existing = state.products.find(p => p.id === id);
      if (existing) Object.assign(existing, payload);
      showToast('关注产品已更新');
    } else {
      state.products.unshift({
        id: createId('prod'),
        boardId: state.activeBoardId,
        ...payload,
        logs: [],
        createdAt: Date.now()
      });
      showToast('已新增关注产品');
    }

    saveState();
    closeProductModal();
    renderProductsView();
  });

  els.deleteProductBtn.addEventListener('click', () => {
    const id = els.productIdInput.value;
    if (!id) return;
    if (confirm('确定删除这款关注产品及其数据记录吗？（可用 Cmd/Ctrl+Z 撤销）')) {
      pushUndoSnapshot();
      state.products = state.products.filter(p => p.id !== id);
      saveState();
      closeProductModal();
      renderProductsView();
      showToast('产品已删除');
    }
  });

  els.closeProductLogBtn.addEventListener('click', closeProductLogModal);
  els.cancelProductLogBtn.addEventListener('click', closeProductLogModal);
  els.productLogModalBackdrop.addEventListener('click', e => {
    if (e.target === els.productLogModalBackdrop) closeProductLogModal();
  });

  els.productLogForm.addEventListener('submit', e => {
    e.preventDefault();
    const prodId = els.logProductIdInput.value;
    const prod = state.products.find(p => p.id === prodId);
    if (!prod) return;

    pushUndoSnapshot();
    const weekKey = parseWeekKey(els.logWeekInput.value || currentWeekISO());
    const values = {};
    const snapshots = [];
    els.logMetricsInputs.querySelectorAll('input[data-metric-id]').forEach(inp => {
      const m = (prod.metrics || []).find(x => x.id === inp.dataset.metricId);
      if (!m) return;
      const prev = Number(m.current) || 0;
      const next = Math.max(0, Number(inp.value) || 0);
      m.current = next;
      values[m.name] = next;
      const unit = m.unit || '';
      snapshots.push(prev !== next ? `${m.name} ${formatNum(prev)}→${formatNum(next)}${unit}` : `${m.name} ${formatNum(next)}${unit}`);
    });

    prod.logs = prod.logs || [];
    const existingWeekIdx = prod.logs.findIndex(x => (x.week || dateToWeekISO(x.date || '')) === weekKey);
    const entry = {
      id: existingWeekIdx !== -1 ? prod.logs[existingWeekIdx].id : createId('plog'),
      week: weekKey,
      date: todayISO(),
      values,
      snapshot: snapshots.join(' · '),
      note: els.logNoteInput.value.trim(),
      createdAt: Date.now()
    };
    if (existingWeekIdx !== -1) prod.logs[existingWeekIdx] = entry;
    else prod.logs.unshift(entry);

    prod.updatedAt = Date.now();
    saveState();
    closeProductLogModal();
    renderProductsView();
    showToast(`已保存 ${weekKey} 产品数据 ✓`);
  });

  // Product Table Import (CSV / Excel TSV Paste)
  function parseCsvRows(text) {
    const clean = String(text || '').replace(/^\uFEFF/, '').trim();
    if (!clean) return [];
    const firstLine = clean.split(/\r?\n/)[0] || '';
    const delimiter = firstLine.includes('\t') ? '\t' : ',';
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (inQuotes) {
        if (ch === '"' && clean[i + 1] === '"') {
          field += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(field.trim());
        field = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && clean[i + 1] === '\n') i++;
        row.push(field.trim());
        if (row.some(cell => cell !== '')) rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
    row.push(field.trim());
    if (row.some(cell => cell !== '')) rows.push(row);
    return rows;
  }

  function parseMetricHeader(colName) {
    const m = String(colName || '').trim().match(/^(.+?)[(（]([^)）]+)[)）]$/);
    if (m) return { name: m[1].trim(), unit: m[2].trim() };
    const name = String(colName || '').trim();
    const unit = /率|占比|CTR|CVR/i.test(name) ? '%' : '';
    return { name, unit };
  }

  function importProductTableText(rawText) {
    const rows = parseCsvRows(rawText);
    if (rows.length < 2) {
      showToast('表格至少需要 1 行表头 + 1 行数据');
      return false;
    }

    const headers = rows[0];
    const nameIdx = headers.findIndex(h => /产品|商品|型号|品名|名称|SKU/i.test(h));
    if (nameIdx === -1) {
      showToast('未识别到「产品名称」列，请确认第一行包含产品名称表头');
      return false;
    }
    const channelIdx = headers.findIndex(h => /渠道|平台|店铺/i.test(h));
    const weekIdx = headers.findIndex(h => /周次|周|日期|周期|时间/i.test(h));
    const noteIdx = headers.findIndex(h => /备注|优化|说明|动作|结论/i.test(h));
    const statusIdx = headers.findIndex(h => /状态/i.test(h));

    const specialSet = new Set([nameIdx, channelIdx, weekIdx, noteIdx, statusIdx].filter(i => i >= 0));
    const metricCols = headers
      .map((h, idx) => ({ idx, ...parseMetricHeader(h) }))
      .filter(c => !specialSet.has(c.idx) && c.name);

    pushUndoSnapshot();
    let importedRows = 0;
    let touchedProducts = new Set();

    rows.slice(1).forEach(cells => {
      const prodName = (cells[nameIdx] || '').trim();
      if (!prodName) return;

      const channel = channelIdx >= 0 ? (cells[channelIdx] || '').trim() : '';
      const weekKey = weekIdx >= 0 ? parseWeekKey(cells[weekIdx]) : currentWeekISO();
      const note = noteIdx >= 0 ? (cells[noteIdx] || '').trim() : '';
      const rawStatus = statusIdx >= 0 ? (cells[statusIdx] || '').trim() : '';

      let prod = state.products.find(
        p => p.boardId === state.activeBoardId && p.name === prodName && (!channel || !p.channel || p.channel === channel)
      );
      if (!prod) {
        prod = {
          id: createId('prod'),
          boardId: state.activeBoardId,
          name: prodName,
          channel,
          status: /达标|完成/.test(rawStatus) ? 'achieved' : /观察/.test(rawStatus) ? 'watching' : 'optimizing',
          focus: '',
          metrics: [],
          logs: [],
          createdAt: Date.now(),
          updatedAt: Date.now()
        };
        state.products.unshift(prod);
      } else if (channel && !prod.channel) {
        prod.channel = channel;
      }

      const values = {};
      metricCols.forEach(mc => {
        const rawVal = (cells[mc.idx] || '').replace(/[,，%]/g, '').trim();
        if (rawVal === '') return;
        const num = Number(rawVal);
        if (Number.isNaN(num)) return;
        values[mc.name] = num;

        let metricObj = (prod.metrics || []).find(m => m.name === mc.name);
        if (!metricObj) {
          metricObj = {
            id: createId('m'),
            name: mc.name,
            current: num,
            target: num > 0 ? Number((num * 1.2).toFixed(2)) : 10,
            unit: mc.unit
          };
          prod.metrics.push(metricObj);
        }
      });

      prod.logs = prod.logs || [];
      const existingIdx = prod.logs.findIndex(x => (x.week || dateToWeekISO(x.date || '')) === weekKey);
      const mergedValues = existingIdx !== -1 ? { ...(prod.logs[existingIdx].values || {}), ...values } : values;
      const logEntry = {
        id: existingIdx !== -1 ? prod.logs[existingIdx].id : createId('plog'),
        week: weekKey,
        date: todayISO(),
        values: mergedValues,
        snapshot: Object.entries(mergedValues)
          .map(([k, v]) => `${k} ${formatNum(v)}`)
          .join(' · '),
        note: note || (existingIdx !== -1 ? prod.logs[existingIdx].note : ''),
        createdAt: Date.now()
      };
      if (existingIdx !== -1) prod.logs[existingIdx] = logEntry;
      else prod.logs.unshift(logEntry);

      // Update product's current metrics from the newest week's values
      const newestLog = [...prod.logs].sort((a, b) => String(b.week || '').localeCompare(String(a.week || '')))[0];
      if (newestLog && newestLog.values) {
        prod.metrics.forEach(m => {
          if (newestLog.values[m.name] !== undefined) m.current = newestLog.values[m.name];
        });
      }

      prod.updatedAt = Date.now();
      importedRows++;
      touchedProducts.add(prod.id);
    });

    if (importedRows === 0) {
      undoStack.pop();
      updateUndoBtn();
      showToast('未解析到有效产品行');
      return false;
    }

    saveState();
    renderProductsView();
    showToast(`成功导入 ${importedRows} 条周数据（涉及 ${touchedProducts.size} 款产品）`);
    return true;
  }

  function openProductImportModal() {
    els.productTablePasteInput.value = '';
    els.productImportModalBackdrop.hidden = false;
    setTimeout(() => els.productTablePasteInput.focus(), 30);
  }

  function closeProductImportModal() {
    els.productImportModalBackdrop.hidden = true;
  }

  els.importProductsBtn.addEventListener('click', openProductImportModal);
  els.closeProductImportBtn.addEventListener('click', closeProductImportModal);
  els.cancelProductImportBtn.addEventListener('click', closeProductImportModal);
  els.productImportModalBackdrop.addEventListener('click', e => {
    if (e.target === els.productImportModalBackdrop) closeProductImportModal();
  });

  els.uploadProductCsvBtn.addEventListener('click', () => els.productCsvFileInput.click());
  els.productCsvFileInput.addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const buf = reader.result;
      let text = new TextDecoder('utf-8').decode(buf);
      if (text.includes('\uFFFD')) {
        try {
          text = new TextDecoder('gbk').decode(buf);
        } catch {}
      }
      els.productTablePasteInput.value = text;
      showToast(`已读取文件：${file.name}，点「解析并导入」即可`);
      els.productCsvFileInput.value = '';
    };
    reader.readAsArrayBuffer(file);
  });

  els.downloadProductTplBtn.addEventListener('click', () => {
    const wkNow = currentWeekISO();
    const wkPrev = dateToWeekISO(new Date(Date.now() - 7 * 86400000));
    const csv =
      '\uFEFF产品名称,渠道,周次,周访客(人),点击率(%),周询盘量(条),转化率(%),备注\n' +
      `强光远射手电FL-801,1688,${wkNow},1850,4.2,28,3.1,更换首图视频后点击率提升\n` +
      `强光远射手电FL-801,1688,${wkPrev},1420,3.1,19,2.4,旧主图基线数据\n`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '产品关注周数据导入模板.csv';
    a.click();
    URL.revokeObjectURL(url);
    showToast('已下载标准 CSV 模板');
  });

  els.confirmProductImportBtn.addEventListener('click', () => {
    if (importProductTableText(els.productTablePasteInput.value)) {
      closeProductImportModal();
    }
  });

  els.copyProductsBtn.addEventListener('click', () => {
    const list = currentBoardProducts();
    if (list.length === 0) {
      showToast('暂无产品数据可复制');
      return;
    }
    const header = `重点产品优化数据汇总 (${todayISO()})`;
    const plainLines = [header, ''];
    const htmlParts = [`<div style="font-size:15px;font-weight:700;margin-bottom:8px;">${escapeHtml(header)}</div>`];

    list.forEach((p, i) => {
      const title = `${i + 1}. ${p.name}${p.channel ? ` [${p.channel}]` : ''}（${
        PRODUCT_STATUS_LABELS[p.status] || '重点优化'
      }）`;
      plainLines.push(title);
      htmlParts.push(`<div style="font-size:14px;font-weight:600;color:#1d1d1f;margin-top:6px;">${escapeHtml(title)}</div>`);
      if (p.metrics && p.metrics.length) {
        const mLine = p.metrics
          .map(m => `${m.name}: ${formatNum(m.current)}/${formatNum(m.target)}${m.unit || ''} (${formatKrGap(m).text})`)
          .join('；');
        plainLines.push(`   · 指标：${mLine}`);
        htmlParts.push(`<div style="font-size:12px;color:#6e6e73;padding-left:18px;">· 指标：${escapeHtml(mLine)}</div>`);
      }
      if (p.focus) {
        plainLines.push(`   · 优化方向：${p.focus}`);
        htmlParts.push(`<div style="font-size:12px;color:#6e6e73;padding-left:18px;">· 优化方向：${escapeHtml(p.focus)}</div>`);
      }
      if (p.logs && p.logs[0]) {
        const latest = `${p.logs[0].date} ${p.logs[0].note}`;
        plainLines.push(`   · 最新进展：${latest}`);
        htmlParts.push(`<div style="font-size:12px;color:#6e6e73;padding-left:18px;">· 最新进展：${escapeHtml(latest)}</div>`);
      }
    });

    copyRichText(plainLines.join('\n'), `<div>${htmlParts.join('')}</div>`, '已复制产品数据汇总！');
  });

  function createCardElement(task, inMatrix = false) {
    const card = document.createElement('article');
    card.className = `card ${task.priority} ${task.column === 'done' ? 'is-done' : ''} ${
      task.mit ? 'is-mit' : ''
    } ${timer.taskId === task.id ? 'focusing' : ''}`;
    card.draggable = true;
    card.dataset.id = task.id;

    card.addEventListener('dragstart', e => {
      ui.draggingId = task.id;
      card.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', task.id);
    });

    card.addEventListener('dragend', () => {
      ui.draggingId = null;
      card.classList.remove('dragging');
      document.querySelectorAll('.drag-over').forEach(c => c.classList.remove('drag-over'));
    });

    if (!inMatrix) {
      card.addEventListener('dragover', e => e.preventDefault());
      card.addEventListener('drop', e => {
        e.preventDefault();
        e.stopPropagation();
        const draggedId = e.dataTransfer.getData('text/plain') || ui.draggingId;
        if (!draggedId || draggedId === task.id) return;
        moveTask(draggedId, task.column, task.id);
      });
    }

    // Top
    const top = document.createElement('div');
    top.className = 'card-top';

    const title = document.createElement('div');
    title.className = 'card-title';
    title.textContent = task.title;

    const quickBtns = document.createElement('div');
    quickBtns.className = 'card-quick-btns';

    // MIT Star toggle
    const starBtn = document.createElement('button');
    starBtn.className = `card-mini-btn ${task.mit ? 'star-active' : ''}`;
    starBtn.title = task.mit ? '取消 MIT 置顶' : '标星为今日 MIT';
    starBtn.textContent = task.mit ? '★' : '☆';
    starBtn.onclick = e => {
      e.stopPropagation();
      toggleMit(task.id);
    };
    quickBtns.appendChild(starBtn);

    // Focus button
    const focusBtn = document.createElement('button');
    focusBtn.className = 'card-mini-btn';
    focusBtn.title = '以此任务开始番茄专注';
    focusBtn.textContent = '▶';
    focusBtn.onclick = e => {
      e.stopPropagation();
      startFocusForTask(task);
    };
    quickBtns.appendChild(focusBtn);

    // Quick done toggle
    const doneBtn = document.createElement('button');
    doneBtn.className = 'card-mini-btn';
    doneBtn.title = task.column === 'done' ? '移回今日聚焦' : '标记为已完成';
    doneBtn.textContent = task.column === 'done' ? '↩' : '✓';
    doneBtn.onclick = e => {
      e.stopPropagation();
      moveTask(task.id, task.column === 'done' ? 'today' : 'done');
    };
    quickBtns.appendChild(doneBtn);

    top.appendChild(title);
    top.appendChild(quickBtns);
    card.appendChild(top);

    if (task.desc) {
      const desc = document.createElement('div');
      desc.className = 'card-desc';
      desc.textContent = task.desc;
      card.appendChild(desc);
    }

    if (task.subtasks && task.subtasks.length > 0) {
      const doneCount = task.subtasks.filter(s => s.done).length;
      const pct = Math.round((doneCount / task.subtasks.length) * 100);
      const prog = document.createElement('div');
      prog.className = 'card-progress';
      prog.innerHTML = `
        <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
        <span>${doneCount}/${task.subtasks.length}</span>
      `;
      card.appendChild(prog);
    }

    // Meta
    const meta = document.createElement('div');
    meta.className = 'card-meta';

    if (task.mit) {
      const mitEl = document.createElement('span');
      mitEl.className = 'badge mit';
      mitEl.textContent = '★ MIT';
      meta.appendChild(mitEl);
    }

    const prio = document.createElement('span');
    prio.className = `badge ${task.priority}`;
    prio.textContent = PRIORITY_LABELS[task.priority] || '中';
    meta.appendChild(prio);

    if (inMatrix) {
      const colInfo = COLUMNS.find(c => c.id === task.column);
      if (colInfo) {
        const colBadge = document.createElement('span');
        colBadge.className = 'badge';
        colBadge.textContent = colInfo.title;
        meta.appendChild(colBadge);
      }
    }

    const dueInfo = formatDue(task.due, task.column === 'done');
    if (dueInfo) {
      const dueEl = document.createElement('span');
      dueEl.className = `badge ${dueInfo.cls}`;
      dueEl.textContent = dueInfo.text;
      meta.appendChild(dueEl);
    }

    if (task.recurrence && task.recurrence !== 'none') {
      const recEl = document.createElement('span');
      recEl.className = 'badge recur';
      recEl.textContent = `🔁 ${RECURRENCE_LABELS[task.recurrence]}`;
      meta.appendChild(recEl);
    }

    if (task.pomodoros > 0 || task.estPomodoros > 0) {
      const pomoEl = document.createElement('span');
      pomoEl.className = 'badge pomo';
      pomoEl.textContent = task.estPomodoros > 0 ? `🍅 ${task.pomodoros}/${task.estPomodoros}` : `🍅 ${task.pomodoros}`;
      meta.appendChild(pomoEl);
    }

    (task.tags || []).forEach(tag => {
      const tagEl = document.createElement('span');
      tagEl.className = 'badge';
      tagEl.textContent = `#${tag}`;
      meta.appendChild(tagEl);
    });

    card.appendChild(meta);
    card.addEventListener('click', () => openTaskModal(task));

    return card;
  }

  // Task operations
  function addQuickTask(title, column) {
    pushUndoSnapshot();
    const newTask = {
      id: createId(),
      boardId: state.activeBoardId,
      title,
      desc: '',
      column,
      priority: column === 'today' || column === 'doing' ? 'p1' : 'p2',
      mit: false,
      due: column === 'today' ? todayISO() : '',
      recurrence: 'none',
      tags: [],
      subtasks: [],
      pomodoros: 0,
      estPomodoros: 0,
      createdAt: Date.now(),
      completedAt: column === 'done' ? Date.now() : null
    };
    state.tasks.unshift(newTask);
    saveState();
    render();
    if (column === 'doing') checkWipWarning();
  }

  function toggleMit(taskId) {
    const task = state.tasks.find(t => t.id === taskId);
    if (!task) return;
    pushUndoSnapshot();
    task.mit = !task.mit;
    saveState();
    render();
    if (task.mit) {
      const mitCount = currentBoardTasks().filter(t => t.mit && t.column !== 'done').length;
      if (mitCount > 3) showToast(`当前已有 ${mitCount} 个 MIT，建议每日聚焦不超过 3 件`);
    }
  }

  function setTaskPriority(taskId, priority) {
    const task = state.tasks.find(t => t.id === taskId);
    if (!task || task.priority === priority) return;
    pushUndoSnapshot();
    task.priority = priority;
    saveState();
    render();
  }

  function isTodayWeekday() {
    const day = new Date().getDay();
    return day >= 1 && day <= 5;
  }

  function autoPromoteDueTasks(silent = false) {
    const today = todayISO();
    const weekdayNow = isTodayWeekday();
    let promoted = 0;

    state.tasks.forEach(task => {
      if (task.column !== 'backlog') return;
      if (task.deferredDate === today) return;

      const dueReached = Boolean(task.due && task.due <= today);
      const recurringDueToday =
        !task.due &&
        (task.recurrence === 'daily' || (task.recurrence === 'weekdays' && weekdayNow));

      if (dueReached || recurringDueToday) {
        task.column = 'today';
        if (!task.due) task.due = today;
        task.deferredDate = '';
        promoted++;
      }
    });

    if (promoted > 0) {
      saveState();
      if (!silent) showToast(`已自动将 ${promoted} 项今日到期任务移入「今日聚焦」`);
    }
    return promoted;
  }

  function autoArchivePastDoneTasks(silent = false) {
    const today = todayISO();
    const toArchive = [];
    const remaining = [];

    state.tasks.forEach(task => {
      if (task.column === 'done') {
        const doneDate = toISODate(task.completedAt || task.createdAt || Date.now());
        if (doneDate < today) {
          if (!task.completedAt) task.completedAt = Date.now() - 86400000;
          toArchive.push(task);
          return;
        }
      }
      remaining.push(task);
    });

    if (toArchive.length > 0) {
      const existingIds = new Set(state.archive.map(a => a.id));
      const uniqueNew = toArchive.filter(t => !existingIds.has(t.id));
      state.archive.unshift(...uniqueNew);
      state.tasks = remaining;
      saveState();
      if (!silent) showToast(`已自动归档 ${toArchive.length} 项往日已完成任务`);
    }
    return toArchive.length;
  }

  function spawnRecurringNext(completedTask) {
    if (!completedTask.recurrence || completedTask.recurrence === 'none') return;
    const today = todayISO();
    const nextDue = nextRecurrenceDate(today, completedTask.recurrence);

    // Prevent duplicate spawn if user unchecks and re-checks the same recurring task
    const alreadyExists = state.tasks.some(
      t =>
        t.id !== completedTask.id &&
        t.column !== 'done' &&
        t.boardId === completedTask.boardId &&
        t.title === completedTask.title &&
        t.recurrence === completedTask.recurrence &&
        t.due === nextDue
    );
    if (alreadyExists) return;

    const nextTask = {
      ...completedTask,
      id: createId(),
      column: 'backlog',
      due: nextDue,
      mit: false,
      deferredDate: '',
      pomodoros: 0,
      subtasks: (completedTask.subtasks || []).map(s => ({ ...s, id: createId('s'), done: false })),
      createdAt: Date.now(),
      completedAt: null
    };
    state.tasks.unshift(nextTask);
    showToast(`周期任务已生成下一次 (${nextDue})，到期自动进入今日聚焦`);
  }

  function moveTask(taskId, targetColumn, beforeTaskId = null) {
    const idx = state.tasks.findIndex(t => t.id === taskId);
    if (idx === -1) return;
    pushUndoSnapshot();
    const [task] = state.tasks.splice(idx, 1);
    const prevCol = task.column;
    task.column = targetColumn;

    if (targetColumn === 'backlog' && prevCol !== 'backlog') {
      task.deferredDate = todayISO();
    } else if (targetColumn !== 'backlog') {
      task.deferredDate = '';
    }

    if (targetColumn === 'done' && prevCol !== 'done') {
      task.completedAt = Date.now();
      task.mit = false;
      spawnRecurringNext(task);
    } else if (targetColumn !== 'done') {
      task.completedAt = null;
    }

    if (beforeTaskId) {
      const targetIdx = state.tasks.findIndex(t => t.id === beforeTaskId);
      if (targetIdx !== -1) state.tasks.splice(targetIdx, 0, task);
      else state.tasks.unshift(task);
    } else {
      state.tasks.unshift(task);
    }

    saveState();
    render();
    if (targetColumn === 'doing' && prevCol !== 'doing') checkWipWarning();
  }

  function checkWipWarning() {
    const doingCount = currentBoardTasks().filter(t => t.column === 'doing').length;
    if (doingCount > state.wipLimit) {
      showToast(`进行中任务 (${doingCount}) 已超出 WIP 上限 (${state.wipLimit})，建议先收敛`);
    }
  }

  // Task Modal
  function openTaskModal(task = null, defaultColumn = 'today', defaultPriority = 'p2') {
    if (task) {
      els.modalTitle.textContent = '编辑任务';
      els.taskIdInput.value = task.id;
      els.taskTitleInput.value = task.title;
      els.taskMitInput.checked = Boolean(task.mit);
      els.taskColumnInput.value = task.column;
      els.taskPriorityInput.value = task.priority;
      els.taskDueInput.value = task.due || '';
      els.taskRecurrenceInput.value = task.recurrence || 'none';
      els.taskEstPomoInput.value = task.estPomodoros || 0;
      els.taskTagsInput.value = (task.tags || []).join(', ');
      els.taskDescInput.value = task.desc || '';
      els.deleteTaskBtn.hidden = false;
      ui.editingSubtasks = (task.subtasks || []).map(s => ({ ...s }));
    } else {
      els.modalTitle.textContent = '新建任务';
      els.taskIdInput.value = '';
      els.taskTitleInput.value = '';
      els.taskMitInput.checked = false;
      els.taskColumnInput.value = defaultColumn;
      els.taskPriorityInput.value = defaultPriority;
      els.taskDueInput.value = defaultColumn === 'today' ? todayISO() : '';
      els.taskRecurrenceInput.value = 'none';
      els.taskEstPomoInput.value = 0;
      els.taskTagsInput.value = '';
      els.taskDescInput.value = '';
      els.deleteTaskBtn.hidden = true;
      ui.editingSubtasks = [];
    }

    renderSubtasksEditor();
    els.taskModalBackdrop.hidden = false;
    setTimeout(() => els.taskTitleInput.focus(), 30);
  }

  function closeTaskModal() {
    els.taskModalBackdrop.hidden = true;
  }

  function renderSubtasksEditor() {
    els.subtasksList.innerHTML = '';
    ui.editingSubtasks.forEach((st, index) => {
      const row = document.createElement('div');
      row.className = `subtask-item ${st.done ? 'done' : ''}`;

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = st.done;
      cb.onchange = () => {
        ui.editingSubtasks[index].done = cb.checked;
        renderSubtasksEditor();
      };

      const span = document.createElement('span');
      span.textContent = st.text;

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'subtask-del';
      del.innerHTML = '&times;';
      del.onclick = () => {
        ui.editingSubtasks.splice(index, 1);
        renderSubtasksEditor();
      };

      row.appendChild(cb);
      row.appendChild(span);
      row.appendChild(del);
      els.subtasksList.appendChild(row);
    });
  }

  function addSubtaskFromInput() {
    const text = els.newSubtaskInput.value.trim();
    if (!text) return;
    ui.editingSubtasks.push({ id: createId('s'), text, done: false });
    els.newSubtaskInput.value = '';
    renderSubtasksEditor();
    els.newSubtaskInput.focus();
  }

  els.addSubtaskBtn.addEventListener('click', addSubtaskFromInput);
  els.newSubtaskInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addSubtaskFromInput();
    }
  });

  document.querySelectorAll('.tag-pick').forEach(btn => {
    btn.addEventListener('click', () => {
      const tag = btn.dataset.tag;
      const existing = els.taskTagsInput.value
        .split(/[,，]/)
        .map(s => s.trim())
        .filter(Boolean);
      if (!existing.includes(tag)) {
        existing.push(tag);
        els.taskTagsInput.value = existing.join(', ');
      }
    });
  });

  els.taskForm.addEventListener('submit', e => {
    e.preventDefault();
    const title = els.taskTitleInput.value.trim();
    if (!title) return;

    pushUndoSnapshot();
    const id = els.taskIdInput.value;
    const tags = els.taskTagsInput.value
      .split(/[,，]/)
      .map(s => s.trim())
      .filter(Boolean);

    const payload = {
      title,
      mit: els.taskMitInput.checked,
      column: els.taskColumnInput.value,
      priority: els.taskPriorityInput.value,
      due: els.taskDueInput.value,
      recurrence: els.taskRecurrenceInput.value,
      estPomodoros: Math.max(0, Number(els.taskEstPomoInput.value) || 0),
      tags: Array.from(new Set(tags)),
      desc: els.taskDescInput.value.trim(),
      subtasks: ui.editingSubtasks,
      deferredDate: ''
    };

    if (
      payload.column === 'backlog' &&
      ((payload.due && payload.due <= todayISO()) ||
        (!payload.due &&
          (payload.recurrence === 'daily' || (payload.recurrence === 'weekdays' && isTodayWeekday()))))
    ) {
      payload.column = 'today';
      if (!payload.due) payload.due = todayISO();
    }

    if (id) {
      const task = state.tasks.find(t => t.id === id);
      if (task) {
        const wasDone = task.column === 'done';
        Object.assign(task, payload);
        if (task.column === 'done' && !wasDone) {
          task.completedAt = Date.now();
          spawnRecurringNext(task);
        }
        if (task.column !== 'done') task.completedAt = null;
      }
      showToast('任务已更新');
    } else {
      state.tasks.unshift({
        id: createId(),
        boardId: state.activeBoardId,
        ...payload,
        pomodoros: 0,
        createdAt: Date.now(),
        completedAt: payload.column === 'done' ? Date.now() : null
      });
      showToast('已创建新任务');
    }

    saveState();
    closeTaskModal();
    render();
    if (payload.column === 'doing') checkWipWarning();
  });

  els.deleteTaskBtn.addEventListener('click', () => {
    const id = els.taskIdInput.value;
    if (!id) return;
    if (confirm('确定删除这条任务吗？（可用 Cmd/Ctrl+Z 撤销）')) {
      pushUndoSnapshot();
      state.tasks = state.tasks.filter(t => t.id !== id);
      if (timer.taskId === id) {
        timer.taskId = null;
        els.focusTaskName.textContent = '选择卡片开始专注';
      }
      saveState();
      closeTaskModal();
      render();
      showToast('任务已删除');
    }
  });

  els.closeTaskModalBtn.addEventListener('click', closeTaskModal);
  els.cancelTaskBtn.addEventListener('click', closeTaskModal);
  els.taskModalBackdrop.addEventListener('click', e => {
    if (e.target === els.taskModalBackdrop) closeTaskModal();
  });

  // Focus Timer + Break + Desktop Notification + Zen Mode
  function notifyDesktop(title, body) {
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification(title, { body });
    }
  }

  function requestNotificationPermission() {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
  }

  function updateClockDisplay() {
    const m = String(Math.floor(timer.remainingSec / 60)).padStart(2, '0');
    const s = String(timer.remainingSec % 60).padStart(2, '0');
    const str = `${m}:${s}`;
    els.focusClock.textContent = str;
    els.zenClock.textContent = str;

    const isBreak = timer.mode === 'break';
    els.focusModeBadge.textContent = isBreak ? '短休' : '专注';
    els.zenModeLabel.textContent = isBreak ? '短休放松中' : '深度专注中';
    els.focusBar.classList.toggle('running', timer.running && !isBreak);
    els.focusBar.classList.toggle('break-mode', isBreak);

    document.title = timer.running ? `[${str}] ${isBreak ? '短休' : '专注'} · 个人工作看板` : '个人工作看板';

    els.focusToggleBtn.innerHTML = timer.running
      ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect></svg>'
      : '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg>';
    els.zenToggleBtn.textContent = timer.running ? '暂停' : isBreak ? '开始短休' : '开始专注';
    els.zenSwitchBreakBtn.textContent = isBreak ? '切回 25m 专注' : '切换 5m 短休';
  }

  function playBeep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      [880, 1174].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + i * 0.22);
        gain.gain.setValueAtTime(0.14, ctx.currentTime + i * 0.22);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.22 + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.22);
        osc.stop(ctx.currentTime + i * 0.22 + 0.35);
      });
    } catch {}
  }

  function completeTimerSession() {
    pauseTimer();
    playBeep();

    if (timer.mode === 'focus') {
      state.focusMinutesToday += timer.durationMin;
      const task = timer.taskId ? state.tasks.find(t => t.id === timer.taskId) : null;
      if (task) task.pomodoros = (task.pomodoros || 0) + 1;
      saveState();
      notifyDesktop('番茄专注完成！', `已完成 ${timer.durationMin} 分钟专注，休息 5 分钟吧。`);
      showToast(`专注完成 +${timer.durationMin}m，已自动切到 5m 短休`);
      // Auto switch to 5m break
      timer.mode = 'break';
      timer.durationMin = 5;
      timer.remainingSec = 5 * 60;
      els.focusDurationSelect.value = '5';
    } else {
      notifyDesktop('短休结束！', '准备进入下一轮专注。');
      showToast('短休结束，切回 25m 专注');
      timer.mode = 'focus';
      timer.durationMin = 25;
      timer.remainingSec = 25 * 60;
      els.focusDurationSelect.value = '25';
    }

    updateClockDisplay();
    render();
  }

  function startTimer() {
    if (timer.running) return;
    requestNotificationPermission();
    timer.running = true;
    updateClockDisplay();
    timer.intervalId = setInterval(() => {
      timer.remainingSec -= 1;
      if (timer.remainingSec <= 0) completeTimerSession();
      else updateClockDisplay();
    }, 1000);
  }

  function pauseTimer() {
    timer.running = false;
    clearInterval(timer.intervalId);
    timer.intervalId = null;
    updateClockDisplay();
  }

  function toggleTimer() {
    if (timer.running) pauseTimer();
    else startTimer();
  }

  function resetTimer() {
    pauseTimer();
    timer.remainingSec = timer.durationMin * 60;
    updateClockDisplay();
  }

  function startFocusForTask(task) {
    timer.taskId = task.id;
    timer.mode = 'focus';
    if (timer.durationMin === 5) {
      timer.durationMin = 25;
      els.focusDurationSelect.value = '25';
    }
    els.focusTaskName.textContent = task.title;
    if (task.column === 'backlog' || task.column === 'today') {
      moveTask(task.id, 'doing');
    }
    resetTimer();
    startTimer();
    renderWorkspace();
    showToast(`开始专注：${task.title}`);
  }

  function renderZenOverlay() {
    const task = timer.taskId
      ? state.tasks.find(t => t.id === timer.taskId)
      : currentBoardTasks().find(t => t.column === 'doing') || currentBoardTasks().find(t => t.column === 'today');

    if (task) {
      timer.taskId = task.id;
      els.focusTaskName.textContent = task.title;
      els.zenTaskTitle.textContent = task.title;
      els.zenTaskDesc.textContent = task.desc || '';
      els.zenCompleteTaskBtn.hidden = false;

      els.zenSubtasks.innerHTML = '';
      (task.subtasks || []).forEach(st => {
        const row = document.createElement('label');
        row.className = `subtask-item ${st.done ? 'done' : ''}`;
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = st.done;
        cb.onchange = () => {
          st.done = cb.checked;
          saveState();
          renderZenOverlay();
          renderWorkspace();
        };
        const span = document.createElement('span');
        span.textContent = st.text;
        row.appendChild(cb);
        row.appendChild(span);
        els.zenSubtasks.appendChild(row);
      });
    } else {
      els.zenTaskTitle.textContent = '当前没有进行中的任务';
      els.zenTaskDesc.textContent = '你可以先计时专注，或退出后挑选一张卡片。';
      els.zenSubtasks.innerHTML = '';
      els.zenCompleteTaskBtn.hidden = true;
    }
    updateClockDisplay();
  }

  function openZenMode() {
    renderZenOverlay();
    els.zenOverlay.hidden = false;
  }

  function closeZenMode() {
    els.zenOverlay.hidden = true;
  }

  els.focusToggleBtn.addEventListener('click', toggleTimer);
  els.focusResetBtn.addEventListener('click', resetTimer);
  els.zenModeBtn.addEventListener('click', openZenMode);
  els.exitZenBtn.addEventListener('click', closeZenMode);
  els.zenToggleBtn.addEventListener('click', toggleTimer);
  els.zenSwitchBreakBtn.addEventListener('click', () => {
    pauseTimer();
    if (timer.mode === 'focus') {
      timer.mode = 'break';
      timer.durationMin = 5;
      els.focusDurationSelect.value = '5';
    } else {
      timer.mode = 'focus';
      timer.durationMin = 25;
      els.focusDurationSelect.value = '25';
    }
    timer.remainingSec = timer.durationMin * 60;
    updateClockDisplay();
  });
  els.zenCompleteTaskBtn.addEventListener('click', () => {
    if (!timer.taskId) return;
    moveTask(timer.taskId, 'done');
    pauseTimer();
    closeZenMode();
    showToast('太棒了！任务已完成 ✓');
  });

  els.focusDurationSelect.addEventListener('change', () => {
    const val = Number(els.focusDurationSelect.value) || 25;
    timer.durationMin = val;
    timer.mode = val === 5 ? 'break' : 'focus';
    resetTimer();
  });

  // Review & Report Modal
  function renderReviewModal() {
    const todayStr = todayISO();
    const currentYear = String(new Date().getFullYear());
    const allCompleted = getAllCompletedTasks(els.reportAllBoardsCheck.checked);
    const todayCount = allCompleted.filter(t => toISODate(t.completedAt || t.createdAt) === todayStr).length;
    const yearCount = allCompleted.filter(t => toISODate(t.completedAt || t.createdAt).startsWith(currentYear)).length;

    els.reviewSummary.innerHTML = `
      <div class="review-kpi"><div class="review-kpi-label">今日完成</div><div class="review-kpi-value">${todayCount} 项</div></div>
      <div class="review-kpi"><div class="review-kpi-label">${currentYear} 年累计完成</div><div class="review-kpi-value">${yearCount} 项</div></div>
      <div class="review-kpi"><div class="review-kpi-label">今日专注时长</div><div class="review-kpi-value">${state.focusMinutesToday}m</div></div>
    `;

    els.reportOutput.value = buildCompletedMarkdown(ui.reportScope, els.reportAllBoardsCheck.checked);
  }

  function openReviewModal(scope = 'today') {
    ui.reportScope = scope;
    els.reportScopeTabs.querySelectorAll('.seg-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.scope === scope);
    });
    renderReviewModal();
    els.reviewModalBackdrop.hidden = false;
  }

  els.reviewBtn.addEventListener('click', () => openReviewModal('today'));
  els.closeReviewBtn.addEventListener('click', () => (els.reviewModalBackdrop.hidden = true));
  els.reviewModalBackdrop.addEventListener('click', e => {
    if (e.target === els.reviewModalBackdrop) els.reviewModalBackdrop.hidden = true;
  });

  els.reportScopeTabs.addEventListener('click', e => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    ui.reportScope = btn.dataset.scope;
    els.reportScopeTabs.querySelectorAll('.seg-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    renderReviewModal();
  });

  els.reportAllBoardsCheck.addEventListener('change', renderReviewModal);

  els.copyReportBtn.addEventListener('click', () => {
    const plain = els.reportOutput.value;
    const html = buildCompletedHtml(ui.reportScope, els.reportAllBoardsCheck.checked);
    copyRichText(plain, html, '已复制带格式清单！');
  });

  els.rolloverBtn.addEventListener('click', () => {
    const today = todayISO();
    const tomorrow = todayISO(1);
    let moved = 0;
    pushUndoSnapshot();
    state.tasks.forEach(t => {
      if (t.column !== 'done' && t.due && t.due <= today) {
        t.due = tomorrow;
        moved++;
      }
    });
    if (moved === 0) {
      undoStack.pop();
      updateUndoBtn();
      showToast('没有需要顺延的逾期或今日任务');
    } else {
      saveState();
      render();
      renderReviewModal();
      showToast(`已将 ${moved} 条未完成任务顺延到明天 (${tomorrow})`);
    }
  });

  // Archive Modal
  function renderArchiveModal() {
    const q = els.archiveSearchInput.value.trim().toLowerCase();
    const items = state.archive
      .filter(t => !q || `${t.title} ${(t.tags || []).join(' ')}`.toLowerCase().includes(q))
      .sort((a, b) => (b.completedAt || 0) - (a.completedAt || 0));

    els.archiveList.innerHTML = '';
    if (items.length === 0) {
      els.archiveList.innerHTML = '<div class="empty-state">归档库暂无记录（点击「已完成」列的「归档」即可收纳入库）</div>';
      return;
    }

    const groups = new Map();
    items.forEach(t => {
      const dt = toISODate(t.completedAt || t.createdAt || Date.now());
      if (!groups.has(dt)) groups.set(dt, []);
      groups.get(dt).push(t);
    });

    groups.forEach((list, dt) => {
      const titleEl = document.createElement('div');
      titleEl.className = 'archive-group-title';
      titleEl.textContent = `${dt} (${list.length} 项)`;
      els.archiveList.appendChild(titleEl);

      list.forEach(t => {
        const row = document.createElement('div');
        row.className = 'archive-item';
        row.innerHTML = `
          <div class="archive-item-main">
            <div class="archive-item-title">${escapeHtml(t.title)}</div>
            <div class="archive-item-meta">[${escapeHtml(boardNameById(t.boardId))}] ${
          t.pomodoros ? `🍅 ${t.pomodoros} · ` : ''
        }${(t.tags || []).map(x => '#' + escapeHtml(x)).join(' ')}</div>
          </div>
        `;
        const restoreBtn = document.createElement('button');
        restoreBtn.className = 'btn btn-ghost btn-sm';
        restoreBtn.textContent = '恢复';
        restoreBtn.onclick = () => {
          pushUndoSnapshot();
          state.archive = state.archive.filter(x => x.id !== t.id);
          t.column = 'today';
          t.completedAt = null;
          state.tasks.unshift(t);
          saveState();
          render();
          renderArchiveModal();
          showToast('已恢复到「今日聚焦」');
        };
        row.appendChild(restoreBtn);
        els.archiveList.appendChild(row);
      });
    });
  }

  els.archiveBtn.addEventListener('click', () => {
    renderArchiveModal();
    els.archiveModalBackdrop.hidden = false;
  });
  els.closeArchiveBtn.addEventListener('click', () => (els.archiveModalBackdrop.hidden = true));
  els.archiveModalBackdrop.addEventListener('click', e => {
    if (e.target === els.archiveModalBackdrop) els.archiveModalBackdrop.hidden = true;
  });
  els.archiveSearchInput.addEventListener('input', renderArchiveModal);
  els.copyYearArchiveBtn.addEventListener('click', () => {
    const md = buildCompletedMarkdown('year', true);
    const html = buildCompletedHtml('year', true);
    copyRichText(md, html, '已复制今年所有已完成项！');
  });

  // View Switcher, Search, Filters
  els.viewSwitcher.addEventListener('click', e => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    ui.view = btn.dataset.view;
    els.viewSwitcher.querySelectorAll('.seg-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    renderWorkspace();
  });

  els.searchInput.addEventListener('input', () => {
    ui.search = els.searchInput.value.trim();
    els.searchClearBtn.hidden = !ui.search;
    renderWorkspace();
  });

  els.searchClearBtn.addEventListener('click', () => {
    ui.search = '';
    els.searchInput.value = '';
    els.searchClearBtn.hidden = true;
    renderWorkspace();
  });

  els.priorityFilters.addEventListener('click', e => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    ui.priority = btn.dataset.priority;
    els.priorityFilters.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
    btn.classList.add('active');
    renderWorkspace();
  });

  els.wipLimitInput.addEventListener('change', () => {
    state.wipLimit = Math.max(1, Math.min(10, Number(els.wipLimitInput.value) || 3));
    saveState();
    render();
  });

  // GitHub Gist Cloud Sync
  function updateCloudSyncUI(statusText = '', isError = false) {
    const connected = Boolean(syncConfig.token && syncConfig.gistId);
    els.cloudSyncBtn.classList.toggle('synced', connected && !isError);
    els.cloudSyncBtn.textContent = connected ? '☁️ 已同步' : '☁️ 云同步';
    els.disconnectCloudBtn.hidden = !connected;

    if (connected) {
      const timeStr = syncConfig.lastSyncAt
        ? new Date(syncConfig.lastSyncAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : '刚刚';
      const msg = statusText || `已连接私有 Gist (${syncConfig.gistId.slice(0, 8)}…) · 上次同步 ${timeStr}`;
      els.cloudSyncBanner.textContent = msg;
      els.cloudSyncBanner.className = `sync-banner ${isError ? 'error' : 'connected'}`;
      els.syncStatus.hidden = false;
      els.syncStatus.textContent = isError ? '云同步异常' : `云端已同步 ${timeStr}`;
    } else {
      els.cloudSyncBanner.textContent = statusText || '未配置云同步（当前仅保存在本机浏览器）';
      els.cloudSyncBanner.className = `sync-banner ${isError ? 'error' : ''}`;
      if (!fileHandle) els.syncStatus.hidden = true;
    }
  }

  async function gistRequest(url, method = 'GET', body = null, token = syncConfig.token) {
    const res = await fetch(url, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: body ? JSON.stringify(body) : undefined
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status} ${errText.slice(0, 80)}`);
    }
    return res.json();
  }

  async function createGist(token) {
    const data = await gistRequest(
      'https://api.github.com/gists',
      'POST',
      {
        description: 'FlowBoard Personal Kanban Data (Private Sync)',
        public: false,
        files: {
          [GIST_FILENAME]: { content: JSON.stringify(state, null, 2) }
        }
      },
      token
    );
    return data.id;
  }

  function mergeRemoteAndLocal(remote, local, baseSyncTs) {
    // Remote is authoritative for tasks that existed before baseSyncTs (prevents resurrecting archived/done tasks).
    // Any brand-new local tasks created after baseSyncTs are preserved and prepended.
    const remoteArchiveIds = new Set((remote.archive || []).map(a => a.id));
    const remoteTaskMap = new Map((remote.tasks || []).map(t => [t.id, t]));

    const mergedTasks = [...(remote.tasks || [])];
    const addedLocal = [];
    (local.tasks || []).forEach(lt => {
      if (remoteArchiveIds.has(lt.id)) return; // Already archived on other device
      if (!remoteTaskMap.has(lt.id) && (lt.createdAt || 0) > baseSyncTs) {
        addedLocal.push(lt);
      }
    });

    const mergedArchiveMap = new Map((remote.archive || []).map(a => [a.id, a]));
    (local.archive || []).forEach(la => {
      if (!mergedArchiveMap.has(la.id) && (la.completedAt || la.createdAt || 0) > baseSyncTs) {
        mergedArchiveMap.set(la.id, la);
      }
    });

    const mergedOkrMap = new Map((remote.okrs || []).map(o => [o.id, o]));
    (local.okrs || []).forEach(lo => {
      if (!mergedOkrMap.has(lo.id) && (lo.createdAt || 0) > baseSyncTs) {
        mergedOkrMap.set(lo.id, lo);
      }
    });

    const mergedProdMap = new Map((remote.products || []).map(p => [p.id, p]));
    (local.products || []).forEach(lp => {
      if (!mergedProdMap.has(lp.id) && (lp.createdAt || 0) > baseSyncTs) {
        mergedProdMap.set(lp.id, lp);
      }
    });

    const merged = {
      ...remote,
      tasks: [...addedLocal, ...mergedTasks],
      archive: Array.from(mergedArchiveMap.values()),
      okrs: Array.from(mergedOkrMap.values()),
      products: Array.from(mergedProdMap.values()),
      updatedAt: Date.now()
    };
    return merged;
  }

  async function pushToGist(silent = false) {
    if (!syncConfig.token || !syncConfig.gistId) {
      if (!silent) showToast('请先填写 Token 并保存配置');
      return false;
    }
    try {
      // Pre-push safety check: if >20s since last sync, verify remote hasn't been updated by another device
      const now = Date.now();
      if (now - (syncConfig.lastSyncAt || 0) > 20000) {
        try {
          const gist = await gistRequest(`https://api.github.com/gists/${syncConfig.gistId}`, 'GET');
          const file = gist.files && gist.files[GIST_FILENAME];
          if (file && file.content) {
            const remote = normalizeState(JSON.parse(file.content));
            const knownRemote = syncConfig.lastRemoteUpdatedAt || 0;
            if ((remote.updatedAt || 0) > knownRemote && knownRemote > 0) {
              const localNews = state.news;
              state = mergeRemoteAndLocal(remote, state, knownRemote);
              mergeIncomingNews(localNews);
              saveState(true);
              applyTheme();
              render();
            }
          }
        } catch {
          // Proceed with push if pre-check fails
        }
      }

      await gistRequest(`https://api.github.com/gists/${syncConfig.gistId}`, 'PATCH', {
        files: {
          [GIST_FILENAME]: { content: JSON.stringify(state, null, 2) }
        }
      });
      syncConfig.lastSyncAt = Date.now();
      syncConfig.lastRemoteUpdatedAt = state.updatedAt;
      saveSyncConfig();
      updateCloudSyncUI();
      if (!silent) showToast('已推送最新数据到云端 ☁️');
      return true;
    } catch (err) {
      updateCloudSyncUI(`推送失败：${err.message}`, true);
      if (!silent) showToast('云端推送失败，请检查 Token 权限或网络');
      return false;
    }
  }

  async function pullFromGist({ force = false, silent = false } = {}) {
    if (!syncConfig.token || !syncConfig.gistId) {
      if (!silent) showToast('请先填写 Token 和 Gist ID');
      return false;
    }
    try {
      const gist = await gistRequest(`https://api.github.com/gists/${syncConfig.gistId}`, 'GET');
      const file = gist.files && gist.files[GIST_FILENAME];
      let newsMerged = 0;
      const newsFile = gist.files && gist.files[NEWS_GIST_FILENAME];
      if (newsFile && newsFile.content) {
        try {
          const parsedNews = JSON.parse(newsFile.content);
          const list = Array.isArray(parsedNews) ? parsedNews : parsedNews.items || [];
          newsMerged = mergeIncomingNews(list);
        } catch {}
      }

      if (!file || !file.content) {
        if (newsMerged > 0) {
          saveState(true);
          renderNews();
        }
        if (!silent) showToast('云端 Gist 中未找到看板数据，已准备推送');
        return false;
      }
      const remote = normalizeState(JSON.parse(file.content));
      if (!force && (remote.updatedAt || 0) <= (state.updatedAt || 0)) {
        if (newsMerged > 0) {
          saveState(true);
          renderNews();
          showToast(`收到 ${newsMerged} 条新推送资讯 📰`);
        }
        syncConfig.lastSyncAt = Date.now();
        syncConfig.lastRemoteUpdatedAt = Math.max(syncConfig.lastRemoteUpdatedAt || 0, remote.updatedAt || 0);
        saveSyncConfig();
        updateCloudSyncUI();
        if (!silent && newsMerged === 0) showToast('本地已是最新数据');
        return true;
      }

      const currentNews = state.news;
      state = remote;
      mergeIncomingNews(currentNews);
      if (newsFile && newsFile.content) {
        try {
          const parsedNews = JSON.parse(newsFile.content);
          mergeIncomingNews(Array.isArray(parsedNews) ? parsedNews : parsedNews.items || []);
        } catch {}
      }
      const promotedAfterPull = autoPromoteDueTasks(true);
      const archivedAfterPull = autoArchivePastDoneTasks(true);
      if (promotedAfterPull === 0 && archivedAfterPull === 0) saveState(true);
      applyTheme();
      render();
      syncConfig.lastSyncAt = Date.now();
      syncConfig.lastRemoteUpdatedAt = remote.updatedAt || Date.now();
      saveSyncConfig();
      updateCloudSyncUI();
      if (!silent) showToast('已从云端拉取最新数据 ☁️');
      else showToast(newsMerged > 0 ? `已同步任务及 ${newsMerged} 条新资讯` : '已自动同步云端最新任务 ☁️');
      return true;
    } catch (err) {
      updateCloudSyncUI(`拉取失败：${err.message}`, true);
      if (!silent) showToast('云端拉取失败，请检查 Token / Gist ID');
      return false;
    }
  }

  function openSyncModal() {
    els.gistTokenInput.value = syncConfig.token || '';
    els.gistIdInput.value = syncConfig.gistId || '';
    els.pairingCodeInput.value = '';
    updateCloudSyncUI();
    els.syncModalBackdrop.hidden = false;
  }

  function closeSyncModal() {
    els.syncModalBackdrop.hidden = true;
  }

  els.cloudSyncBtn.addEventListener('click', openSyncModal);
  els.closeSyncBtn.addEventListener('click', closeSyncModal);
  els.closeSyncFooterBtn.addEventListener('click', closeSyncModal);
  els.syncModalBackdrop.addEventListener('click', e => {
    if (e.target === els.syncModalBackdrop) closeSyncModal();
  });

  els.saveCloudSyncBtn.addEventListener('click', async () => {
    const token = els.gistTokenInput.value.trim();
    let gistId = els.gistIdInput.value.trim();
    if (!token) {
      showToast('请先输入 GitHub Personal Access Token');
      return;
    }

    els.saveCloudSyncBtn.disabled = true;
    els.saveCloudSyncBtn.textContent = '同步中...';
    try {
      if (!gistId) {
        gistId = await createGist(token);
        els.gistIdInput.value = gistId;
        syncConfig = { token, gistId, lastSyncAt: Date.now() };
        saveSyncConfig();
        updateCloudSyncUI();
        showToast('已自动创建私有 Gist 并完成首次同步 ☁️');
      } else {
        syncConfig = { token, gistId, lastSyncAt: syncConfig.lastSyncAt || 0 };
        saveSyncConfig();
        // Pull first if remote is newer, otherwise push local
        await pullFromGist({ force: false, silent: true });
        await pushToGist(false);
      }
    } catch (err) {
      updateCloudSyncUI(`连接失败：${err.message}`, true);
      showToast('连接 GitHub 失败，请检查 Token 是否勾选了 gist 权限');
    } finally {
      els.saveCloudSyncBtn.disabled = false;
      els.saveCloudSyncBtn.textContent = '保存并立即同步';
    }
  });

  els.pullCloudBtn.addEventListener('click', () => pullFromGist({ force: true, silent: false }));
  els.pushCloudBtn.addEventListener('click', () => pushToGist(false));

  els.copyPairingBtn.addEventListener('click', () => {
    if (!syncConfig.token || !syncConfig.gistId) {
      showToast('请先完成本机的云同步配置，再复制配对口令');
      return;
    }
    const code = 'FB1:' + btoa(JSON.stringify({ t: syncConfig.token, g: syncConfig.gistId }));
    copyText(code, '已复制配对口令！发到手机粘贴导入即可');
  });

  els.applyPairingBtn.addEventListener('click', async () => {
    const raw = els.pairingCodeInput.value.trim();
    if (!raw.startsWith('FB1:')) {
      showToast('配对口令格式不正确（应以 FB1: 开头）');
      return;
    }
    try {
      const parsed = JSON.parse(atob(raw.slice(4)));
      if (!parsed.t || !parsed.g) throw new Error('missing fields');
      syncConfig = { token: parsed.t, gistId: parsed.g, lastSyncAt: 0 };
      saveSyncConfig();
      els.gistTokenInput.value = syncConfig.token;
      els.gistIdInput.value = syncConfig.gistId;
      els.pairingCodeInput.value = '';
      await pullFromGist({ force: true, silent: false });
    } catch {
      showToast('配对口令解析失败，请确认复制完整');
    }
  });

  els.disconnectCloudBtn.addEventListener('click', () => {
    if (confirm('确定断开本机云同步吗？（不会删除本地数据和云端 Gist）')) {
      syncConfig = { token: '', gistId: '', lastSyncAt: 0 };
      saveSyncConfig();
      els.gistTokenInput.value = '';
      els.gistIdInput.value = '';
      updateCloudSyncUI();
      showToast('已断开本机云同步');
    }
  });

  // Auto-pull & auto-promote when returning to tab
  let lastCheckedDate = todayISO();
  function checkDateRollover() {
    const today = todayISO();
    let changed = false;
    if (today !== lastCheckedDate) {
      lastCheckedDate = today;
      state.focusMinutesToday = 0;
      state.focusDate = today;
      renderDate();
      changed = true;
    }
    if (autoPromoteDueTasks(false) > 0) {
      changed = true;
    }
    if (autoArchivePastDoneTasks(false) > 0) {
      changed = true;
    }
    if (changed) {
      render();
    }
  }

  setInterval(checkDateRollover, 60000);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      // Flush any pending cloud push immediately before tab suspends
      if (cloudPushTimer && syncConfig.token && syncConfig.gistId) {
        clearTimeout(cloudPushTimer);
        cloudPushTimer = null;
        pushToGist(true);
      }
      return;
    }
    if (document.visibilityState === 'visible') {
      if (syncConfig.token && syncConfig.gistId) {
        const now = Date.now();
        if (now - lastAutoPullAt > 15000) {
          lastAutoPullAt = now;
          pullFromGist({ force: false, silent: true }).finally(() => checkDateRollover());
          return;
        }
      }
      checkDateRollover();
    }
  });

  // News Feed & Push Integration
  function mergeIncomingNews(items) {
    if (!Array.isArray(items) || items.length === 0) return 0;
    const existingKeys = new Set(state.news.map(n => n.id || `${n.title}_${n.url || ''}`));
    let added = 0;
    items.forEach(raw => {
      if (!raw || !raw.title) return;
      const id = raw.id || `n_${raw.title.slice(0, 24)}_${raw.publishedAt || ''}`;
      const key = raw.id || `${raw.title}_${raw.url || ''}`;
      if (existingKeys.has(id) || existingKeys.has(key)) return;
      existingKeys.add(id);
      state.news.unshift({
        id,
        title: String(raw.title).trim(),
        summary: String(raw.summary || raw.content || '').trim(),
        url: String(raw.url || raw.link || '').trim(),
        source: String(raw.source || '资讯推送').trim(),
        publishedAt: raw.publishedAt ? new Date(raw.publishedAt).getTime() || Date.now() : Date.now(),
        read: Boolean(raw.read),
        saved: Boolean(raw.saved)
      });
      added++;
    });
    // Keep latest 100 items
    if (state.news.length > 100) {
      state.news = state.news.slice(0, 100);
    }
    return added;
  }

  function updateNewsPushSnippet() {
    const gid = syncConfig.gistId || '<你的_GIST_ID>';
    const tok = syncConfig.token ? '<你的_GITHUB_TOKEN>' : '<你的_GITHUB_TOKEN>';
    const samplePayload = JSON.stringify([
      {
        id: 'news_' + todayISO(),
        title: '今日重点资讯标题',
        summary: '这里放推送摘要内容...',
        url: 'https://example.com',
        source: '每日早报',
        publishedAt: new Date().toISOString()
      }
    ]);
    els.newsPushSnippet.value = `curl -X PATCH https://api.github.com/gists/${gid} \\\n  -H "Authorization: Bearer ${tok}" \\\n  -H "Accept: application/vnd.github+json" \\\n  -d '{"files":{"${NEWS_GIST_FILENAME}":{"content":${JSON.stringify(
      samplePayload
    )}}}}'`;
  }

  function formatRelativeTime(ts) {
    if (!ts) return '';
    const diffMin = Math.floor((Date.now() - ts) / 60000);
    if (diffMin < 1) return '刚刚';
    if (diffMin < 60) return `${diffMin} 分钟前`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr} 小时前`;
    return toISODate(ts).slice(5);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderRichInline(text) {
    return escapeHtml(text)
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');
  }

  function renderNewsMarkdown(summary) {
    const lines = String(summary || '').split(/\r?\n/);
    const htmlParts = [];
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line === '---') continue;
      if (line.startsWith('>')) {
        const quoteText = line.replace(/^>\s*/, '');
        htmlParts.push(`<blockquote class="news-quote">${renderRichInline(quoteText)}</blockquote>`);
      } else if (/^[-*•]\s+/.test(line)) {
        const itemText = line.replace(/^[-*•]\s+/, '');
        htmlParts.push(`<div class="news-bullet">${renderRichInline(itemText)}</div>`);
      } else {
        htmlParts.push(`<p>${renderRichInline(line)}</p>`);
      }
    }
    return htmlParts.join('');
  }

  function extractEnglishSentence(item) {
    const title = String(item.title || '');
    const summary = String(item.summary || '');
    const isEnglishCard = /英语|English/i.test(title);
    // Try quoted English text first: "..." or “...”
    const quoteMatch = summary.match(/["“]([A-Za-z][A-Za-z0-9\s,'’.;:!?-]{6,})["”]/);
    if (quoteMatch) return quoteMatch[1].trim();
    if (!isEnglishCard) return '';
    // Fallback: first line that is mostly English letters
    for (const rawLine of summary.split(/\r?\n/)) {
      const cleaned = rawLine.replace(/^[>\-*•\s]+/, '').replace(/\s*[—–-]+\s*[A-Za-z.\s]+$/, '').trim();
      const latinCount = (cleaned.match(/[A-Za-z]/g) || []).length;
      if (latinCount >= 12 && latinCount / Math.max(1, cleaned.length) > 0.5) {
        return cleaned;
      }
    }
    return '';
  }

  let activeSpeechBtn = null;
  let cachedVoices = [];
  let speechStartTimer = null;

  const VOICE_PREF_KEY = 'flowboard_zh_voice_v1';

  function loadVoicesList() {
    if (!('speechSynthesis' in window)) return [];
    const list = window.speechSynthesis.getVoices() || [];
    if (list.length > 0) {
      cachedVoices = list;
      populateChineseVoiceSelect(list);
    }
    return cachedVoices;
  }

  function rankChineseVoice(v) {
    const name = `${v.name} ${v.voiceURI || ''}`;
    let score = 0;
    if (/zh[-_]CN/i.test(v.lang)) score += 30;
    else if (/zh[-_](SG|Hans)/i.test(v.lang)) score += 20;
    else if (/zh/i.test(v.lang)) score += 10;
    if (/Natural|Online|Neural|Premium|Enhanced|Siri/i.test(name)) score += 60;
    if (/Xiaoxiao|Yunxi|Xiaoyi|Yunjian|Google 普通话/i.test(name)) score += 50;
    if (/Tingting|Ting-Ting|Li-Mu|Yu-shu|Mei-Jia/i.test(name)) score += 25;
    if (/Compact/i.test(name)) score -= 20;
    return score;
  }

  function getSortedChineseVoices(voices) {
    const list = voices && voices.length ? voices : cachedVoices;
    return list
      .filter(v => /^zh/i.test(v.lang))
      .sort((a, b) => rankChineseVoice(b) - rankChineseVoice(a));
  }

  function populateChineseVoiceSelect(voices) {
    if (!els || !els.newsVoiceSelect) return;
    const zhVoices = getSortedChineseVoices(voices);
    const saved = localStorage.getItem(VOICE_PREF_KEY) || '';
    els.newsVoiceSelect.innerHTML = '';

    if (zhVoices.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = '默认中文语音';
      els.newsVoiceSelect.appendChild(opt);
      return;
    }

    zhVoices.forEach(v => {
      const opt = document.createElement('option');
      opt.value = v.name;
      opt.textContent = v.name.replace(/Microsoft |Google |Apple /g, '').slice(0, 18);
      els.newsVoiceSelect.appendChild(opt);
    });

    if (saved && zhVoices.some(v => v.name === saved)) {
      els.newsVoiceSelect.value = saved;
    } else {
      els.newsVoiceSelect.value = zhVoices[0].name;
    }
  }

  if ('speechSynthesis' in window) {
    loadVoicesList();
    if (typeof window.speechSynthesis.addEventListener === 'function') {
      window.speechSynthesis.addEventListener('voiceschanged', loadVoicesList);
    } else {
      window.speechSynthesis.onvoiceschanged = loadVoicesList;
    }
  }

  function ensureVoicesLoaded(timeoutMs = 400) {
    const existing = loadVoicesList();
    if (existing.length > 0 || !('speechSynthesis' in window)) {
      return Promise.resolve(existing);
    }
    return new Promise(resolve => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolve(loadVoicesList());
      };
      const timerId = setTimeout(finish, timeoutMs);
      const onChange = () => {
        if (loadVoicesList().length > 0) {
          clearTimeout(timerId);
          finish();
        }
      };
      if (typeof window.speechSynthesis.addEventListener === 'function') {
        window.speechSynthesis.addEventListener('voiceschanged', onChange, { once: true });
      }
    });
  }

  function pickEnglishVoice(voices) {
    const list = voices && voices.length ? voices : loadVoicesList();
    const novelty = /Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox/i;
    const cleanEn = list.filter(v => /^en[-_]/i.test(v.lang) && !novelty.test(v.name));
    const preferred = [
      'Samantha',
      'Google US English',
      'Daniel',
      'Karen',
      'Moira',
      'Alex',
      'Google UK English Female',
      'Google UK English Male'
    ];
    for (const name of preferred) {
      const found = cleanEn.find(v => v.name.includes(name));
      if (found) return found;
    }
    return cleanEn.find(v => /^en[-_]US/i.test(v.lang)) || cleanEn[0] || list.find(v => /^en/i.test(v.lang)) || null;
  }

  function pickChineseVoice(voices) {
    const zhList = getSortedChineseVoices(voices);
    if (zhList.length === 0) return null;
    const preferredName = (els.newsVoiceSelect && els.newsVoiceSelect.value) || localStorage.getItem(VOICE_PREF_KEY) || '';
    if (preferredName) {
      const exact = zhList.find(v => v.name === preferredName);
      if (exact) return exact;
    }
    return zhList[0];
  }

  function newsSectionRank(item) {
    const title = String(item.title || '');
    const orderRules = [
      /国内动态|国内资讯/,
      /国际动态|国际资讯/,
      /商业|效率/,
      /认知|健康/,
      /思维模型/,
      /人文思想|好书微读/,
      /英语好句|English/i,
      /书中金句|金句/
    ];
    for (let i = 0; i < orderRules.length; i++) {
      if (orderRules[i].test(title)) return i;
    }
    const m = String(item.id || '').match(/_(\d+)$/);
    return m ? 20 + Number(m[1]) : 99;
  }

  function sortNewsItemsNaturalOrder(items) {
    return [...items].sort((a, b) => {
      const ra = newsSectionRank(a);
      const rb = newsSectionRank(b);
      if (ra !== rb) return ra - rb;
      return (a.publishedAt || 0) - (b.publishedAt || 0);
    });
  }

  function cleanTextForSpeech(raw) {
    return String(raw || '')
      .replace(/https?:\/\/\S+/g, '')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\/[^/\n]{1,30}\//g, ' ') // strip IPA phonetics like /ˈsɪm.pəl/
      .replace(/^[>\-*•#]+\s*/gm, '')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F1E6}-\u{1F1FF}]/gu, '') // strip emojis & flags
      .replace(/\s+/g, ' ')
      .trim();
  }

  function splitIntoSpeechChunks(text, maxLen = 78) {
    const cleaned = cleanTextForSpeech(text);
    if (!cleaned) return [];
    const sentences = cleaned.split(/(?<=[。！？!?；;])\s*/).filter(Boolean);
    const chunks = [];
    let buf = '';
    for (const s of sentences) {
      if ((buf + s).length <= maxLen) {
        buf += s;
      } else {
        if (buf) chunks.push(buf.trim());
        if (s.length <= maxLen) {
          buf = s;
        } else {
          // Hard split very long clauses by comma
          const sub = s.split(/(?<=[，,])\s*/).filter(Boolean);
          let subBuf = '';
          for (const part of sub) {
            if ((subBuf + part).length <= maxLen) subBuf += part;
            else {
              if (subBuf) chunks.push(subBuf.trim());
              subBuf = part;
            }
          }
          buf = subBuf;
        }
      }
    }
    if (buf.trim()) chunks.push(buf.trim());
    return chunks;
  }

  // Mobile-safe sequential queue player for Today's News
  const newsPlayer = {
    queue: [], // [{ text, lang, sectionTitle, itemId }]
    index: 0,
    state: 'idle', // 'idle' | 'playing' | 'paused'
    runToken: 0,
    currentUtter: null
  };

  function getLatestDateNewsItems() {
    if (!state.news || state.news.length === 0) return { dateKey: '', items: [] };
    const todayStr = todayISO();
    const todayItems = state.news.filter(n => extractNewsDateKey(n) === todayStr);
    if (todayItems.length > 0) {
      return { dateKey: todayStr, items: todayItems };
    }
    // Fallback to the newest date available so clicking always works even before 07:12
    const newestDate = state.news
      .map(extractNewsDateKey)
      .sort((a, b) => b.localeCompare(a))[0];
    return {
      dateKey: newestDate || todayStr,
      items: state.news.filter(n => extractNewsDateKey(n) === newestDate)
    };
  }

  function buildTodayNewsSpeechQueue() {
    const { dateKey, items } = getLatestDateNewsItems();
    if (items.length === 0) return [];

    const ordered = sortNewsItemsNaturalOrder(items);

    const queue = [];
    const dateLabel = dateKey === todayISO() ? '今日资讯' : `${dateKey} 资讯`;
    queue.push({
      text: `开始为您播报${dateLabel}，共${ordered.length}个板块。`,
      lang: 'zh-CN',
      sectionTitle: dateLabel,
      itemId: null
    });

    ordered.forEach(item => {
      const sectionTitle = cleanTextForSpeech(
        String(item.title || '').replace(/\s*\(20\d{2}-\d{2}-\d{2}\)\s*$/, '')
      );
      if (sectionTitle) {
        queue.push({
          text: sectionTitle,
          lang: 'zh-CN',
          sectionTitle,
          itemId: item.id
        });
      }

      const rawLines = String(item.summary || '').split(/\r?\n/);
      rawLines.forEach(rawLine => {
        const line = rawLine.trim();
        if (!line || line === '---') return;

        // Detect English quote line so we switch cleanly to English voice
        const quoteMatch = line.match(/["“]([A-Za-z][A-Za-z0-9\s,'’.;:!?-]{6,})["”]/);
        if (quoteMatch) {
          queue.push({
            text: quoteMatch[1].trim(),
            lang: 'en-US',
            sectionTitle,
            itemId: item.id
          });
          return;
        }

        const chunks = splitIntoSpeechChunks(line, 78);
        chunks.forEach(chunk => {
          const latin = (chunk.match(/[A-Za-z]/g) || []).length;
          const lang = latin > 16 && latin / Math.max(1, chunk.length) > 0.55 ? 'en-US' : 'zh-CN';
          queue.push({
            text: chunk,
            lang,
            sectionTitle,
            itemId: item.id
          });
        });
      });
    });

    queue.push({
      text: '今日资讯播报完毕，祝你今天工作顺利。',
      lang: 'zh-CN',
      sectionTitle: '播报完毕',
      itemId: null
    });

    return queue;
  }

  function highlightReadingCard(itemId) {
    els.newsList.querySelectorAll('.news-item.reading-now').forEach(el => el.classList.remove('reading-now'));
    if (!itemId) return;
    const target = els.newsList.querySelector(`.news-item[data-news-id="${CSS.escape(itemId)}"]`);
    if (target) {
      target.classList.add('reading-now');
      target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  function updateNewsPlayerUI() {
    const isPlaying = newsPlayer.state === 'playing';
    const isPaused = newsPlayer.state === 'paused';

    if (isPlaying) {
      els.readTodayNewsBtn.textContent = '⏸ 暂停朗读';
    } else if (isPaused) {
      els.readTodayNewsBtn.textContent = '▶ 继续朗读';
    } else {
      els.readTodayNewsBtn.textContent = '🎧 一键朗读今日资讯';
    }

    els.newsPlayerNextBtn.hidden = newsPlayer.state === 'idle';
    els.newsPlayerStopBtn.hidden = newsPlayer.state === 'idle';
    els.newsPlayerStatus.hidden = newsPlayer.state === 'idle';

    if (newsPlayer.state !== 'idle' && newsPlayer.queue[newsPlayer.index]) {
      const cur = newsPlayer.queue[newsPlayer.index];
      const prefix = isPaused ? '已暂停' : '正在朗读';
      els.newsPlayerStatus.textContent = `${prefix}：${cur.sectionTitle} (${newsPlayer.index + 1}/${
        newsPlayer.queue.length
      })`;
      highlightReadingCard(cur.itemId);
    } else {
      highlightReadingCard(null);
    }
  }

  function stopTodayNewsPlayback() {
    newsPlayer.runToken++;
    newsPlayer.state = 'idle';
    newsPlayer.queue = [];
    newsPlayer.index = 0;
    newsPlayer.currentUtter = null;
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    updateNewsPlayerUI();
  }

  function speakQueueAtCurrentIndex(token) {
    if (token !== newsPlayer.runToken || newsPlayer.state !== 'playing') return;
    if (newsPlayer.index >= newsPlayer.queue.length) {
      stopTodayNewsPlayback();
      showToast('今日资讯朗读完毕 🎧');
      return;
    }

    const entry = newsPlayer.queue[newsPlayer.index];
    updateNewsPlayerUI();

    const voices = loadVoicesList();
    const voice = entry.lang === 'en-US' ? pickEnglishVoice(voices) : pickChineseVoice(voices);
    const rate = Number(els.newsReadRateSelect.value) || 1.0;

    const utter = new SpeechSynthesisUtterance(entry.text);
    utter.lang = voice ? voice.lang : entry.lang;
    utter.rate = entry.lang === 'en-US' ? Math.max(0.75, Math.min(1.05, rate * 0.95)) : rate;
    utter.pitch = 1.0;
    utter.volume = 1.0;
    if (voice) utter.voice = voice;

    // Retain reference to avoid Safari/Chrome garbage-collecting active utterance mid-speech
    newsPlayer.currentUtter = utter;

    utter.onend = () => {
      if (token !== newsPlayer.runToken || newsPlayer.state !== 'playing') return;
      newsPlayer.index++;
      // Small natural breathing pause between chunks
      setTimeout(() => speakQueueAtCurrentIndex(token), 160);
    };

    utter.onerror = () => {
      if (token !== newsPlayer.runToken || newsPlayer.state !== 'playing') return;
      newsPlayer.index++;
      speakQueueAtCurrentIndex(token);
    };

    window.speechSynthesis.speak(utter);
  }

  function toggleReadTodayNews() {
    if (!('speechSynthesis' in window)) {
      showToast('当前浏览器不支持语音朗读');
      return;
    }

    // Pause (chunk-based: 100% reliable on iOS Safari where native pause/resume freezes)
    if (newsPlayer.state === 'playing') {
      newsPlayer.runToken++;
      newsPlayer.state = 'paused';
      window.speechSynthesis.cancel();
      updateNewsPlayerUI();
      return;
    }

    // Resume from paused chunk synchronously inside click handler (iOS Safari gesture-safe)
    if (newsPlayer.state === 'paused' && newsPlayer.queue.length > 0) {
      stopEnglishSpeech();
      newsPlayer.state = 'playing';
      const token = ++newsPlayer.runToken;
      speakQueueAtCurrentIndex(token);
      return;
    }

    // Start fresh synchronously inside click handler (critical for iOS Safari audio unlock!)
    stopEnglishSpeech();
    const queue = buildTodayNewsSpeechQueue();
    if (queue.length === 0) {
      showToast('暂无可朗读的资讯内容');
      return;
    }

    window.speechSynthesis.cancel();
    newsPlayer.queue = queue;
    newsPlayer.index = 0;
    newsPlayer.state = 'playing';
    const token = ++newsPlayer.runToken;
    speakQueueAtCurrentIndex(token);
  }

  function stopEnglishSpeech() {
    clearTimeout(speechStartTimer);
    speechStartTimer = null;
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (activeSpeechBtn) {
      activeSpeechBtn.classList.remove('playing');
      activeSpeechBtn = null;
    }
  }

  async function speakEnglish(text, rate = 1.0, btnEl = null) {
    if (!('speechSynthesis' in window)) {
      showToast('当前浏览器不支持语音朗读');
      return;
    }
    const wasSameBtn = activeSpeechBtn === btnEl && (window.speechSynthesis.speaking || speechStartTimer);
    const needCancelDelay = window.speechSynthesis.speaking || window.speechSynthesis.pending;
    if (newsPlayer.state !== 'idle') stopTodayNewsPlayback();
    stopEnglishSpeech();
    if (wasSameBtn) return;

    const voices = await ensureVoicesLoaded(400);
    const voice = pickEnglishVoice(voices);

    const startSpeak = () => {
      speechStartTimer = null;
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = voice ? voice.lang : 'en-US';
      utter.rate = rate;
      utter.pitch = 1.0;
      utter.volume = 1.0;
      if (voice) utter.voice = voice;

      if (btnEl) {
        activeSpeechBtn = btnEl;
        btnEl.classList.add('playing');
      }
      utter.onend = () => {
        if (btnEl) btnEl.classList.remove('playing');
        if (activeSpeechBtn === btnEl) activeSpeechBtn = null;
      };
      utter.onerror = () => {
        if (btnEl) btnEl.classList.remove('playing');
        if (activeSpeechBtn === btnEl) activeSpeechBtn = null;
      };
      window.speechSynthesis.speak(utter);
    };

    if (needCancelDelay) {
      speechStartTimer = setTimeout(startSpeak, 80);
    } else {
      startSpeak();
    }
  }

  function extractNewsDateKey(item) {
    const m = String(item.title || '').match(/(20\d{2}-\d{2}-\d{2})/);
    if (m) return m[1];
    return toISODate(item.publishedAt || Date.now());
  }

  function renderNews() {
    const unreadCount = state.news.filter(n => !n.read).length;
    els.newsUnreadBadge.hidden = unreadCount === 0;
    els.newsUnreadBadge.textContent = unreadCount > 99 ? '99+' : String(unreadCount);

    const sources = [];
    if (syncConfig.token && syncConfig.gistId) sources.push('Gist 云推送');
    if (state.newsFeedUrl) sources.push('外部订阅');
    els.newsSourceStatus.textContent = sources.length ? sources.join(' + ') : '本地';

    const list = state.news
      .filter(n => {
        if (ui.newsFilter === 'unread') return !n.read;
        if (ui.newsFilter === 'saved') return n.saved;
        return true;
      })
      .sort((a, b) => (b.publishedAt || 0) - (a.publishedAt || 0));

    els.newsList.innerHTML = '';
    if (list.length === 0) {
      els.newsList.innerHTML = '<div class="empty-state">暂无匹配的资讯</div>';
      return;
    }

    // Group news by date (newest date first)
    const groups = new Map();
    list.forEach(item => {
      const dt = extractNewsDateKey(item);
      if (!groups.has(dt)) groups.set(dt, []);
      groups.get(dt).push(item);
    });

    const todayStr = todayISO();
    const yesterdayStr = todayISO(-1);
    const sortedDates = Array.from(groups.keys()).sort((a, b) => b.localeCompare(a));

    sortedDates.forEach((dt, groupIdx) => {
      const items = sortNewsItemsNaturalOrder(groups.get(dt));
      const groupEl = document.createElement('div');
      // Expand newest date group by default; collapse older dates when multiple days exist
      const shouldCollapse = groupIdx > 0 && sortedDates.length > 1;
      groupEl.className = `news-date-group ${shouldCollapse ? 'collapsed' : ''}`;

      const dateLabel =
        dt === todayStr ? `今天 · ${dt}` : dt === yesterdayStr ? `昨天 · ${dt}` : dt;
      const unreadInGroup = items.filter(x => !x.read).length;

      const headerEl = document.createElement('div');
      headerEl.className = 'news-date-header';
      headerEl.innerHTML = `
        <span>${dateLabel}（${items.length} 个板块${unreadInGroup ? ` · ${unreadInGroup} 未读` : ''}）</span>
        <span>${shouldCollapse ? '展开 ▾' : '收起 ▴'}</span>
      `;
      headerEl.onclick = () => {
        const collapsed = groupEl.classList.toggle('collapsed');
        headerEl.lastElementChild.textContent = collapsed ? '展开 ▾' : '收起 ▴';
      };

      const bodyEl = document.createElement('div');
      bodyEl.className = 'news-date-body';

      items.forEach(item => {
        const card = document.createElement('article');
        card.className = `news-item ${item.read ? 'read' : 'unread'}`;
        card.dataset.newsId = item.id;

        const top = document.createElement('div');
        top.className = 'news-item-top';

        const cleanTitle = String(item.title || '').replace(/\s*\(20\d{2}-\d{2}-\d{2}\)\s*$/, '');
        const titleEl = item.url ? document.createElement('a') : document.createElement('div');
        titleEl.className = 'news-item-title';
        titleEl.textContent = cleanTitle;
        if (item.url) {
          titleEl.href = item.url;
          titleEl.target = '_blank';
          titleEl.rel = 'noopener';
          titleEl.onclick = () => {
            if (!item.read) {
              item.read = true;
              saveState();
              renderNews();
            }
          };
        }
        top.appendChild(titleEl);
        card.appendChild(top);

        if (item.summary) {
          const sum = document.createElement('div');
          sum.className = 'news-item-summary';
          sum.innerHTML = renderNewsMarkdown(item.summary);
          card.appendChild(sum);
        }

        const englishText = extractEnglishSentence(item);
        if (englishText) {
          const speechBar = document.createElement('div');
          speechBar.className = 'news-speech-bar';

          const normalBtn = document.createElement('button');
          normalBtn.type = 'button';
          normalBtn.className = 'news-speech-btn';
          normalBtn.textContent = '🔊 正常朗读';
          normalBtn.onclick = () => speakEnglish(englishText, 0.98, normalBtn);

          const slowBtn = document.createElement('button');
          slowBtn.type = 'button';
          slowBtn.className = 'news-speech-btn';
          slowBtn.textContent = '🐢 慢速跟读';
          slowBtn.onclick = () => speakEnglish(englishText, 0.72, slowBtn);

          const stopBtn = document.createElement('button');
          stopBtn.type = 'button';
          stopBtn.className = 'news-speech-btn';
          stopBtn.textContent = '⏹ 停止';
          stopBtn.onclick = stopEnglishSpeech;

          const hint = document.createElement('span');
          hint.className = 'news-speech-hint';
          hint.textContent = '支持跟读练发音';

          speechBar.appendChild(normalBtn);
          speechBar.appendChild(slowBtn);
          speechBar.appendChild(stopBtn);
          speechBar.appendChild(hint);
          card.appendChild(speechBar);
        }

        const footer = document.createElement('div');
        footer.className = 'news-item-footer';

        const meta = document.createElement('div');
        meta.className = 'news-item-meta';
        meta.innerHTML = `<span class="badge">${escapeHtml(item.source || '资讯')}</span><span>${formatRelativeTime(
          item.publishedAt
        )}</span>`;

        const actions = document.createElement('div');
        actions.className = 'news-item-actions';

        const toTaskBtn = document.createElement('button');
        toTaskBtn.className = 'col-action-btn copy-btn';
        toTaskBtn.textContent = '+ 转任务';
        toTaskBtn.title = '一键转为「待办箱」任务卡片';
        toTaskBtn.onclick = () => {
          pushUndoSnapshot();
          state.tasks.unshift({
            id: createId(),
            boardId: state.activeBoardId,
            title: cleanTitle,
            desc: [item.summary, item.url ? `原文链接：${item.url}` : ''].filter(Boolean).join('\n\n'),
            column: 'backlog',
            priority: 'p2',
            mit: false,
            due: '',
            recurrence: 'none',
            tags: ['资讯'],
            subtasks: [],
            pomodoros: 0,
            estPomodoros: 0,
            createdAt: Date.now(),
            completedAt: null
          });
          item.read = true;
          saveState();
          render();
          showToast('已转入「待办箱」');
        };

        const saveBtn = document.createElement('button');
        saveBtn.className = `col-action-btn ${item.saved ? 'star-active' : ''}`;
        saveBtn.textContent = item.saved ? '★' : '☆';
        saveBtn.title = item.saved ? '取消收藏' : '收藏资讯';
        saveBtn.onclick = () => {
          item.saved = !item.saved;
          saveState();
          renderNews();
        };

        const readBtn = document.createElement('button');
        readBtn.className = 'col-action-btn';
        readBtn.textContent = item.read ? '标未读' : '已读';
        readBtn.onclick = () => {
          item.read = !item.read;
          saveState();
          renderNews();
        };

        const delBtn = document.createElement('button');
        delBtn.className = 'col-action-btn';
        delBtn.innerHTML = '&times;';
        delBtn.title = '删除此条资讯';
        delBtn.onclick = () => {
          state.news = state.news.filter(x => x.id !== item.id);
          saveState();
          renderNews();
        };

        actions.appendChild(toTaskBtn);
        actions.appendChild(saveBtn);
        actions.appendChild(readBtn);
        actions.appendChild(delBtn);

        footer.appendChild(meta);
        footer.appendChild(actions);
        card.appendChild(footer);
        bodyEl.appendChild(card);
      });

      groupEl.appendChild(headerEl);
      groupEl.appendChild(bodyEl);
      els.newsList.appendChild(groupEl);
    });
  }

  async function refreshNews(silent = false) {
    let totalAdded = 0;

    // 1. Pull from GitHub Gist flowboard-news.json
    if (syncConfig.token && syncConfig.gistId) {
      try {
        const gist = await gistRequest(`https://api.github.com/gists/${syncConfig.gistId}`, 'GET');
        const newsFile = gist.files && gist.files[NEWS_GIST_FILENAME];
        if (newsFile && newsFile.content) {
          const parsed = JSON.parse(newsFile.content);
          totalAdded += mergeIncomingNews(Array.isArray(parsed) ? parsed : parsed.items || []);
        }
      } catch {
        if (!silent) showToast('从 Gist 拉取资讯失败');
      }
    }

    // 2. Pull from external JSON Feed URL
    if (state.newsFeedUrl) {
      try {
        const res = await fetch(state.newsFeedUrl);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const parsed = await res.json();
        totalAdded += mergeIncomingNews(Array.isArray(parsed) ? parsed : parsed.items || []);
      } catch {
        if (!silent) showToast('外部资讯链接拉取失败（请确认支持 CORS 且返回 JSON）');
      }
    }

    if (totalAdded > 0) {
      saveState();
      renderNews();
      showToast(`更新了 ${totalAdded} 条新资讯 📰`);
    } else if (!silent) {
      showToast('资讯已是最新');
    }
  }

  function openNewsDrawer() {
    els.newsFeedUrlInput.value = state.newsFeedUrl || '';
    updateNewsPushSnippet();
    renderNews();
    els.newsDrawerBackdrop.hidden = false;
  }

  function closeNewsDrawer() {
    stopEnglishSpeech();
    stopTodayNewsPlayback();
    els.newsDrawerBackdrop.hidden = true;
  }

  els.newsBtn.addEventListener('click', openNewsDrawer);
  els.closeNewsBtn.addEventListener('click', closeNewsDrawer);
  els.newsDrawerBackdrop.addEventListener('click', e => {
    if (e.target === els.newsDrawerBackdrop) closeNewsDrawer();
  });

  els.newsConfigToggleBtn.addEventListener('click', () => {
    els.newsConfigPanel.hidden = !els.newsConfigPanel.hidden;
    updateNewsPushSnippet();
  });

  els.newsWideBtn.addEventListener('click', () => {
    els.newsDrawer.classList.toggle('wide');
  });

  els.newsRefreshBtn.addEventListener('click', () => refreshNews(false));

  els.saveNewsUrlBtn.addEventListener('click', () => {
    state.newsFeedUrl = els.newsFeedUrlInput.value.trim();
    saveState();
    renderNews();
    showToast(state.newsFeedUrl ? '已保存资讯订阅地址，正在拉取...' : '已清空外部订阅地址');
    if (state.newsFeedUrl) refreshNews(false);
  });

  els.copyPushCurlBtn.addEventListener('click', () => {
    copyText(els.newsPushSnippet.value, '已复制推送接入脚本！');
  });

  els.addManualNewsBtn.addEventListener('click', () => {
    const title = els.manualNewsTitleInput.value.trim();
    if (!title) return;
    mergeIncomingNews([
      {
        id: createId('n'),
        title,
        url: els.manualNewsUrlInput.value.trim(),
        source: '手动收藏',
        publishedAt: Date.now()
      }
    ]);
    els.manualNewsTitleInput.value = '';
    els.manualNewsUrlInput.value = '';
    saveState();
    renderNews();
    showToast('已添加到资讯列表');
  });

  els.newsFilterTabs.addEventListener('click', e => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    ui.newsFilter = btn.dataset.filter;
    els.newsFilterTabs.querySelectorAll('.seg-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    renderNews();
  });

  els.markAllReadBtn.addEventListener('click', () => {
    state.news.forEach(n => (n.read = true));
    saveState();
    renderNews();
    showToast('已全部标为已读');
  });

  els.readTodayNewsBtn.addEventListener('click', toggleReadTodayNews);

  els.newsPlayerNextBtn.addEventListener('click', () => {
    if (newsPlayer.state === 'idle') return;
    newsPlayer.runToken++;
    window.speechSynthesis.cancel();
    newsPlayer.index = Math.min(newsPlayer.queue.length - 1, newsPlayer.index + 1);
    if (newsPlayer.state === 'playing') {
      const token = ++newsPlayer.runToken;
      speakQueueAtCurrentIndex(token);
    } else {
      updateNewsPlayerUI();
    }
  });

  els.newsPlayerStopBtn.addEventListener('click', stopTodayNewsPlayback);

  els.newsVoiceSelect.addEventListener('change', () => {
    localStorage.setItem(VOICE_PREF_KEY, els.newsVoiceSelect.value);
    if (newsPlayer.state === 'playing') {
      newsPlayer.runToken++;
      window.speechSynthesis.cancel();
      const token = ++newsPlayer.runToken;
      speakQueueAtCurrentIndex(token);
    }
  });

  els.newsReadRateSelect.addEventListener('change', () => {
    if (newsPlayer.state === 'playing') {
      newsPlayer.runToken++;
      window.speechSynthesis.cancel();
      const token = ++newsPlayer.runToken;
      speakQueueAtCurrentIndex(token);
    }
  });

  // Local File System Access Sync
  els.fileSyncBtn.addEventListener('click', async () => {
    if (!window.showSaveFilePicker) {
      showToast('当前浏览器不支持本地文件直连，请用 Chrome/Edge 或使用导出备份');
      return;
    }
    try {
      fileHandle = await window.showSaveFilePicker({
        suggestedName: 'flowboard-data.json',
        types: [{ description: 'JSON 数据文件', accept: { 'application/json': ['.json'] } }]
      });
      await syncToLocalFile();
      showToast(`已绑定本地文件：${fileHandle.name}，后续修改自动落盘`);
    } catch {
      // User cancelled picker
    }
  });

  // Export & Import
  els.exportBtn.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `flowboard-backup-${todayISO()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('已导出 JSON 备份');
  });

  els.importBtn.addEventListener('click', () => els.importFileInput.click());
  els.importFileInput.addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        pushUndoSnapshot();
        state = normalizeState(JSON.parse(reader.result));
        saveState();
        applyTheme();
        render();
        showToast(`成功导入 ${state.tasks.length} 条活跃任务与 ${state.archive.length} 条归档`);
      } catch {
        undoStack.pop();
        updateUndoBtn();
        showToast('导入失败：JSON 格式不正确');
      }
      els.importFileInput.value = '';
    };
    reader.readAsText(file);
  });

  // Misc buttons
  els.newTaskBtn.addEventListener('click', () => openTaskModal(null, 'today'));
  els.undoBtn.addEventListener('click', undo);
  els.themeToggleBtn.addEventListener('click', toggleTheme);
  els.shortcutsBtn.addEventListener('click', () => (els.shortcutsModalBackdrop.hidden = false));
  els.closeShortcutsBtn.addEventListener('click', () => (els.shortcutsModalBackdrop.hidden = true));
  els.shortcutsModalBackdrop.addEventListener('click', e => {
    if (e.target === els.shortcutsModalBackdrop) els.shortcutsModalBackdrop.hidden = true;
  });

  // Global keyboard shortcuts
  document.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      const tag = document.activeElement.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
        e.preventDefault();
        undo();
        return;
      }
    }

    const tag = document.activeElement.tagName;
    const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

    if (e.key === 'Escape') {
      if (!els.zenOverlay.hidden) closeZenMode();
      else if (!els.newsDrawerBackdrop.hidden) closeNewsDrawer();
      else if (!els.taskModalBackdrop.hidden) closeTaskModal();
      else if (!els.okrModalBackdrop.hidden) closeOkrModal();
      else if (!els.productLogModalBackdrop.hidden) closeProductLogModal();
      else if (!els.productImportModalBackdrop.hidden) closeProductImportModal();
      else if (!els.productModalBackdrop.hidden) closeProductModal();
      else if (!els.reviewModalBackdrop.hidden) els.reviewModalBackdrop.hidden = true;
      else if (!els.archiveModalBackdrop.hidden) els.archiveModalBackdrop.hidden = true;
      else if (!els.syncModalBackdrop.hidden) closeSyncModal();
      else if (!els.shortcutsModalBackdrop.hidden) els.shortcutsModalBackdrop.hidden = true;
      else if (document.activeElement === els.searchInput) els.searchInput.blur();
      return;
    }

    if (isTyping) return;

    const k = e.key.toLowerCase();
    if (k === 'n') {
      e.preventDefault();
      openTaskModal(null, 'today');
    } else if (e.key === '/') {
      e.preventDefault();
      els.searchInput.focus();
    } else if (k === 't') {
      e.preventDefault();
      toggleTheme();
    } else if (k === 'z') {
      e.preventDefault();
      if (els.zenOverlay.hidden) openZenMode();
      else closeZenMode();
    } else if (k === 'r') {
      e.preventDefault();
      openReviewModal('today');
    } else if (k === 'i') {
      e.preventDefault();
      if (els.newsDrawerBackdrop.hidden) openNewsDrawer();
      else closeNewsDrawer();
    } else if (e.key === ' ') {
      e.preventDefault();
      toggleTimer();
    } else if (e.key === '?') {
      e.preventDefault();
      els.shortcutsModalBackdrop.hidden = !els.shortcutsModalBackdrop.hidden;
    }
  });

  function render() {
    renderBoardTabs();
    renderStats();
    renderTagFilters();
    renderWorkspace();
    renderNews();
    updateUndoBtn();
  }

  // Init
  applyTheme();
  renderDate();
  updateClockDisplay();
  updateCloudSyncUI();
  populateChineseVoiceSelect(loadVoicesList());
  if (syncConfig.token && syncConfig.gistId) {
    render();
    lastAutoPullAt = Date.now();
    // Pull cloud state FIRST before promoting due tasks or archiving past done items
    pullFromGist({ force: false, silent: true }).finally(() => {
      const p = autoPromoteDueTasks(false);
      const a = autoArchivePastDoneTasks(false);
      if (p > 0 || a > 0) render();
    });
  } else {
    autoPromoteDueTasks(false);
    autoArchivePastDoneTasks(false);
    render();
    if (state.newsFeedUrl) refreshNews(true);
  }
})();
