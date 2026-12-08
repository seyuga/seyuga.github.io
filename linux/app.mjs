import {lessons, modules, lessonById} from './course/index.mjs';
import {start, advance} from './exercise.mjs';
import {HOME, LIMITS, execute} from './terminal.mjs';
import {KEY, MAX_IMPORT, makeStore, statusOf, completedCount, continueLesson, dueLessons,
  localDay, decode, merge, saveDraft, complete} from './progress.mjs';
import {cheats} from './cheats.mjs';

const main = document.querySelector('main');
const storageLabel = document.querySelector('#storage-status');
const live = document.querySelector('#lesson-status');
const store = makeStore({
  getItem: key => window.localStorage.getItem(key),
  setItem: (key,value) => window.localStorage.setItem(key,value),
  removeItem: key => window.localStorage.removeItem(key)
});
const dateFormat = new Intl.DateTimeFormat('ru',{day:'numeric',month:'long',year:'numeric'});
let active = null;
let lastNotice = '';
const logs = new Map();
const expandedTopics = new Set();
const by = id => document.getElementById(id);
const route = (id, mode = 'train') => '#' + (mode === 'train' ? 'lesson' : 'review') + '/' + id;
const timestamp = () => new Date().toISOString();
const browserTextInput = {autocomplete:'off',autocapitalize:'off',autocorrect:'off',spellcheck:'false'};

function node(tag, attrs = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key,value] of Object.entries(attrs)) {
    if (key === 'class') element.className = value;
    else if (key.startsWith('on') && typeof value === 'function') element.addEventListener(key.slice(2),value);
    else if (value !== false && value != null) element.setAttribute(key,value === true ? '' : String(value));
  }
  element.append(...children.filter(child => child != null && child !== false));
  return element;
}

const link = (text, href, style = '') => node('a',{href,class:style},text);
const button = (text, action, style = 'secondary', attrs = {}) =>
  node('button',{type:'button',class:'button '+style,onclick:action,...attrs},text);
const primary = (text,href) => link(text,href,'button primary');
const secondary = (text,href) => link(text,href,'button secondary');
const paragraph = (text,style='') => node('p',{class:style},text);
const msg = (text,style='') => node('p',{class:'feedback '+style},text);
const meta = text => node('span',{class:'meta'},text);
const subhead = (title,description) => node('div',{class:'page-intro'},node('h1',{},title),paragraph(description));
const wrapper = (...children) => node('div',{class:'button-row'},...children);

function updateStorageLabel() {
  storageLabel.textContent = [
    !store.writable ? 'Автосохранение недоступно. Продолжай в этой вкладке и скачай прогресс перед её закрытием.' : '',
    store.corrupt ? 'Сохранённые данные повреждены. Можно загрузить исправный файл прогресса.' : '',
    lastNotice
  ].filter(Boolean).join(' ');
}
function changed(callback) {
  store.change(callback).then(updateStorageLabel);
  updateStorageLabel();
}

function moduleSources(module) {
  return node('details',{class:'sources'},node('summary',{},'Первоисточники'),
    node('ul',{},...module.sources.map(([title,url]) => node('li',{},node('a',{href:url,target:'_blank',rel:'noopener noreferrer'},title)))));
}

