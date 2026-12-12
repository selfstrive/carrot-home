const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const moduleSource = read('src/cards-daily-kanban.js');
const DATA = '禅道看板/data/';
const INDEX = {
    schema: 1, generatedAt: '2026-12-08T10:00:00+08:00', latest: '2026-12-08',
    days: [{date: '2026-12-08', tasks: 2, hours: 5.5}]
};
const DAY = {
    schema: 1, date: '2026-12-08', source: '禅道', generatedAt: '2026-12-08T10:00:00+08:00', warnings: [],
    totals: {tasks: 2, hours: 5.5},
    columns: [{key: 'alpha', label: '项目 A', isOther: false, tasks: 1, hours: 3}, {key: 'other', label: '其他', isOther: true, tasks: 1, hours: 2.5}],
    tasks: [
        {no: '1', title: '修复登录跳转', code: 'CHZ-1', bucket: 'alpha', repo: 'fims-xmn-xa', commit: '7b845489', note: null, hours: 3,
            details: {'内容': '修复登录后的跳转目标', '提交': '7b845489', '改动': 'src/login.js', '分支': 'main'}},
        {no: '2', title: '整理周报', code: 'CHZ-2', bucket: 'other', repo: null, commit: null, note: '无仓库改动', hours: null, details: {}}
    ]
};

// Minimal Obsidian-flavoured DOM: createDiv/createSpan/createEl/empty/setText,
// class bookkeeping, listeners and the few properties the card reads.
class FakeEl {
    constructor(tag = 'div') {
        this.tag = tag;
        this.children = [];
        this.textContent = '';
        this.cls = new Set();
        this.attr = {};
        this.listeners = {};
        this.disabled = false;
        this.value = '';
        this.classList = {
            add: (...names) => this.addClass(...names),
            remove: (...names) => names.forEach(name => this.cls.delete(name))
        };
    }
    createDiv(options) { return this.createEl('div', options); }
    createSpan(options) { return this.createEl('span', options); }
    createEl(tag, options) {
        const el = new FakeEl(tag);
        if (typeof options === 'string') el.addClass(options);
        else if (options) {
            if (options.cls) el.addClass(options.cls);
            if (options.text != null) el.textContent = String(options.text);
            if (options.attr) Object.assign(el.attr, options.attr);
        }
        this.children.push(el);
        return el;
    }
    empty() { this.children = []; this.textContent = ''; }
    setText(value) { this.textContent = String(value); }
    addClass(...names) {
        for (const name of names) for (const part of String(name).split(/\s+/)) if (part) this.cls.add(part);
    }
    toggleClass(name, on) { (on === undefined ? !this.cls.has(name) : !!on) ? this.cls.add(name) : this.cls.delete(name); }
    hasClass(name) { return this.cls.has(name); }
    addEventListener(type, handler) { (this.listeners[type] || (this.listeners[type] = [])).push(handler); }
    click() { for (const handler of this.listeners.click || []) handler(); }
    press(key) {
        const event = {key, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }};
        for (const handler of this.listeners.keydown || []) handler(event);
        return event;
    }
}
class FakeModal {
    constructor(app) {
        this.app = app;
        this.modalEl = new FakeEl('div');
        this.titleEl = new FakeEl('div');
        this.contentEl = new FakeEl('div');
        this.opened = false;
    }
    open() { this.opened = true; this.onOpen(); }
    close() { this.onClose(); }
}
function texts(el, out = []) {
    if (el.textContent) out.push(el.textContent);
    for (const child of el.children) texts(child, out);
    return out;
}
function findAll(el, predicate, out = []) {
    if (predicate(el)) out.push(el);
    for (const child of el.children) findAll(child, predicate, out);
    return out;
}
const has = name => el => el.hasClass(name);
const flush = () => new Promise(resolve => setImmediate(resolve));

