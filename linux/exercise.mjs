import {execute, initial, pathOf} from './terminal.mjs';

export function fingerprint(lesson, mode) {
  // Retire only incompatible attempts. Stable lesson IDs still identify completions.
  const text = JSON.stringify([lesson.revision, lesson[mode].seed, lesson[mode].steps.map(({id,check}) => [id,check])]);
  let value = 2166136261;
  for (const char of text) value = Math.imul(value ^ char.codePointAt(0), 16777619);
  return (value >>> 0).toString(36);
}

export function start(lesson, mode, now = new Date().toISOString()) {
  return {fingerprint: fingerprint(lesson, mode), updated: now, step: lesson[mode].steps[0].id,
    assisted: false, observed: [], state: initial(lesson[mode].seed)};
}

const normalize = value => value.normalize('NFC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('ru');

function matches(actual, expected) {
  if (expected === null || typeof expected !== 'object') return actual === expected;
  if (!actual || typeof actual !== 'object') return false;
  if (Object.hasOwn(expected,'includes')) return Array.isArray(actual) && actual.some(item => matches(item, expected.includes));
  if (Object.hasOwn(expected,'items')) {
    if (!Array.isArray(actual) || actual.length !== expected.items.length) return false;
    const unused = [...actual];
    return expected.items.every(value => {
      const index = unused.findIndex(item => matches(item, value));
      if (index < 0) return false;
      unused.splice(index, 1);
      return true;
    });
  }
  return Object.entries(expected).every(([name,value]) => Object.hasOwn(actual,name) && matches(actual[name],value));
}

const visible = path => path.startsWith('/home/student/') ? '~' + path.slice('/home/student'.length) : path;
const failed = why => ({ok: false, why});
const passed = {ok: true};

function verify(check, state, result, value, observed) {
  if (!check) return failed('');
  switch (check.type) {
    case 'all':
      for (const item of check.checks) {
        const outcome = verify(item,state,result,value,observed);
        if (!outcome.ok) return outcome;
      }
      return passed;
    case 'file': {
      const node = state.fs[check.path], shown = visible(check.path);
      if (!node) return failed('Ожидаемый путь отсутствует: ' + shown + '. Проверь папку назначения и имя.');
      if (check.entry && node.type !== check.entry) return failed('По пути ' + shown + ' нужен ' + (check.entry === 'dir' ? 'каталог.' : 'обычный файл.'));
      if (check.text != null && node.text !== check.text) return failed('Содержимое ' + shown + ' отличается от условия. Сверь текст и количество строк.');
      if (check.pattern && (node.type !== 'file' || !new RegExp(check.pattern,'u').test(node.text))) return failed('Проверь структуру блока, имя выхода и значение масштаба.');
      if (check.mode && check.mode !== node.mode) return failed('Проверь права ' + shown + ' и сохрани права, которые условие не просит менять.');
      if (check.owner && check.owner !== node.owner) return failed('Владелец ' + shown + ' изменился. Сверь его с заданием.');
      return passed;
    }
    case 'absent':
      return Object.hasOwn(state.fs,check.path) ? failed('Файл ещё находится по старому пути ' + visible(check.path) + '.') : passed;
    case 'cwd':
      return state.cwd === check.path ? passed : failed('Сейчас ты в ' + visible(state.cwd) + '. Нужна папка ' + visible(check.path) + '.');
    case 'db': return state.db ? passed : failed('База пакетов ещё не синхронизирована в полном обновлении.');
    case 'package':
      return state.installed[check.name] === check.version ? passed : failed('В локальной базе пока нет нужной версии пакета ' + check.name + '.');
    case 'process':
      return Object.hasOwn(state.processes,check.pid) === check.present ? passed : failed(check.present ?
        'Нужный для работы процесс завершён. Перезапусти попытку, чтобы восстановить начальное состояние.' :
        'Учебный процесс ещё в списке. Сверь PID с выводом ps.');
    case 'service': {
      const entry = state.services[check.key];
      return entry?.status === check.status && entry.restarts >= check.restarts ? passed : failed('Служба пока не достигла нужного состояния. Проверь исправление и перезапуск.');
    }
    case 'answer':
      return typeof value === 'string' && [check.correct, ...check.alternatives].some(item => normalize(item) === normalize(value)) ?
        passed : failed('Ответ пока не совпал. Сверь его со строкой в выводе и форматом шага.');
    case 'fact': {
      if (result?.facts.some(item => item.kind === check.kind && matches(item,check.fields))) return passed;
      const why = {
        listed:'В нужном выводе должна быть видна указанная папка или файл и подробные права.',
        find:'Нужен точный результат поиска. Сверь начальную папку, имя и кавычки в шаблоне.',
        grep:'В выводе пока нет точного набора строк из условия. Проверь образец, файл и номера.',
        count:'Передай в счётчик именно строки из предыдущего шага.',
        cat:'Прочитай именно файл из условия. Сверь его путь.',
        head:'Сверь путь и количество строк с начала.',
        tail:'Сверь путь и количество строк с конца.',
        service:'Сверь имя, состояние и область службы.',
        journal:'Сузь журнал до нужной службы, области и текущей загрузки.',
        shell:'Проверь значение SHELL через printenv.'
      };
      return failed(why[check.kind] || 'Команда выполнена. Для этого шага нужен результат, указанный в условии.');
    }
    case 'eachFact':
      check.tests.forEach((test,index) => {
        if (!observed.includes(index) && result?.facts.some(item => item.kind === test.kind && matches(item,test.fields))) observed.push(index);
      });
      return observed.length === check.tests.length ? passed : failed('Сверено ' + observed.length + ' из ' + check.tests.length + ' папок. Проверь оставшиеся.');
    default: throw new Error('Неизвестная проверка ' + check.type);
  }
}

export function evaluate(check, state, result = null, value, observed = []) {
  return verify(check,state,result,value,observed);
}

export function advance(lesson, mode, draft, {command, answer} = {}) {
  const variant = lesson[mode];
  const index = variant.steps.findIndex(item => item.id === draft.step);
  const current = variant.steps[index];
  if (!current) throw new Error('Нет активного шага.');
  const result = typeof command === 'string' ? execute(draft.state, variant.seed, command) : null;
  if (result?.error) return {result, ok:false, why:result.error};
  const answering = typeof answer === 'string';
  if (answering !== (current.check.type === 'answer')) {
    return {result, ok:false, why:answering ? 'Для этого шага используй терминал.' : ''};
  }
  const outcome = evaluate(current.check,draft.state,result,answer,draft.observed);
  if (!outcome.ok) return {result,...outcome};
  const next = variant.steps[index + 1];
  draft.step = next?.id || null;
  draft.observed = [];
  return {result, ok:true, done:!next};
}
