/* Daily "禅道看板" card. The sibling export_daily_tasks.py writes one JSON
 * document per day under 禅道看板/data/, plus an index.json of days that have
 * records. This module only reads those files: a missing file is a normal
 * state, not an error, and every DOM node is created without markup strings.
 * The card reuses the Tasks card's kanban classes so both look identical. */
var carrotDailyKanbanDataDir = '禅道看板/data/';
var carrotDailyKanbanSourceDir = '禅道看板/源文件/';

function carrotDailyKanbanObsidian() {
  return require('obsidian');
}
function carrotDailyKanbanPad(value) {
  return value < 10 ? `0${value}` : String(value);
}
function carrotDailyKanbanFormatDate(date) {
  return `${date.getFullYear()}-${carrotDailyKanbanPad(date.getMonth() + 1)}-${carrotDailyKanbanPad(date.getDate())}`;
}
function carrotDailyKanbanToday() {
  return carrotDailyKanbanFormatDate(new Date());
}
function carrotDailyKanbanParseDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (!Number.isFinite(date.getTime()) || date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return carrotDailyKanbanFormatDate(date);
}
function carrotDailyKanbanShiftDate(value, days) {
  const parsed = carrotDailyKanbanParseDate(value);
  if (!parsed) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(parsed);
  return carrotDailyKanbanFormatDate(new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
}
function carrotDailyKanbanMonthDay(value) {
  return String(value ?? '').slice(5);
}
function carrotDailyKanbanHours(value) {
  if (value == null || value === '') return '—';
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  return `${Math.round(number * 100) / 100}h`;
}
/* The export writes the raw hash (8 chars today, sometimes 7) and joins several
 * commits from one task with single spaces. Show the value as exported instead
 * of truncating it: slicing to 7 hid the last character of every real hash.
 * Several hashes collapse to the first one plus a "+N" counter. */
function carrotDailyKanbanCommitText(value) {
  const parts = String(value ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '';
  return parts.length > 1 ? `${parts[0]} +${parts.length - 1}` : parts[0];
}
function carrotDailyKanbanShortError(error) {
  let text = String(error && error.message ? error.message : error ?? '').replace(/^Error:\s*/, '').replace(/\s+/g, ' ').trim();
  if (!text) text = '未知错误';
  return text.length > 120 ? `${text.slice(0, 117)}…` : text;
}
async function carrotDailyKanbanReadJson(app, path) {
  let text;
  try {
    text = await app.vault.adapter.read(path);
  } catch {
    // A day without data is the normal state, including a brand-new vault.
    return {missing: true};
  }
  try {
    return {data: JSON.parse(text)};
  } catch (error) {
    return {failed: {path, reason: carrotDailyKanbanShortError(error)}};
  }
}
function carrotDailyKanbanShouldRedraw(change) {
  const path = change && ((change.file && change.file.path) || change.oldPath || '');
  return typeof path === 'string' && path.indexOf('禅道看板/') === 0;
}
function carrotDailyKanbanCount(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : fallback;
}
function carrotDailyKanbanGroupTasks(day) {
  const tasks = Array.isArray(day && day.tasks) ? day.tasks.filter(task => task && typeof task === 'object') : [];
  const columns = Array.isArray(day && day.columns) ? day.columns.filter(column => column && typeof column === 'object') : [];
  const groups = new Map();
  const ordered = [];
  const ensure = (key, label, source) => {
    if (groups.has(key)) return groups.get(key);
    const group = {key, label, source, tasks: []};
    groups.set(key, group);
    ordered.push(group);
    return group;
  };
  // The exported columns array is the authoritative order; never re-sort it.
  for (const column of columns) {
    const key = String(column.key ?? column.label ?? '');
    ensure(key, String(column.label ?? column.key ?? key), column);
  }
  for (const task of tasks) {
    const key = String(task.bucket ?? task.code ?? '');
    ensure(key, key, null).tasks.push(task);
  }
  return ordered.map(group => {
    const source = group.source;
    const taskHours = group.tasks.reduce((total, task) => total + (Number.isFinite(Number(task.hours)) ? Number(task.hours) : 0), 0);
    // Prefer the exported per-column totals; they remain right even when a task
    // has no hours recorded. Derived columns fall back to their own tasks.
    return {
      key: group.key,
      label: group.label,
      source: group.source,
      tasks: group.tasks,
      count: source ? carrotDailyKanbanCount(source.tasks, group.tasks.length) : group.tasks.length,
      hours: source ? carrotDailyKanbanCount(source.hours, taskHours) : taskHours
    };
  });
}
function carrotDailyKanbanCreateEmpty(parent, message) {
  const {setIcon} = carrotDailyKanbanObsidian();
  const box = parent.createDiv('hearth-card-empty hearth-daily-kanban-empty');
  setIcon(box.createDiv('hearth-card-empty-icon'), 'clipboard-list');
  box.createDiv({cls: 'hearth-card-empty-text', text: message});
  return box;
}
function carrotDailyKanbanCreateItem(parent, task, open) {
  // A plain div with button semantics, never a <button>: Obsidian's global
  // button rule pins height/min-height and centres content, which clipped the
  // three text rows of every item to a 32px strip.
  const item = parent.createEl('div', {
    cls: 'hearth-kanban-card hearth-daily-kanban-item',
    attr: {role: 'button', tabindex: '0'}
  });
  item.createDiv({cls: 'hearth-daily-kanban-item-title', text: String(task.title || '（未命名任务）')});
  if (task.repo) {
    const meta = item.createDiv('hearth-daily-kanban-item-meta');
    meta.createSpan({cls: 'hearth-daily-kanban-repo', text: String(task.repo)});
    if (task.commit) meta.createEl('code', {cls: 'hearth-daily-kanban-commit', text: carrotDailyKanbanCommitText(task.commit)});
  } else if (task.note) {
    item.createDiv({cls: 'hearth-daily-kanban-item-meta'}).createSpan({cls: 'hearth-daily-kanban-note', text: String(task.note)});
  }
  item.createSpan({cls: 'hearth-daily-kanban-hours', text: task.hours == null ? '—' : carrotDailyKanbanHours(task.hours)});
  const activate = () => open(task);
  item.addEventListener('click', activate);
  // Enter and Space are the two keys a real button would fire on; Space must
  // not also scroll the dashboard.
  item.addEventListener('keydown', event => {
    const key = event && event.key;
    if (key !== 'Enter' && key !== ' ' && key !== 'Spacebar') return;
    if (typeof event.preventDefault === 'function') event.preventDefault();
    activate();
  });
  return item;
}
function carrotRenderDailyKanban(ctx, card, bodyEl, component) {
  const app = ctx.app;
  const {setIcon} = carrotDailyKanbanObsidian();
  const config = card.dailyKanban || (card.dailyKanban = {date: null});
  const pinned = carrotDailyKanbanParseDate(config.date);
  let selected = pinned || carrotDailyKanbanToday();
  let latestDate = null;
  let alive = true;
  let stamp = 0;
  if (component && typeof component.register === 'function') component.register(() => {
    alive = false;
  });

  const root = bodyEl.createDiv('hearth-daily-kanban');
  const head = root.createDiv('hearth-daily-kanban-head');
  const nav = head.createDiv('hearth-daily-kanban-nav');
  const previous = nav.createEl('button', {cls: 'hearth-daily-kanban-nav-btn', attr: {type: 'button', 'aria-label': '前一天'}, text: '‹'});
  const dateLabel = nav.createSpan({cls: 'hearth-daily-kanban-date'});
  const next = nav.createEl('button', {cls: 'hearth-daily-kanban-nav-btn', attr: {type: 'button', 'aria-label': '后一天'}, text: '›'});
  const picker = head.createEl('input', {cls: 'hearth-daily-kanban-picker', attr: {type: 'date', 'aria-label': '选择日期'}});
  const recent = head.createEl('button', {cls: 'hearth-daily-kanban-recent', attr: {type: 'button'}, text: '最近有记录'});
  const summary = head.createSpan({cls: 'hearth-daily-kanban-summary'});
  const refresh = head.createEl('button', {cls: 'hearth-daily-kanban-refresh', attr: {type: 'button', 'aria-label': '刷新', title: '刷新'}});
  setIcon(refresh, 'refresh-cw');
  const content = root.createDiv('hearth-daily-kanban-body');

  const openTask = task => {
    new CarrotDailyKanbanModal(app, task, selected).open();
  };

  async function paint() {
    const token = ++stamp;
    // Recompute "today" on every paint so a card left open across midnight
    // still labels the empty state correctly.
    const today = carrotDailyKanbanToday();
    dateLabel.setText(carrotDailyKanbanMonthDay(selected));
    picker.value = selected;
    summary.setText('');
    content.empty();
    const indexResult = await carrotDailyKanbanReadJson(app, `${carrotDailyKanbanDataDir}index.json`);
    const dayResult = await carrotDailyKanbanReadJson(app, `${carrotDailyKanbanDataDir}${selected}.json`);
    if (!alive || token !== stamp) return;

    const index = indexResult.data && typeof indexResult.data === 'object' ? indexResult.data : null;
    latestDate = index && typeof index.latest === 'string' ? index.latest : null;
    recent.disabled = !latestDate || latestDate === selected;

    const failed = dayResult.failed || (!dayResult.data && indexResult.failed ? indexResult.failed : null);
    if (failed) {
      carrotDailyKanbanCreateEmpty(content, `读取 ${failed.path} 失败：${failed.reason}`);
      return;
    }
    if (!dayResult.data) {
      if (indexResult.missing) {
        carrotDailyKanbanCreateEmpty(content, '未找到看板数据，请先运行 export_daily_tasks.py');
      } else if (selected === today) {
        carrotDailyKanbanCreateEmpty(content, `今天（${carrotDailyKanbanMonthDay(selected)}）没有提交记录`);
      } else {
        carrotDailyKanbanCreateEmpty(content, `${carrotDailyKanbanMonthDay(selected)} 没有记录`);
      }
      return;
    }

    const day = dayResult.data;
    const groups = carrotDailyKanbanGroupTasks(day);
    const tasks = Array.isArray(day.tasks) ? day.tasks : [];
    if (!groups.length) {
      carrotDailyKanbanCreateEmpty(content, selected === today
        ? `今天（${carrotDailyKanbanMonthDay(selected)}）没有提交记录`
        : `${carrotDailyKanbanMonthDay(selected)} 没有记录`);
      return;
    }
    const hours = Number.isFinite(Number(day.totals?.hours))
      ? Number(day.totals.hours)
      : tasks.reduce((total, task) => total + (Number.isFinite(Number(task.hours)) ? Number(task.hours) : 0), 0);
    const count = carrotDailyKanbanCount(day.totals?.tasks, tasks.length) || tasks.length;
    summary.setText(`${count} 条 · ${carrotDailyKanbanHours(hours)}`);

    const board = content.createDiv('hearth-kanban');
    for (const group of groups) {
      const column = board.createDiv('hearth-kanban-col');
      column.toggleClass('is-other-column', !!group.source?.isOther);
      const columnHead = column.createDiv('hearth-kanban-col-head');
      columnHead.createSpan({cls: 'hearth-kanban-col-title', text: group.label, attr: {title: group.label}});
      columnHead.createSpan({cls: 'hearth-kanban-col-count', text: `${group.count} 条 · ${carrotDailyKanbanHours(group.hours)}`});
      const columnBody = column.createDiv('hearth-kanban-col-body');
      for (const task of group.tasks) carrotDailyKanbanCreateItem(columnBody, task, openTask);
      if (!group.tasks.length) columnBody.createDiv({cls: 'hearth-daily-kanban-col-empty', text: '—'});
    }
  }

  previous.addEventListener('click', () => {
    selected = carrotDailyKanbanShiftDate(selected, -1) || selected;
    paint();
  });
  next.addEventListener('click', () => {
    selected = carrotDailyKanbanShiftDate(selected, 1) || selected;
    paint();
  });
  picker.addEventListener('change', () => {
    selected = carrotDailyKanbanParseDate(picker.value) || carrotDailyKanbanToday();
    paint();
  });
  recent.addEventListener('click', () => {
    if (!latestDate) return;
    selected = latestDate;
    paint();
  });
  refresh.addEventListener('click', () => paint());
  paint();
}
async function carrotDailyKanbanOpenSource(app, date) {
  const {Notice} = carrotDailyKanbanObsidian();
  const path = `${carrotDailyKanbanSourceDir}${date}-任务清单.md`;
  try {
    const file = app.vault.getAbstractFileByPath(path);
    if (!file) {
      new Notice(`找不到源文件：${path}`);
      return;
    }
    await app.workspace.getLeaf(true).openFile(file);
  } catch {
    new Notice(`无法打开源文件：${path}`);
  }
}
function carrotDailyKanbanCopyTitle(title) {
  const {Notice} = carrotDailyKanbanObsidian();
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(title).then(
        () => new Notice('已复制任务名'),
        () => new Notice('复制失败，请手动选择文本')
      );
      return;
    }
  } catch {}
  new Notice('当前环境不支持剪贴板，请手动复制');
}
function carrotDailyKanbanModalSection(content, label, text) {
  const section = content.createDiv('carrot-daily-kanban-modal-section');
  section.createDiv({cls: 'carrot-daily-kanban-modal-label', text: label});
  section.createEl('p', {cls: 'carrot-daily-kanban-modal-text', text: String(text == null || text === '' ? '—' : text)});
  return section;
}
var CarrotDailyKanbanModal = class extends require('obsidian').Modal {
  constructor(app, task, date) {
    super(app);
    this.task = task || {};
    this.taskDate = date || '';
    if (typeof carrotHomeStyleModal === 'function') carrotHomeStyleModal(this);
    this.modalEl.classList.add('carrot-daily-kanban-modal');
  }
  onOpen() {
    const details = this.task.details && typeof this.task.details === 'object' ? this.task.details : {};
    this.titleEl.setText(String(this.task.title || '任务详情'));
    const content = this.contentEl;
    content.addClass('carrot-daily-kanban-modal-content');
    carrotDailyKanbanModalSection(content, '内容', details['内容'] ?? this.task.note ?? '');
    carrotDailyKanbanModalSection(content, '提交', details['提交']);
    carrotDailyKanbanModalSection(content, '改动', details['改动']);
    const known = ['内容', '提交', '改动'];
    const remaining = Object.keys(details).filter(key => !known.includes(key));
    if (remaining.length) {
      const table = content.createEl('table', {cls: 'carrot-daily-kanban-modal-table'});
      const tbody = table.createEl('tbody');
      for (const key of remaining) {
        const row = tbody.createEl('tr');
        row.createEl('th', {attr: {scope: 'row'}, text: key});
        row.createEl('td', {text: String(details[key] == null || details[key] === '' ? '—' : details[key])});
      }
    }
    const footer = content.createDiv('carrot-daily-kanban-modal-actions');
    footer.createEl('button', {attr: {type: 'button'}, text: '打开源文件'}).addEventListener('click', () => {
      carrotDailyKanbanOpenSource(this.app, this.taskDate);
    });
    footer.createEl('button', {attr: {type: 'button'}, text: '复制任务名'}).addEventListener('click', () => {
      carrotDailyKanbanCopyTitle(String(this.task.title || ''));
    });
    footer.createEl('button', {cls: 'mod-cta', attr: {type: 'button'}, text: '关闭'}).addEventListener('click', () => this.close());
  }
  onClose() {
    this.contentEl.empty();
  }
};
function carrotRenderDailyKanbanEditor(tabEl, editor) {
  const {Setting} = carrotDailyKanbanObsidian();
  const card = editor.card;
  if (!card.dailyKanban || typeof card.dailyKanban !== 'object') card.dailyKanban = {date: null};
  new Setting(tabEl)
    .setName('看板数据目录')
    .setDesc('卡片只读库内「禅道看板/data/」的每日 JSON，由 export_daily_tasks.py 生成；文件缺失时显示空状态。');
  new Setting(tabEl)
    .setName('默认日期')
    .setDesc('留空表示每天显示今天；填入 YYYY-MM-DD 可固定到某一天。')
    .addText(text => {
      text.setPlaceholder('YYYY-MM-DD');
      text.setValue(card.dailyKanban.date || '');
      text.onChange(value => {
        const trimmed = String(value ?? '').trim();
        const parsed = carrotDailyKanbanParseDate(trimmed);
        card.dailyKanban.date = trimmed ? (parsed || card.dailyKanban.date || null) : null;
        editor.opts.save();
      });
    });
}