function showCourse() {
  const progress = store.data, count = completedCount(progress);
  const next = continueLesson(progress);
  const hasStarted = Object.values(progress.records).some(record=>record.status !== 'Не начат');
  const suggestedModule = next?.module || modules[0].id;
  const tiles = modules.map(module => {
    const done = module.lessons.filter(item => statusOf(progress,item.id) === 'Пройден').length;
    const items = module.lessons.map(item => {
      const status = statusOf(progress,item.id);
      const record = progress.records[item.id];
      return node('li',{},link(item.title,route(item.id)),
        node('span',{class:'meta '+(status === 'Пройден' ? 'status-done' : '')},
          record?.independent ? 'Пройден · Самостоятельно' : status));
    });
    const details = node('details',{class:'topic',open:expandedTopics.has(module.id) || module.id === suggestedModule},
      node('summary',{},node('span',{},node('strong',{},module.title),node('small',{},module.description)),
        node('span',{class:'topic-count','aria-label':done+' из '+module.lessons.length+' пройдено'},done+'/'+module.lessons.length)),
      node('ul',{class:'topic-list'},...items,node('li',{},moduleSources(module))));
    details.firstElementChild.addEventListener('click',() => {
      if (details.open) expandedTopics.delete(module.id);
      else expandedTopics.add(module.id);
    });
    return details;
  });
  const hero = node('section',{class:'hero','aria-labelledby':'hero-title'},
    node('div',{},node('span',{class:'overline'},'Практика на примерах CachyOS'),
      node('h1',{id:'hero-title'},'Тренажёр Linux'),
      paragraph('Научись пользоваться терминалом, работать с файлами и находить причины сбоев. Все команды выполняются в учебной среде браузера.'),
      wrapper(primary(next ? (hasStarted ? 'Продолжить' : 'Начать тренировку') : 'К повторению',
        next ? route(next.id) : '#review'),meta('Пройдено '+count+' из '+lessons.length))),
    node('div',{class:'preview','aria-label':'Пример учебного терминала'},
      node('div',{class:'window-bar'},node('div',{class:'preview-top'},'Учебный терминал'),node('span',{},'Bash')),
      node('pre',{},node('span',{class:'sample-command'},'student@lab:~/Документы$ pwd'),'\n',
        '/home/student/Документы\n\n',node('span',{class:'sample-note'},'# pwd показывает текущую папку'))));
  main.replaceChildren(hero,node('section',{class:'overview','aria-labelledby':'program-title'},
    node('div',{class:'list-heading'},node('div',{},node('h2',{id:'program-title'},'Программа курса'),
      paragraph('Иди по порядку или открой нужную тему.')),
      node('div',{class:'meter'},node('progress',{max:lessons.length,value:count,'aria-label':'Прогресс курса'}),
        count+' / '+lessons.length)),node('div',{class:'module-grid'},...tiles)));
}

function asDate(iso) {
  const [year,month,day] = iso.split('-').map(Number);
  return dateFormat.format(new Date(year,month-1,day,12));
}
function showReview() {
  const progress = store.data, today = localDay();
  const due = new Set(dueLessons(progress,today).map(lesson=>lesson.id));
  const groups = {due:[],upcoming:[],finished:[]};
  for (const lesson of lessons) {
    const record = progress.records[lesson.id];
    if (!record?.repeat) continue;
    const {repeat} = record;
    const branch = repeat.stage === 3 ? 'finished' : due.has(lesson.id) ? 'due' : 'upcoming';
    const draft = record.drafts.review;
    const label = repeat.stage === 3 ? 'Три самостоятельных повторения выполнены' :
      (branch === 'due' ? 'Срок · ' : '') + asDate(repeat.due) + ' · Этап ' + (repeat.stage+1) + ' из 3';
    groups[branch].push({sort:repeat.due || '',row:node('li',{class:'card'},node('div',{},
      node('h3',{},lesson.title),paragraph(label)),secondary(draft ? 'Продолжить' : 'Повторить',route(lesson.id,'review')))});
  }
  const section = (title, entries, fallback) => node('section',{class:'review-group'},node('h2',{},title),
    entries.length ? node('ul',{class:'review-list'},...entries.sort((a,b)=>a.sort.localeCompare(b.sort)).map(item=>item.row)) : node('div',{class:'card empty-group'},paragraph(fallback)));
  main.replaceChildren(subhead('Повторение','Закрепи команды на других учебных данных. Первое повторение появится через день после зачёта.'),
    section('Пора повторить',groups.due,'На сегодня заданий нет.'),
    groups.upcoming.length ? section('Следующие повторения',groups.upcoming) : null,
    groups.finished.length ? section('Закреплено',groups.finished) : null,
    completedCount(progress) === 0 ? wrapper(primary('К программе курса','#course')) : null);
}