// Load the card module in a synthetic bundle scope. `require('obsidian')` only
// supplies the Modal base class at load time; rendering is never executed here.
function registration(modal = FakeModal) {
    const tasksTemplate = {id: 'tasks', name: 'Tasks', icon: 'list-todo'};
    const noteTemplate = {id: 'note', name: 'Note', icon: 'file-text'};
    const words = {
        templates: {note: '嵌入笔记', tasks: '任务'},
        templateDescriptions: {note: '任意笔记', tasks: '仓库中的复选框'},
        editors: {kinds: {note: '嵌入（笔记 / 图片 / base）', tasks: '任务'}}
    };
    const sandbox = {
        ls: {tasks: {kind: 'tasks', templates: [tasksTemplate]}},
        Jo: ['tasks'],
        Il: [{category: 'notes', templates: ['note']}, {category: 'planning', templates: ['tasks']}],
        im: new Map([['note', noteTemplate], ['tasks', tasksTemplate]]),
        ZC: ['note', 'tasks'],
        Pl: [noteTemplate, tasksTemplate],
        d: () => words,
        require: () => ({Modal: modal, setIcon() {}}),
        console
    };
    vm.createContext(sandbox);
    vm.runInContext(moduleSource, sandbox);
    return {sandbox, words, template: sandbox.carrotDailyKanbanTemplate, kind: sandbox.carrotDailyKanbanKind};
}
async function renderCard(files, card) {
    const {sandbox} = registration();
    const body = new FakeEl('div');
    const component = {register() {}};
    const app = {vault: {adapter: {async read(name) {
        if (!files.has(name)) throw new Error(`ENOENT: ${name}`);
        return files.get(name);
    }}}};
    sandbox.carrotRenderDailyKanban({app}, card, body, component);
    await flush();
    return {body, app};
}
function dayFiles(day = DAY, index = INDEX) {
    const files = new Map();
    if (index !== null) files.set(`${DATA}index.json`, typeof index === 'string' ? index : JSON.stringify(index));
    if (day !== null) files.set(`${DATA}${DAY.date}.json`, typeof day === 'string' ? day : JSON.stringify(day));
    return files;
}
function todayISO() {
    const date = new Date();
    const pad = value => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

test('the daily-kanban kind registers itself and the type dropdown sees it', () => {
    const {sandbox, kind, template} = registration();
    assert.ok(kind, 'carrotDailyKanbanKind must be defined');
    assert.equal(kind.kind, 'daily-kanban');
    assert.equal(sandbox.ls['daily-kanban'], kind);
    assert.equal(sandbox.Jo.filter(id => id === 'daily-kanban').length, 1);
    assert.equal(kind.templates.length, 1);
    assert.equal(kind.templates[0], template);
    assert.equal(typeof kind.render, 'function');
    assert.equal(typeof kind.renderEditor, 'function');
    assert.equal(typeof kind.cloneConfig, 'function');
    assert.equal(kind.liveness.mode, 'vault');
});

test('the picker lists daily-kanban under planning and ZC/Pl stay consistent with im', () => {
    const {sandbox, template} = registration();
    const planning = sandbox.Il.find(group => group.category === 'planning');
    assert.ok(planning.templates.includes('daily-kanban'));
    assert.equal(sandbox.im.get('daily-kanban'), template);
    assert.ok(sandbox.Pl.includes(template));
    assert.deepEqual(sandbox.ZC, sandbox.Il.flatMap(group => group.templates));
    assert.deepEqual(sandbox.Pl.map(item => item.id), sandbox.ZC);
    assert.equal(sandbox.ZC.filter(id => id === 'daily-kanban').length, 1);
});

test('the template builds the signed default card config with an independent nested object', () => {
    const {template} = registration();
    assert.equal(template.id, 'daily-kanban');
    assert.equal(template.name, '每日任务');
    assert.equal(template.icon, 'clipboard-list');
    const first = template.build(), second = template.build();
    assert.equal(first.kind, 'daily-kanban');
    assert.equal(first.title, '每日任务');
    assert.equal(first.w, 6);
    assert.equal(first.h, 5);
    assert.equal(first.dailyKanban.date, null);
    assert.equal(Object.keys(first.dailyKanban).join(','), 'date');
    assert.notEqual(first.dailyKanban, second.dailyKanban);
    first.dailyKanban.date = '2026-12-08';
    assert.equal(second.dailyKanban.date, null);
});

test('labels and descriptions land in the shared i18n tables', () => {
    const {words} = registration();
    assert.equal(words.templates['daily-kanban'], '每日任务');
    assert.match(words.templateDescriptions['daily-kanban'], /禅道看板\/data/);
    assert.equal(words.editors.kinds['daily-kanban'], '每日任务');
});

test('cloning a card deep-copies dailyKanban instead of sharing it', () => {
    const {kind} = registration();
    const source = {id: 'a', kind: 'daily-kanban', dailyKanban: {date: '2026-12-08'}};
    const copy = {id: 'b', kind: 'daily-kanban'};
    kind.cloneConfig(source, copy);
    assert.notEqual(copy.dailyKanban, source.dailyKanban);
    assert.equal(copy.dailyKanban.date, '2026-12-08');
    copy.dailyKanban.date = null;
    assert.equal(source.dailyKanban.date, '2026-12-08');
    // cloneConfig runs for every kind on every clone, so a card without the
    // config must not gain one.
    const legacy = {id: 'c', kind: 'daily-kanban'};
    const bare = {id: 'd'};
    kind.cloneConfig(legacy, bare);
    assert.equal('dailyKanban' in bare, false);
    const pet = {id: 'e', kind: 'pet', pet: {name: 'Mochi'}};
    kind.cloneConfig(pet, bare);
    assert.equal('dailyKanban' in bare, false);
});

test('vault changes under 禅道看板/ request a redraw, other files do not', () => {
    const {kind} = registration();
    const shouldRedraw = kind.liveness.shouldRedraw;
    assert.equal(shouldRedraw({}, {file: {path: '禅道看板/data/2026-12-08.json'}}), true);
    assert.equal(shouldRedraw({}, {oldPath: '禅道看板/data/index.json'}), true);
    assert.equal(shouldRedraw({}, {file: {path: '禅道看板/源文件/2026-12-08-任务清单.md'}}), true);
    assert.equal(shouldRedraw({}, {file: {path: '其他/笔记.md'}}), false);
    assert.equal(shouldRedraw({}, null), false);
    assert.equal(shouldRedraw({}, {file: {path: 'x禅道看板/data/a.json'}}), false);
});

test('date navigation moves exactly one calendar day and rejects impossible dates', () => {
    const {sandbox} = registration();
    assert.equal(sandbox.carrotDailyKanbanShiftDate('2026-12-08', 1), '2026-12-09');
    assert.equal(sandbox.carrotDailyKanbanShiftDate('2026-12-08', -1), '2026-12-07');
    assert.equal(sandbox.carrotDailyKanbanShiftDate('2026-02-28', 1), '2026-03-01');
    assert.equal(sandbox.carrotDailyKanbanShiftDate('2026-12-31', 1), '2027-01-01');
    assert.equal(sandbox.carrotDailyKanbanParseDate('2026-02-30'), null);
    assert.equal(sandbox.carrotDailyKanbanParseDate('2026-12-08'), '2026-12-08');
    assert.equal(sandbox.carrotDailyKanbanMonthDay('2026-12-08'), '12-08');
    assert.equal(sandbox.carrotDailyKanbanHours(5.5), '5.5h');
    assert.equal(sandbox.carrotDailyKanbanHours(9), '9h');
    assert.equal(sandbox.carrotDailyKanbanHours(null), '—');
});

test('a day with data renders the header, columns and three-line items', async () => {
    const {body} = await renderCard(dayFiles(), {kind: 'daily-kanban', dailyKanban: {date: '2026-12-08'}});
    const head = findAll(body, has('hearth-daily-kanban-head'))[0];
    assert.deepEqual(head.children.map(child => child.cls.values().next().value),
        ['hearth-daily-kanban-nav', 'hearth-daily-kanban-picker', 'hearth-daily-kanban-recent', 'hearth-daily-kanban-summary', 'hearth-daily-kanban-refresh']);
    const nav = findAll(body, has('hearth-daily-kanban-nav'))[0];
    assert.deepEqual(nav.children.map(child => child.textContent), ['‹', '12-08', '›']);
    assert.equal(findAll(body, has('hearth-daily-kanban-summary'))[0].textContent, '2 条 · 5.5h');
    assert.equal(findAll(body, has('hearth-daily-kanban-picker'))[0].value, '2026-12-08');
    assert.equal(findAll(body, has('hearth-daily-kanban-recent'))[0].disabled, true);

    const columns = findAll(body, has('hearth-kanban-col'));
    assert.equal(columns.length, 2);
    assert.deepEqual(texts(columns[0]), ['项目 A', '1 条 · 3h', '修复登录跳转', 'fims-xmn-xa', '7b845489', '3h']);
    assert.deepEqual(texts(columns[1]), ['其他', '1 条 · 2.5h', '整理周报', '无仓库改动', '—']);
    assert.equal(columns[1].hasClass('is-other-column'), true, JSON.stringify([...columns[1].cls]));
});

test('the arrows move one day and the recent button jumps back to the latest record', async () => {
    const {body} = await renderCard(dayFiles(), {kind: 'daily-kanban', dailyKanban: {date: '2026-12-08'}});
    const next = findAll(body, el => el.tag === 'button' && el.textContent === '›')[0];
    next.click();
    await flush();
    const picker = findAll(body, has('hearth-daily-kanban-picker'))[0];
    assert.equal(picker.value, '2026-12-09');
    assert.ok(texts(body).includes('12-09 没有记录'));
    const recent = findAll(body, has('hearth-daily-kanban-recent'))[0];
    assert.equal(recent.disabled, false);
    recent.click();
    await flush();
    assert.equal(picker.value, '2026-12-08');
    assert.equal(findAll(body, has('hearth-daily-kanban-summary'))[0].textContent, '2 条 · 5.5h');
});

test('empty states distinguish a missing index, today and another day', async () => {
    const noFiles = await renderCard(new Map(), {kind: 'daily-kanban', dailyKanban: {date: null}});
    assert.ok(texts(noFiles.body).includes('未找到看板数据，请先运行 export_daily_tasks.py'));

    const today = todayISO();
    const todayFiles = new Map([[`${DATA}index.json`, JSON.stringify(INDEX)]]);
    const todayBody = await renderCard(todayFiles, {kind: 'daily-kanban', dailyKanban: {date: null}});
    assert.ok(texts(todayBody.body).includes(`今天（${today.slice(5)}）没有提交记录`));

    const otherBody = await renderCard(todayFiles, {kind: 'daily-kanban', dailyKanban: {date: '2026-12-01'}});
    assert.ok(texts(otherBody.body).includes('12-01 没有记录'));
});

test('a damaged day file reports the file and a short parse error', async () => {
    const files = new Map([[`${DATA}index.json`, JSON.stringify(INDEX)], [`${DATA}2026-12-08.json`, '{not json']]);
    const {body} = await renderCard(files, {kind: 'daily-kanban', dailyKanban: {date: '2026-12-08'}});
    const message = texts(body).find(text => text.startsWith('读取'));
    assert.match(message, /^读取 禅道看板\/data\/2026-12-08\.json 失败：.+/);
    assert.ok(message.length < 160);
});

test('clicking an item opens the detail modal with sections, table and footer', async () => {
    const instances = [];
    class TrackingModal extends FakeModal {
        constructor(app) { super(app); instances.push(this); }
    }
    const {sandbox} = registration(TrackingModal);
    const body = new FakeEl('div');
    sandbox.carrotRenderDailyKanban({app: {vault: {adapter: {async read(name) { return JSON.stringify(name.endsWith('index.json') ? INDEX : DAY); }}}}},
        {kind: 'daily-kanban', dailyKanban: {date: '2026-12-08'}}, body, {register() {}});
    await flush();
    const item = findAll(body, has('hearth-daily-kanban-item'))[0];
    assert.ok(item, `items missing; body=${JSON.stringify(texts(body))}`);
    item.click();
    assert.equal(instances.length, 1);
    const modal = instances[0];
    assert.equal(modal.titleEl.textContent, '修复登录跳转');
    assert.equal(modal.modalEl.hasClass('carrot-daily-kanban-modal'), true);
    const labels = findAll(modal.contentEl, has('carrot-daily-kanban-modal-label')).map(el => el.textContent);
    assert.deepEqual(labels, ['内容', '提交', '改动']);
    assert.deepEqual(findAll(modal.contentEl, has('carrot-daily-kanban-modal-text')).map(el => el.textContent),
        ['修复登录后的跳转目标', '7b845489', 'src/login.js']);
    const cells = findAll(modal.contentEl, el => el.tag === 'th' || el.tag === 'td').map(el => el.textContent);
    assert.deepEqual(cells, ['分支', 'main']);
    const actions = findAll(modal.contentEl, has('carrot-daily-kanban-modal-actions'))[0];
    assert.deepEqual(actions.children.map(el => el.textContent), ['打开源文件', '复制任务名', '关闭']);
    actions.children[2].click();
    assert.equal(modal.contentEl.children.length, 0);
});

test('a task item is a div with button semantics, never a host <button>', async () => {
    const {body} = await renderCard(dayFiles(), {kind: 'daily-kanban', dailyKanban: {date: '2026-12-08'}});
    const items = findAll(body, has('hearth-daily-kanban-item'));
    assert.equal(items.length, 2);
    for (const item of items) {
        // Obsidian's global button rule pins height/min-height on <button>, which
        // collapsed the three text rows of every item to a 32px strip.
        assert.notEqual(item.tag, 'button');
        assert.equal(item.tag, 'div');
        assert.equal(item.attr.role, 'button');
        assert.equal(item.attr.tabindex, '0');
        assert.equal(item.hasClass('hearth-kanban-card'), true);
        // Title, then meta, then the hours pill.
        const classes = item.children.map(child => [...child.cls][0]);
        assert.equal(classes[0], 'hearth-daily-kanban-item-title');
        assert.ok(classes[1] === 'hearth-daily-kanban-item-meta' || classes[1] === 'hearth-daily-kanban-hours',
            `unexpected second row: ${classes.join(',')}`);
        assert.equal(classes[classes.length - 1], 'hearth-daily-kanban-hours');
    }
    assert.equal(items[0].children.map(child => [...child.cls][0]).join(','),
        'hearth-daily-kanban-item-title,hearth-daily-kanban-item-meta,hearth-daily-kanban-hours');
    assert.equal(items[1].children.map(child => [...child.cls][0]).join(','),
        'hearth-daily-kanban-item-title,hearth-daily-kanban-item-meta,hearth-daily-kanban-hours');
    assert.equal(items[0].children[0].textContent, '修复登录跳转');
    assert.equal(items[0].children[2].textContent, '3h');
});

test('the commit text keeps the full exported hash and clamps several hashes to +N', async () => {
    const {sandbox} = registration();
    const commitText = sandbox.carrotDailyKanbanCommitText;
    assert.equal(commitText('7b845489'), '7b845489');
    assert.equal(commitText('3f74c58b'), '3f74c58b');
    assert.equal(commitText('52860be'), '52860be');
    assert.equal(commitText(' a1b2c3d4  '), 'a1b2c3d4');
    assert.equal(commitText('a1b2c3d4 e5f6a7b8'), 'a1b2c3d4 +1');
    assert.equal(commitText('a1b2c3d4 e5f6a7b8 9c8d7e6f'), 'a1b2c3d4 +2');
    assert.equal(commitText(''), '');
    assert.equal(commitText(null), '');
    // The old bug sliced every hash to seven characters.
    assert.doesNotMatch(moduleSource, /commit\)\s*\.slice\(\s*0\s*,\s*7\s*\)/);

    const multi = {
        schema: 1, date: '2026-12-08', totals: {tasks: 2, hours: 3},
        columns: [{key: 'alpha', label: '项目 A', tasks: 2, hours: 3}],
        tasks: [
            {no: '1', title: '多提交任务', code: 'CHZ-1', bucket: 'alpha', repo: 'fims-xmn-xa', commit: 'a1b2c3d4 e5f6a7b8', hours: 1, details: {}},
            {no: '2', title: '单提交任务', code: 'CHZ-2', bucket: 'alpha', repo: 'fims-xmn-xa', commit: '7b845489', hours: 2, details: {}}
        ]
    };
    const files = new Map([[`${DATA}index.json`, JSON.stringify({...INDEX, days: [{date: '2026-12-08', tasks: 2, hours: 3}]})],
        [`${DATA}2026-12-08.json`, JSON.stringify(multi)]]);
    const {body} = await renderCard(files, {kind: 'daily-kanban', dailyKanban: {date: '2026-12-08'}});
    const commits = findAll(body, has('hearth-daily-kanban-commit')).map(el => el.textContent);
    assert.deepEqual(commits, ['a1b2c3d4 +1', '7b845489']);
});