/* --- daily-kanban registration: kept last so every dependency above exists --- */
var carrotDailyKanbanTemplate = {
  id: 'daily-kanban', name: '每日任务', icon: 'clipboard-list',
  build: () => ({kind: 'daily-kanban', title: '每日任务', dailyKanban: {date: null}, w: 6, h: 5})
};
var carrotDailyKanbanKind = {
  kind: 'daily-kanban',
  templates: [carrotDailyKanbanTemplate],
  render: (ctx, card, bodyEl, component) => carrotRenderDailyKanban(ctx, card, bodyEl, component),
  renderEditor: (tabEl, editor) => carrotRenderDailyKanbanEditor(tabEl, editor),
  // Deep-copy the nested config, but only for cards that actually carry it:
  // cloneConfig runs for every registered kind on every card clone.
  cloneConfig: (card, copy) => {
    if (card.dailyKanban && typeof card.dailyKanban === 'object') copy.dailyKanban = {...card.dailyKanban};
  },
  liveness: {mode: 'vault', shouldRedraw: (card, change) => carrotDailyKanbanShouldRedraw(change)}
};
ls['daily-kanban'] = carrotDailyKanbanKind;
if (Jo.indexOf('daily-kanban') < 0) Jo.push('daily-kanban');
var carrotDailyKanbanMenu = Il.find(group => group.category === 'planning');
if (carrotDailyKanbanMenu && carrotDailyKanbanMenu.templates.indexOf('daily-kanban') < 0) carrotDailyKanbanMenu.templates.push('daily-kanban');
im.set('daily-kanban', carrotDailyKanbanTemplate);
// ZC/Pl were snapshots built from the menu at bundle load. Rebuild both in
// place so the picker cannot resolve a menu id that `im` does not know.
ZC.length = 0;
for (const carrotDailyKanbanGroup of Il) for (const carrotDailyKanbanId of carrotDailyKanbanGroup.templates) ZC.push(carrotDailyKanbanId);
Pl.length = 0;
for (const carrotDailyKanbanPlId of ZC) {
  const carrotDailyKanbanPlTemplate = im.get(carrotDailyKanbanPlId);
  if (!carrotDailyKanbanPlTemplate) throw new Error(`Unknown card template id in TEMPLATE_MENU_ORDER: ${carrotDailyKanbanPlId}`);
  Pl.push(carrotDailyKanbanPlTemplate);
}
var carrotDailyKanbanI18n = d();
if (carrotDailyKanbanI18n) {
  if (carrotDailyKanbanI18n.templates) carrotDailyKanbanI18n.templates['daily-kanban'] = '每日任务';
  if (carrotDailyKanbanI18n.templateDescriptions) carrotDailyKanbanI18n.templateDescriptions['daily-kanban'] = '从「禅道看板/data」读取每日任务与工时，按项目分列展示';
  if (carrotDailyKanbanI18n.editors && carrotDailyKanbanI18n.editors.kinds) carrotDailyKanbanI18n.editors.kinds['daily-kanban'] = '每日任务';
}
/* --- end daily-kanban registration --- */