function searchText(value) {
  return value.toLocaleLowerCase('ru').replaceAll('ё','е').normalize('NFC');
}
function showCheatsheet() {
  const field = node('input',{id:'search',type:'search',placeholder:'Найти большой файл',maxlength:100});
  const count = node('p',{class:'search-count',role:'status'}), results = node('div',{class:'cheats'});
  function search() {
    const terms = searchText(field.value.trim()).split(/\s+/u).filter(Boolean);
    const items = cheats.filter(row => terms.every(term=>searchText(row.join(' ')).includes(term)));
    count.textContent = items.length ? 'Найдено: ' + items.length : 'Совпадений нет. Попробуй «место», «файл» или название команды.';
    results.replaceChildren(...items.map(([name,info,example]) => node('article',{class:'card'},
      node('h2',{},name),paragraph(info),node('pre',{class:'code-box'},example))));
  }
  field.addEventListener('input',search);
  main.replaceChildren(subhead('Шпаргалка','Найди команду по её имени или задаче.'),
    node('label',{class:'search',for:'search'},'Команда или задача',field),count,results);
  search();
}

function promptFor(state) {
  const path = state.cwd === HOME ? '~' : state.cwd.startsWith(HOME+'/') ? '~'+state.cwd.slice(HOME.length) : state.cwd;
  return 'student@lab:'+path+'$';
}
function outcomeText(text,status = '') {
  live.textContent = text;
  active.feedback.textContent = text;
  active.feedback.className = 'feedback '+status;
}
function addLine(session, entry, existing = false) {
  if (!existing) {
    session.memory.log.push(entry);
    if (session.memory.log.length > 34) session.memory.log.shift();
  }
  const block = node('div',{class:'log-entry'});
  if (entry.command) block.append(node('div',{class:'log-command'},entry.prompt+' '+entry.command));
  for (const line of entry.diagnostics || []) block.append(node('div',{class:'diagnostic'},line));
  if (entry.output) block.append(node('pre',{class:'log-output'},entry.output.trimEnd()));
  if (entry.error) block.append(node('div',{class:'log-error'},entry.error));
  if (entry.note) block.append(node('div',{class:'diagnostic'},entry.note));
  session.log.append(block);
  while (session.log.childElementCount > 34) session.log.firstElementChild.remove();
  session.log.scrollTop = session.log.scrollHeight;
}
function updatePrompt(session) {
  const state = session.draft.state;
  session.prompt.textContent = promptFor(state);
  session.prompt.title = promptFor(state);
  session.shell.textContent = state.shell === 'bash' ? 'Bash' : 'Fish';
}