test('Enter and Space open the modal from the item, other keys do not', async () => {
    const instances = [];
    class TrackingModal extends FakeModal {
        constructor(app) { super(app); instances.push(this); }
    }
    const {sandbox} = registration(TrackingModal);
    const body = new FakeEl('div');
    sandbox.carrotRenderDailyKanban({app: {vault: {adapter: {async read(name) { return JSON.stringify(name.endsWith('index.json') ? INDEX : DAY); }}}}},
        {kind: 'daily-kanban', dailyKanban: {date: '2026-12-08'}}, body, {register() {}});
    await flush();
    const item = findAll(body, has('hearth-daily-kanban-item'))[0];
    assert.ok(item);
    const ignored = item.press('Tab');
    assert.equal(ignored.defaultPrevented, false);
    assert.equal(instances.length, 0);
    const enter = item.press('Enter');
    assert.equal(enter.defaultPrevented, true);
    assert.equal(instances.length, 1);
    assert.equal(instances[0].opened, true);
    assert.equal(instances[0].titleEl.textContent, '修复登录跳转');
    const space = item.press(' ');
    assert.equal(space.defaultPrevented, true, 'Space must not also scroll the dashboard');
    assert.equal(instances.length, 2);
});

test('the card CSS neutralises button metrics and keeps one-line meta with a 2-line clamp', () => {
    const css = read('styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = selector => {
        const index = css.indexOf(selector);
        assert.ok(index >= 0, `missing CSS selector: ${selector}`);
        const open = css.indexOf('{', index);
        const close = css.indexOf('}', open);
        assert.ok(open >= 0 && close > open, `unterminated CSS rule: ${selector}`);
        return css.slice(open + 1, close);
    };
    const item = rule('.hearth-daily-kanban-item');
    for (const declaration of ['display: flex', 'flex-direction: column', 'align-items: stretch', 'height: auto',
        'min-height: 0', 'gap: 3px', 'text-align: left', 'font: inherit', 'color: inherit', 'cursor: pointer']) {
        assert.ok(item.replace(/\s+/g, ' ').includes(declaration), `item rule missing ${declaration}`);
    }
    assert.doesNotMatch(item, /height:\s*32px/);
    const title = rule('.hearth-daily-kanban-item-title');
    assert.match(title, /display:\s*-webkit-box/);
    assert.match(title, /-webkit-box-orient:\s*vertical/);
    assert.match(title, /-webkit-line-clamp:\s*2/);
    assert.match(title, /overflow:\s*hidden/);
    const meta = rule('.hearth-daily-kanban-item-meta');
    assert.match(meta, /flex-wrap:\s*nowrap/);
    assert.match(meta, /min-width:\s*0/);
    const repo = rule('.hearth-daily-kanban-repo');
    assert.match(repo, /min-width:\s*0/);
    assert.match(repo, /text-overflow:\s*ellipsis/);
    assert.match(repo, /white-space:\s*nowrap/);
    const commit = rule('.hearth-daily-kanban-commit');
    assert.match(commit, /flex:\s*0 0 auto/);
    assert.match(commit, /white-space:\s*nowrap/);
    const hours = rule('.hearth-daily-kanban-hours');
    assert.match(hours, /align-self:\s*flex-start/);
    // Every rule the card adds stays inside the card's own namespace.
    for (const [, prelude] of css.matchAll(/([^{}]+)\{/g)) {
        for (const selector of prelude.split(',')) {
            if (!/hearth-daily-kanban|carrot-daily-kanban-modal/.test(selector)) continue;
            assert.match(selector.trim(), /^(?:\.hearth-daily-kanban|\.carrot-daily-kanban-modal)/,
                `unscoped kanban selector: ${selector.trim()}`);
        }
    }
});

test('the module carries the four exact empty states and the scoped modal class', () => {
    for (const text of [
        '今天（',
        '）没有提交记录',
        '} 没有记录',
        '未找到看板数据，请先运行 export_daily_tasks.py',
        '失败：'
    ]) assert.ok(moduleSource.includes(text), `missing empty-state text: ${text}`);
    assert.ok(moduleSource.includes('carrot-daily-kanban-modal'));
    assert.ok(moduleSource.includes('打开源文件'));
    assert.ok(moduleSource.includes('复制任务名'));
    assert.ok(moduleSource.includes('关闭'));
});

test('the module introduces no eval, Function constructor or innerHTML', () => {
    assert.doesNotMatch(moduleSource, /\b(?:eval|Function)\s*\(/);
    assert.doesNotMatch(moduleSource, /\.innerHTML\b|outerHTML|insertAdjacentHTML/);
});

test('build-runtime.cjs includes the new module exactly once', () => {
    const builder = read('scripts/build-runtime.cjs');
    assert.equal(builder.split("'src/cards-daily-kanban.js'").length, 2);
    assert.match(builder, /const runtimeModules = \[[\s\S]*?'src\/cards-daily-kanban\.js'[\s\S]*?\];/);
});

test('workbench refresh and backup validation know the new kind and config', () => {
    assert.match(read('src/workbench-polish.js'), /dataKinds=\[[^\]]*'daily-kanban'/);
    assert.match(read('src/backup-reliability.js'), /configObjects = \[[^\]]*'dailyKanban'/);
    assert.match(read('src/backup-reliability.js'), /card\.dailyKanban\)/);
    assert.match(read('styles.css'), /\.hearth-daily-kanban-item-title\s*\{/);
    assert.match(read('styles.css'), /\.carrot-daily-kanban-modal \.modal-title\s*\{/);
});