function renderStep(session) {
  const {lesson, mode, draft, stepCard} = session;
  const index = lesson[mode].steps.findIndex(step=>step.id === draft.step);
  if (index < 0) {
    const remaining = lessons.filter(item=>statusOf(store.data,item.id) !== 'Пройден');
    const next = remaining.find(item=>lessons.indexOf(item)>lessons.indexOf(lesson)) || remaining[0];
    const repeat = store.data.records[lesson.id]?.repeat;
    const success = mode === 'train' ? 'Урок пройден' : 'Повторение выполнено';
    const result = draft.assisted ? 'Попытка выполнена с помощью.' : 'Самостоятельно.';
    const repeatNote = repeat?.due ? 'Следующее повторение ' + asDate(repeat.due) + '.' : 'Урок закреплён. Его можно открыть из раздела «Повторение».';
    stepCard.classList.add('lesson-end');
    stepCard.replaceChildren(node('h2',{id:'step-heading',tabindex:'-1'},success),paragraph(lesson.outcome),paragraph(lesson.use,'lesson-copy completion-use'),
      paragraph(result+' '+repeatNote,'feedback good'),
      ...(lesson.practice ? [node('details',{class:'sources'},node('summary',{},'На своём компьютере'),paragraph(lesson.practice))] : []),
      wrapper(mode === 'train' && next && completedCount(store.data) < lessons.length ? primary('Дальше · '+next.title,route(next.id)) :
        primary('К повторению','#review'),mode === 'train' ? secondary('Попробовать вариант',route(lesson.id,'review')) : secondary('К курсу','#course'),
        button('Начать задание заново',()=>restart(session),'quiet')));
    return;
  }
  stepCard.classList.remove('lesson-end');
  const step = lesson[mode].steps[index];
  session.feedback = msg('');
  const current = node('div',{class:'hints',id:'hint-content',hidden:true});
  const solution = node('div',{class:'solution',id:'solution-content',hidden:true});
  const saveAssisted = () => {
    if (!draft.assisted) {
      draft.assisted = true;
      persist(session);
    }
  };
  let hintCount = 0;
  const hintButton = button('Подсказка',event => {
    if (hintCount === step.hints.length) {
      current.hidden = !current.hidden;
      hintButton.textContent = current.hidden ? 'Подсказка' : 'Скрыть подсказки';
      hintButton.setAttribute('aria-expanded',String(!current.hidden));
      return;
    }
    saveAssisted();
    current.hidden = false;
    hintButton.setAttribute('aria-expanded','true');
    current.append(paragraph(step.hints[hintCount++]));
    hintButton.textContent = hintCount === step.hints.length ? 'Скрыть подсказки' : 'Ещё подсказка';
  },'secondary',{'aria-controls':'hint-content','aria-expanded':'false'});
  const showSolution = button('Показать решение',() => {
    const open = solution.hidden;
    if (open && !solution.childElementCount) {
      const lines = step.solution.map(item=>typeof item === 'string' ? item : item.answer);
      solution.append(node('pre',{class:'code-box'},lines.join('\n')));
    }
    if (open) saveAssisted();
    solution.hidden = !open;
    showSolution.textContent = open ? 'Скрыть решение' : 'Показать решение';
    showSolution.setAttribute('aria-expanded',String(open));
  },'quiet',{'aria-controls':'solution-content','aria-expanded':'false'});
  let answerForm = null;
  if (step.check.type === 'answer') {
    const field = node('input',{id:'answer',maxlength:300,...browserTextInput});
    answerForm = node('form',{class:'answer-form',onsubmit:event=>{
      event.preventDefault();
      if (field.value.trim()) submit(session,{answer:field.value});
    }},node('label',{for:'answer'},'Твой ответ',field),node('button',{class:'button primary',type:'submit'},'Проверить'));
  }
  stepCard.replaceChildren(node('span',{class:'step-meta'},'Шаг '+(index+1)+' из '+lesson[mode].steps.length),
    node('h2',{id:'step-heading',tabindex:'-1',class:'step-task'},step.task),answerForm,
    node('div',{class:'step-actions'},hintButton,showSolution,button('Начать задание заново',()=>restart(session),'quiet')),
    current,solution,session.feedback);
}

function persist(session) {
  changed(progress=>saveDraft(progress,session.lesson.id,session.mode,session.draft,timestamp()));
}
function restart(session) {
  session.draft = start(session.lesson,session.mode);
  session.memory.log = [];
  session.memory.history = [];
  session.historyAt = 0;
  session.historyDraft = '';
  session.log.replaceChildren();
  session.input.value = '';
  addLine(session,{note:'Начальные условия восстановлены.'});
  persist(session);
  updatePrompt(session);
  renderStep(session);
  live.textContent = 'Начальные условия восстановлены.';
  session.input.focus();
}
function submit(session,input) {
  const {lesson, mode, draft} = session;
  if (input.command) {
    const value = input.command;
    if (session.memory.history.at(-1) !== value) session.memory.history.push(value);
    if (session.memory.history.length > 80) session.memory.history.shift();
    session.historyAt = session.memory.history.length;
    session.historyDraft = '';
    session.input.value = '';
    const prompt = promptFor(draft.state);
    const outcome = draft.step ? advance(lesson,mode,draft,input) :
      {result:execute(draft.state,lesson[mode].seed,value)};
    addLine(session,{prompt,command:value,...outcome.result});
    updatePrompt(session);
    if (draft.step || outcome.done) applyOutcome(session,outcome);
  } else {
    applyOutcome(session,advance(lesson,mode,draft,input));
  }
}
function applyOutcome(session,outcome) {
  const {lesson, mode, draft} = session;
  if (outcome.done) {
    changed(progress=>complete(progress,lesson.id,mode,draft.assisted));
    renderStep(session);
    by('step-heading').focus({preventScroll:true});
    return;
  }
  persist(session);
  if (!outcome.ok) {
    outcomeText(outcome.why || '',outcome.result?.error || !outcome.result ? 'bad' : '');
    return;
  }
  renderStep(session);
  outcomeText('Шаг выполнен. Можно идти дальше.','good');
  if (by('answer')) by('answer').focus();
  else session.input.focus({preventScroll:true});
}

function showLesson(lesson,mode) {
  if (mode === 'review' && statusOf(store.data,lesson.id) !== 'Пройден') {
    main.replaceChildren(subhead('Повторение пока недоступно','Сначала пройди основной сценарий этого урока.'),
      wrapper(primary('Открыть урок',route(lesson.id)),secondary('К курсу','#course')));
    return;
  }
  const record = store.data.records[lesson.id];
  const variant = lesson[mode], saved = record?.drafts[mode], key = mode+'/'+lesson.id;
  const memory = (saved && logs.get(key)) || {log:[],history:[]};
  logs.set(key,memory);
  const session = {lesson,mode,memory,draft:saved ? structuredClone(saved) : start(lesson,mode),
    historyAt:memory.history.length,historyDraft:''};
  active = session;
  const module = modules.find(module=>module.id===lesson.module);
  const index = lessons.indexOf(lesson);

  session.prompt = node('span',{class:'prompt','aria-hidden':'true'});
  session.shell = node('span',{});
  session.log = node('div',{class:'terminal-log',id:'terminal-output',role:'log',tabindex:'0','aria-label':'Вывод учебного терминала'});
  session.input = node('input',{id:'command','aria-label':'Команда терминала',maxlength:LIMITS.command,enterkeyhint:'go',...browserTextInput});
  session.input.addEventListener('keydown', event=>{
    const history = session.memory.history;
    if (!['ArrowUp','ArrowDown'].includes(event.key) || !history.length) return;
    event.preventDefault();
    if (session.historyAt === history.length) session.historyDraft = session.input.value;
    session.historyAt = Math.max(0,Math.min(history.length,session.historyAt+(event.key==='ArrowUp'?-1:1)));
    session.input.value = history[session.historyAt] ?? session.historyDraft;
    session.input.setSelectionRange(session.input.value.length,session.input.value.length);
  });
  const consoleForm = node('form',{class:'terminal-form',onsubmit:event=>{
    event.preventDefault();
    const value = session.input.value.trim();
    if (value) submit(session,{command:value});
  }},session.prompt,session.input,node('button',{class:'button primary',type:'submit'},'Выполнить'));
  const terminal = node('section',{class:'terminal','aria-labelledby':'terminal-title'},
    node('div',{class:'window-bar'},node('h2',{id:'terminal-title'},'Учебный терминал'),session.shell),
    session.log,consoleForm,paragraph('Enter выполняет команду. Стрелки вверх и вниз открывают историю.','terminal-tip'));
  session.stepCard = node('section',{class:'card current-step','aria-labelledby':'step-heading'});
  const example = node('pre',{class:'code-box example'},lesson.example.command,
    lesson.example.output ? node('span',{class:'example-out'},lesson.example.output) : null);
  const theory = node('details',{class:'card training-card',open:mode==='train' && !saved},node('summary',{},'Короткая теория и пример'),
    paragraph(lesson.theory,'lesson-copy'),example,paragraph(lesson.example.note,'lesson-copy'),moduleSources(module));
  const nav = node('nav',{class:'lesson-nav','aria-label':'Переходы между уроками'},
    index ? secondary('Предыдущий урок',route(lessons[index-1].id)) : secondary('Все уроки','#course'),
    index < lessons.length-1 ? secondary('Следующий урок',route(lessons[index+1].id)) : secondary('Повторение','#review'));
  main.replaceChildren(node('header',{class:'lesson-heading'},
    link(mode==='train' ? 'К программе курса' : 'К списку повторений',mode==='train' ? '#course' : '#review','back'),
    node('div',{class:'meta'},module.title+' · '+(mode==='train' ? 'Урок '+(index+1)+' из '+lessons.length : 'Повторение')+
      ' · '+lesson.minutes+' мин'+(lesson.tag ? ' · '+lesson.tag : '')),
    node('h1',{},lesson.title),paragraph(variant.context)),
    node('div',{class:'lesson-grid'},session.stepCard,terminal,theory),nav);
  if (!session.memory.log.length) addLine(session,{note:saved ? 'Учебное состояние восстановлено. Если для ответа нужен предыдущий вывод, выполни команду ещё раз.' :
    'Учебная среда готова. Введи команду или help для справки.'});
  else for (const entry of session.memory.log) addLine(session,entry,true);
  updatePrompt(session);
  renderStep(session);
  if (!saved && statusOf(store.data,lesson.id) !== 'Пройден') persist(session);
  if (saved && mode === 'train' && statusOf(store.data,lesson.id) !== 'Пройден') persist(session);
}

function render({focus=false}={}) {
  active = null;
  live.textContent = '';
  const hash = location.hash.slice(1);
  const parts = hash.split('/');
  const view = parts[0] || 'course';
  const section = view === 'lesson' ? 'course' : view;
  for (const tab of document.querySelectorAll('.tabs a')) {
    if (tab.dataset.view === section) tab.setAttribute('aria-current','page');
    else tab.removeAttribute('aria-current');
  }
  if (parts.length===1 && view==='course') showCourse();
  else if (parts.length===1 && view==='review') showReview();
  else if (parts.length===1 && view==='cheatsheet') showCheatsheet();
  else if (parts.length===2 && ['lesson','review'].includes(view) && lessonById.has(parts[1])) {
    showLesson(lessonById.get(parts[1]),view==='lesson'?'train':'review');
  } else {
    main.replaceChildren(subhead('Урок не найден','Проверь адрес или открой нужную тему в программе.'),
      wrapper(primary('К списку уроков','#course')));
  }
  const title = main.querySelector('h1')?.textContent;
  document.title = !title || title==='Тренажёр Linux' ? 'Тренажёр Linux' : title + ' · Тренажёр Linux';
  if (focus) {
    window.scrollTo(0,0);
    main.focus({preventScroll:true});
  }
}

window.addEventListener('hashchange',()=>render({focus:true}));
window.addEventListener('storage',event=>{
  if (event.key!==KEY && event.key!==null) return;
  store.receive(event.newValue);
  updateStorageLabel();
  if (event.newValue === null) {
    logs.clear();
    if (active) location.hash = 'course';
    else render();
  } else if (!active && ['','#course','#review'].includes(location.hash)) render();
});

by('skip').addEventListener('click',event=>{event.preventDefault();main.focus();});
by('export').addEventListener('click',()=>{
  const blob = new Blob([JSON.stringify(store.data)],{type:'application/json'});
  const href = URL.createObjectURL(blob), anchor = node('a',{href,download:'linux-progress-'+localDay()+'.json'});
  document.body.append(anchor);
  anchor.click(); anchor.remove();
  setTimeout(()=>URL.revokeObjectURL(href),30000);
  lastNotice = 'Файл прогресса подготовлен.';
  updateStorageLabel();
});
const upload = by('import-file');
by('import').addEventListener('click',()=>upload.click());
upload.addEventListener('change',async()=>{
  const file = upload.files[0];
  upload.value = '';
  if (!file) return;
  try {
    if (file.size > MAX_IMPORT) throw new Error('Файл прогресса слишком большой.');
    const {progress,skipped} = decode(await file.text());
    await store.change(current=>Object.assign(current,merge(current,progress)));
    lastNotice = 'Прогресс объединён. Пройдено '+completedCount(store.data)+' из '+lessons.length+
      (skipped ? '. Пропущено несовместимых записей: '+skipped : '')+'.';
    if (active) logs.delete(active.mode+'/'+active.lesson.id);
    render();
  } catch (error) {
    lastNotice = 'Загрузка не удалась. '+error.message+' Текущий прогресс сохранён.';
  }
  updateStorageLabel();
});
const dialog = by('reset-dialog');
by('reset').addEventListener('click',()=>{dialog.returnValue='cancel';dialog.showModal();});
dialog.addEventListener('close',async()=>{
  if (dialog.returnValue!=='reset') return;
  await store.reset();
  logs.clear();
  lastNotice = 'Прогресс в этом браузере сброшен.';
  if (location.hash==='#course' || !location.hash) render();
  else location.hash='course';
  updateStorageLabel();
});

render();
updateStorageLabel();
