export const HOME = '/home/student';
export const LIMITS = { command: 600, output: 12000, files: 96, file: 6000, workspace: 26000, path: 300 };

export function pathOf(path, cwd = HOME, expandHome = true) {
  if (expandHome && (path === '~' || path.startsWith('~/'))) path = HOME + path.slice(1);
  const parts = [];
  for (const part of (path.startsWith('/') ? path : cwd + '/' + path).split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return '/' + parts.join('/');
}

const parent = path => path.slice(0, path.lastIndexOf('/')) || '/';
const base = path => path.split('/').at(-1);
const has = (object, key) => Object.hasOwn(object, key);
const file = (text = '', mode = '644', owner = 'student') => ({type: 'file', text, mode, owner});
const directory = (owner = 'student') => ({type: 'dir', mode: '755', owner});

export function initial(seed = {}) {
  const state = {cwd: pathOf(seed.cwd || HOME), shell: seed.shell || 'bash', env: {}, fs: {},
    installed: {...seed.installed}, db: false, processes: {...seed.processes}, services: structuredClone(seed.services || {})};
  for (const path of ['/', '/home', HOME, '/etc', '/tmp', '/var']) {
    state.fs[path] = directory(path === HOME || path === '/tmp' ? 'student' : 'root');
  }
  function addDir(path) {
    if (has(state.fs, path)) return;
    addDir(parent(path));
    state.fs[path] = directory(path.startsWith(HOME + '/') ? 'student' : 'root');
  }
  for (const dir of [...(seed.dirs || []), state.cwd]) addDir(pathOf(dir));
  for (const [key, value] of Object.entries(seed.files || {})) {
    const path = pathOf(key);
    addDir(parent(path));
    state.fs[path] = typeof value === 'string' ? file(value) : file(value.text, value.mode, value.owner);
  }
  return state;
}

function error(message) { throw new Error(message); }
const lines = input => input === '' ? [] : input.replace(/\n$/, '').split('\n');
const printed = items => items.length ? items.join('\n') + '\n' : '';
const help = {
  pwd: 'pwd: показать текущую папку.', cd: 'cd [ПАПКА]: перейти. Без пути — домой.',
  ls: 'ls [-a] [-l] [-h] [ПУТЬ]…\n  -a  показать имена с точкой\n  -l  подробный список\n  -h  понятные размеры (вместе с -l)',
  cat: 'cat [ФАЙЛ]…: прочитать текст.', head: 'head [-n ЧИСЛО] [ФАЙЛ]…', tail: 'tail [-n ЧИСЛО] [ФАЙЛ]…',
  mkdir: 'mkdir [-p] ПАПКА…', touch: 'touch ФАЙЛ…', cp: 'cp ИСТОЧНИК НАЗНАЧЕНИЕ', mv: 'mv ИСТОЧНИК НАЗНАЧЕНИЕ',
  rm: 'rm ФАЙЛ…', find: 'find [ПАПКА] [-type f|d] -name ШАБЛОН', grep: 'grep [-n] [-i] [-F] ШАБЛОН [ФАЙЛ]…',
  wc: 'wc -l [ФАЙЛ]…', echo: 'echo [ТЕКСТ]…', chmod: 'chmod u+x|ЧИСЛО ФАЙЛ', id: 'id -un',
  printenv: 'printenv ИМЯ', export: 'export ИМЯ=ЗНАЧЕНИЕ (Bash)', set: 'set -x ИМЯ ЗНАЧЕНИЕ (Fish)', bash: 'bash', fish: 'fish',
  ps: 'ps [-e|-ef|aux]', kill: 'kill [-TERM|-15] PID', df: 'df -h [ПУТЬ]', du: 'du -sh ПУТЬ', diff: 'diff [-u] СТАРЫЙ НОВЫЙ',
  pacman: 'pacman -Q [ПАКЕТ] | -Ss ПОИСК | -S ПАКЕТ | -Syu [ПАКЕТ]',
  systemctl: 'systemctl [--user] status|is-active|restart СЛУЖБА',
  journalctl: 'journalctl [--user] [-b|--boot] [-u|--unit СЛУЖБА] [--no-pager]',
  uname: 'uname -r', niri: 'niri msg outputs | niri validate [-c|--config ПУТЬ]',
  ip: 'ip [-br] link [show]', getent: 'getent hosts ИМЯ', wpctl: 'wpctl status | wpctl get-volume ID',
  man: 'man КОМАНДА', help: 'help: показать список возможностей.'
};
export const COMMANDS = Object.keys(help);

function tokenize(source, env) {
  const tokens = [];
  let word = '', started = false, quote = '';
  const push = () => { if (started) tokens.push({word}); word = ''; started = false; };
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (char === '\\' && quote !== "'") {
      if (index + 1 === source.length) error('После обратной косой черты нужен символ.');
      const next = source[++index];
      word += quote === '"' && !['$', '"', '\\', '`'].includes(next) ? '\\' + next : next;
      started = true;
    } else if (char === quote) {
      quote = '';
    } else if (!quote && (char === '"' || char === "'")) {
      quote = char; started = true;
    } else if (!quote && /\s/u.test(char)) {
      push();
    } else if (!quote && '|>'.includes(char)) {
      push();
      const op = char === '>' && source[index + 1] === '>' ? (index++, '>>') : char;
      tokens.push({op});
    } else if (!quote && !started && char === '~' && (index + 1 === source.length || /[\s/|>]/u.test(source[index + 1]))) {
      word += HOME; started = true;
    } else if (char === '$' && quote !== "'") {
      const match = source.slice(index + 1).match(/^(?:\{([A-Za-z_][\w]*)\}|([A-Za-z_][\w]*))/);
      if (!match) error('Поддерживаются подстановки вида $ИМЯ с латинскими буквами.');
      const name = match[1] || match[2];
      word += has(env,name) ? env[name] : '';
      index += match[0].length; started = true;
    } else {
      if (!quote && ';&<`'.includes(char)) error('Из операторов терминал принимает |, > и >>.');
      word += char; started = true;
    }
  }
  if (quote) error('Закрой кавычки. Путь с пробелом должен целиком стоять в кавычках.');
  push();
  return tokens;
}

function options(args, spec = {}, exact = []) {
  const flags = new Map(), operands = [];
  let end = false;
  function add(flag, value, index) {
    if (!has(spec, flag)) error('Флаг ' + flag + ' здесь недоступен. Открой --help.');
    if (spec[flag] && value == null) {
      value = args[++index];
      if (value == null) error('После ' + flag + ' нужен аргумент.');
    }
    if (!spec[flag] && value != null) error('Флаг ' + flag + ' не принимает аргумент.');
    flags.set(flag, spec[flag] ? value : true);
    return index;
  }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!end && arg === '--') { end = true; continue; }
    if (end || !arg.startsWith('-') || arg === '-') { operands.push(arg); continue; }
    if (arg.startsWith('--') || exact.includes(arg) || has(spec, arg)) {
      const [flag, ...value] = arg.split('=');
      i = add(flag, value.length ? value.join('=') : undefined, i);
    } else {
      for (let j = 1; j < arg.length; j++) {
        const flag = '-' + arg[j];
        const value = spec[flag] ? arg.slice(j + 1) || undefined : undefined;
        i = add(flag, value, i);
        if (spec[flag]) break;
      }
    }
  }
  return {flags, operands};
}

const usage = (command, condition) => { if (!condition) error('Поддерживаемый синтаксис:\n' + help[command]); };
const human = bytes => {
  for (const [unit, size] of [['G', 1024 ** 3], ['M', 1024 ** 2], ['K', 1024]]) {
    if (bytes >= size) return (bytes / size).toFixed(bytes % size ? 1 : 0) + unit;
  }
  return String(bytes);
};
const bytes = str => new TextEncoder().encode(str).length;
const safeObject = object => Object.assign(Object.create(null), object);
const readOnly = new Set(['pwd','ls','cat','head','tail','find','grep','wc','echo','id','printenv','ps','df','du','diff','journalctl','uname','niri','ip','getent','wpctl','man','help']);

// Match the small glob subset without compiling an untrusted regular expression.
function glob(pattern, name) {
  const wanted = [...pattern], actual = [...name];
  let row = [true, ...actual.map(() => false)];
  for (const char of wanted) {
    const next = [char === '*' && row[0]];
    for (const [index, item] of actual.entries()) {
      next.push(char === '*' ? next[index] || row[index + 1] : row[index] && (char === '?' || char === item));
    }
    row = next;
  }
  return row.at(-1);
}

function run(state, seed, argv, input, piped = false, from = []) {
  let [command, ...args] = argv;
  const sudo = command === 'sudo';
  if (sudo) [command, ...args] = args;
  if (!command || !has(help, command)) error('Команда «' + (command || 'sudo') + '» недоступна. Введи help, чтобы увидеть список.');
  const facts = [];
  const result = (output = '', code = 0, paths = []) => ({output, code, facts, paths});
  if (args.length === 1 && args[0] === '--help') {
    facts.push({kind: 'doc', command});
    return result(help[command] + '\n');
  }
  if (piped && !readOnly.has(command)) error('В тренировке конвейер принимает только команды чтения.');
  const plain = () => options(args).operands;
  const path = value => pathOf(value, state.cwd, false);
  const exists = p => has(state.fs, p);
  function get(p) {
    if (!exists(p)) error('Нет такого пути: ' + p + '. Проверь имя и текущую папку через pwd и ls.');
    return state.fs[p];
  }
  function permit(p, bit) {
    const entry = get(p);
    const digit = Number(entry.mode[entry.owner === 'student' ? 0 : 2]);
    if (!sudo && !(digit & bit)) error('Permission denied: ' + p + '. Проверь владельца и права через ls -l.');
  }
  function needDir(p) {
    if (p !== '/') needDir(parent(p));
    if (get(p).type !== 'dir') error('Это не папка: ' + p);
    permit(p, 1);
  }
  function read(p) {
    needDir(parent(p));
    if (get(p).type !== 'file') error('Это папка: ' + p);
    permit(p, 4);
    return get(p).text;
  }
  function write(p, value, mode = '644', owner = 'student') {
    if (p.length > LIMITS.path || value.length > LIMITS.file) error('Превышен размер учебного пути или файла.');
    needDir(parent(p));
    if (exists(p)) {
      if (get(p).type !== 'file') error('Это папка: ' + p);
      permit(p, 2);
      state.fs[p].text = value;
    } else {
      permit(parent(p), 2);
      if (Object.keys(state.fs).length >= LIMITS.files) error('Достигнут предел учебных файлов.');
      state.fs[p] = file(value, mode, sudo ? 'root' : owner);
    }
  }
  function content(operands) {
    return operands.length ? operands.map(name => name === '-' ? input : read(path(name))).join('') : input;
  }
  function operandPaths(operands) {
    return [...new Set((operands.length ? operands : ['-']).flatMap(name=>name === '-' ? from : [path(name)]))];
  }
  function under(p) { return Object.keys(state.fs).filter(key => p === '/' || key === p || key.startsWith(p + '/')).sort(); }
  function markup(p, name, flags) {
    if (!flags.has('-l')) return name;
    const entry = get(p);
    const mode = [...entry.mode].map(char => [4, 2, 1].map((mask, i) => Number(char) & mask ? 'rwx'[i] : '-').join('')).join('');
    const size = entry.type === 'dir' ? 4096 : bytes(entry.text);
    return (entry.type === 'dir' ? 'd' : '-') + mode + '  1 ' + entry.owner + ' ' + entry.owner + '  ' +
      (flags.has('-h') ? human(size) : size) + '  ' + name;
  }
  switch (command) {
    case 'pwd':
      usage(command, !plain().length); facts.push({kind: 'cwd', path: state.cwd}); return result(state.cwd + '\n');
    case 'cd': {
      const names = plain(); usage(command, names.length <= 1);
      const p = path(names[0] || HOME); needDir(p); state.cwd = p; return result();
    }
    case 'help':
      usage(command, !plain().length); return result('Команды: ' + COMMANDS.join(', ') + '.\nОператоры: |, >, >>. Для справки используй man КОМАНДА или КОМАНДА --help.\n');
    case 'man': {
      const names = plain(); usage(command, names.length === 1 && has(help, names[0]));
      facts.push({kind: 'doc', command: names[0]}); return result(help[names[0]] + '\n');
    }
    case 'ls': {
      const {flags, operands} = options(args, {'-a': false, '-l': false, '-h': false});
      const shown = [];
      for (const name of operands.length ? operands : ['.']) {
        const p = path(name);
        if (get(p).type !== 'dir') {
          shown.push(markup(p, name, flags)); facts.push({kind: 'listed', path: p, long: flags.has('-l')}); continue;
        }
        permit(p, 4);
        if (flags.has('-a')) shown.push(markup(p, '.', flags), markup(parent(p), '..', flags));
        for (const key of under(p)) {
          if (key === p || parent(key) !== p || (!flags.has('-a') && base(key).startsWith('.'))) continue;
          shown.push(markup(key, base(key), flags)); facts.push({kind: 'listed', path: key, long: flags.has('-l')});
        }
      }
      return result(printed(shown));
    }
    case 'mkdir': {
      const {flags, operands} = options(args, {'-p': false}); usage(command, operands.length > 0);
      function make(p) {
        if (exists(p)) {
          if (flags.has('-p')) { needDir(p); return; }
          error('Путь уже существует: ' + p);
        }
        if (flags.has('-p') && !exists(parent(p))) make(parent(p));
        needDir(parent(p)); permit(parent(p), 2);
        if (p.length > LIMITS.path || Object.keys(state.fs).length >= LIMITS.files) error('Достигнут предел учебных файлов и путей.');
        state.fs[p] = directory(sudo ? 'root' : 'student');
      }
      operands.forEach(name => make(path(name))); return result();
    }
    case 'touch': {
      const names = plain(); usage(command, names.length > 0);
      for (const name of names) {
        const p = path(name);
        if (exists(p)) permit(p, 2);
        else write(p, '');
      }
      return result();
    }
    case 'cat': case 'head': case 'tail': {
      const {flags, operands} = options(args, command === 'cat' ? {} : {'-n': true});
      if (!operands.length && !piped && !input) error('Укажи файл или подай текст через |.');
      const original = content(operands);
      const n = String(flags.get('-n') ?? '10');
      usage(command, /^\d{1,4}$/.test(n));
      const output = command === 'cat' ? original : printed(command === 'head' ?
        lines(original).slice(0, Number(n)) : (Number(n) ? lines(original).slice(-Number(n)) : []));
      const paths = operandPaths(operands);
      facts.push({kind: command, paths, count: Number(n), output}); return result(output,0,paths);
    }
    case 'cp': case 'mv': {
      const names = plain(); usage(command, names.length === 2);
      const from = path(names[0]); let to = path(names[1]);
      if (exists(to) && get(to).type === 'dir') to = pathOf(to + '/' + base(from));
      if (from === to) error('Исходный путь и назначение совпадают.');
      const source = get(from);
      const original = read(from);
      if (command === 'mv') permit(parent(from), 2);
      const destinationExists = exists(to);
      write(to, original, source.mode, command === 'mv' ? source.owner : 'student');
      if (command === 'mv') {
        if (!destinationExists || sudo || state.fs[to].owner === 'student') state.fs[to] = {...source};
        delete state.fs[from];
      }
      return result();
    }
    case 'rm': {
      const names = plain(); usage(command, names.length > 0);
      for (const name of names) {
        const p = path(name);
        if (get(p).type !== 'file') error('rm в тренажёре удаляет только отдельные файлы: ' + p);
        permit(parent(p), 2); delete state.fs[p];
      }
      return result();
    }
    case 'find': {
      const start = args[0]?.startsWith('-') ? '.' : (args.shift() || '.');
      const {flags, operands} = options(args, {'-name': true, '-type': true});
      usage(command, !operands.length && flags.has('-name') && (!flags.has('-type') || ['f','d'].includes(flags.get('-type'))));
      const p = path(start); get(p);
      const pattern = flags.get('-name');
      const hits = under(p).filter(key => glob(pattern, base(key)) && (!flags.has('-type') || get(key).type[0] === flags.get('-type')));
      const shown = hits.map(key => key === p ? start : start.replace(/\/$/, '') + '/' + (p === '/' ? key.slice(1) : key.slice(p.length + 1)));
      facts.push({kind: 'find', hits}); return result(printed(shown));
    }
    case 'grep': {
      const {flags, operands} = options(args, {'-n': false, '-i': false, '-F': false});
      usage(command, operands.length > 0);
      const [pattern, ...names] = operands;
      if (!names.length && !piped) error('Укажи файл или подай текст через |.');
      // Literal patterns plus the simple beginning/end anchors used in lessons.
      const folded = value => flags.has('-i') ? value.toLocaleLowerCase('ru') : value;
      let needle = folded(pattern);
      const start = !flags.has('-F') && needle.startsWith('^');
      const end = !flags.has('-F') && needle.endsWith('$');
      if (start) needle = needle.slice(1);
      if (end) needle = needle.slice(0, -1);
      if (!flags.has('-F') && /[\\.*+?[\](){}|^$]/u.test(needle)) error('Для буквального совпадения используй grep -F. Учебный grep принимает обычный текст и якоря ^ и $.');
      const matches = [];
      for (const name of names.length ? names : ['-']) {
        for (const [index, line] of lines(name === '-' ? input : read(path(name))).entries()) {
          const value = folded(line);
          const match = start && end ? value === needle : start ? value.startsWith(needle) : end ? value.endsWith(needle) : value.includes(needle);
          if (match) matches.push({line, number: index + 1, name});
        }
      }
      const output = printed(matches.map(item => (names.length > 1 ? item.name + ':' : '') + (flags.has('-n') ? item.number + ':' : '') + item.line));
      const paths = operandPaths(names);
      facts.push({kind: 'grep', numbered: flags.has('-n'), matches, paths, output});
      return result(output, matches.length ? 0 : 1, paths);
    }
    case 'wc': {
      const {flags, operands} = options(args, {'-l': false}); usage(command, flags.has('-l') && operands.length <= 1);
      if (!operands.length && !piped) error('Укажи файл или передай вывод через |.');
      const original = content(operands);
      const count = original.split('\n').length - 1;
      facts.push({kind: 'count', count, input: original, piped});
      return result(String(count) + (operands.length && operands[0] !== '-' ? ' ' + operands[0] : '') + '\n');
    }
    case 'echo': return result(args.join(' ') + '\n');
    case 'chmod': {
      const names = plain(); usage(command, names.length === 2 && /^(u\+x|[0-7]{3})$/.test(names[0]));
      const p = path(names[1]), entry = get(p);
      if (entry.type !== 'file') error('Выбери учебный файл.');
      if (!sudo && entry.owner !== 'student') error('Permission denied: права меняет владелец или администратор.');
      entry.mode = names[0] === 'u+x' ? String(Number(entry.mode[0]) | 1) + entry.mode.slice(1) : names[0]; return result();
    }
    case 'id':
      usage(command, args.length === 1 && args[0] === '-un'); return result((sudo ? 'root' : 'student') + '\n');
    case 'printenv': {
      const names = plain(); usage(command, names.length === 1);
      const values = safeObject({...state.env, SHELL: '/usr/bin/' + (seed.shell || 'bash'), HOME, XDG_SESSION_TYPE: seed.session || 'wayland'});
      if (names[0] === 'SHELL') facts.push({kind: 'shell', shell: state.shell, login: seed.shell || 'bash'});
      if (names[0] === 'XDG_SESSION_TYPE') facts.push({kind: 'session', value: values[names[0]]});
      if (has(state.env, names[0])) facts.push({kind: 'env', shell: state.shell, name: names[0], value: values[names[0]]});
      return has(values, names[0]) ? result(values[names[0]] + '\n') : result('', 1);
    }
    case 'bash': case 'fish':
      usage(command, !plain().length); state.shell = command; return result('Открыт учебный ' + command + '.\n');
    case 'export': case 'set': {
      const isFish = command === 'set';
      if (state.shell !== (isFish ? 'fish' : 'bash')) error('Эта форма в тренажёре относится к ' + (isFish ? 'Fish' : 'Bash') + '.');
      const match = args[0]?.match(/^([A-Z][A-Z0-9_]*)=(.*)$/s);
      usage(command, isFish ? args.length === 3 && args[0] === '-x' && /^[A-Z][A-Z0-9_]*$/.test(args[1]) : args.length === 1 && match);
      const [name, value] = isFish ? args.slice(1) : match.slice(1);
      if (['HOME','SHELL','XDG_SESSION_TYPE'].includes(name) || name.length > 40 || value.length > 240 ||
          (!has(state.env, name) && Object.keys(state.env).length >= 32)) error('Используй отдельную короткую учебную переменную.');
      state.env[name] = value; facts.push({kind: 'export', shell: state.shell, name, value}); return result();
    }
    case 'ps': {
      usage(command, args.length <= 1 && (!args.length || ['-e','-ef','aux'].includes(args[0])));
      facts.push({kind: 'processes', pids: Object.keys(state.processes)});
      const full = args[0] === '-ef', bsd = args[0] === 'aux';
      const header = full ? 'UID       PID  PPID C STIME TTY      TIME CMD' :
        bsd ? 'USER      PID %CPU %MEM    VSZ   RSS TTY STAT START TIME COMMAND' : '  PID TTY          TIME CMD';
      const rows = Object.entries(state.processes).map(([pid, name]) => full ?
        'student ' + pid.padStart(5) + '     1 0 10:00 pts/0 00:00:00 ' + name : bsd ?
        'student ' + pid.padStart(5) + '  0.0  0.1   8000  1000 pts/0 S 10:00 0:00 ' + name :
        pid.padStart(5) + ' pts/0    00:00:00 ' + name);
      return result(printed([header, ...rows]));
    }
    case 'kill': {
      const {operands} = options(args, {'-TERM': false, '-15': false});
      usage(command, operands.length === 1 && /^\d+$/.test(operands[0]));
      if (!has(state.processes, operands[0])) error('Такого учебного PID нет. Сверься с ps.');
      delete state.processes[operands[0]]; return result();
    }
    case 'df': case 'du': {
      const {flags, operands} = options(args, {'-h': false, ...(command === 'du' ? {'-s': false} : {})});
      usage(command, operands.length <= 1);
      const p = path(operands[0] || '.'); get(p);
      if (command === 'df') {
        facts.push({kind: 'df'});
        return result(seed.df || 'Filesystem      Size  Used Avail Use% Mounted on\n/dev/vda2        48G   46G  2.0G  96% /\n');
      }
      const rows = Object.entries(seed.sizes || {}).filter(([dir]) => pathOf(dir) === p || pathOf(dir).startsWith(p + '/'));
      const total = rows.reduce((sum, [, size]) => sum + size, 0);
      facts.push({kind: 'du', path: p});
      const fmt = flags.has('-h') ? human : size => String(Math.ceil(size / 1024));
      return result(printed([...(flags.has('-s') ? [] : rows.filter(([dir]) => pathOf(dir) !== p).map(([dir, size]) => fmt(size) + '\t' + pathOf(dir))), fmt(total) + '\t' + (operands[0] || '.')]));
    }
    case 'diff': {
      const {flags, operands} = options(args, {'-u': false}); usage(command, operands.length === 2);
      const paths = operands.map(path), [left, right] = paths.map(read);
      facts.push({kind: 'diff', paths});
      if (left === right) return result();
      const before = lines(left), after = lines(right);
      const removed = before.map(line => '-' + line), added = after.map(line => '+' + line);
      return result(flags.has('-u') ? printed(['--- ' + operands[0], '+++ ' + operands[1],
        '@@ -' + (before.length ? 1 : 0) + ',' + before.length + ' +' + (after.length ? 1 : 0) + ',' + after.length + ' @@', ...removed, ...added]) :
        printed([before.length && after.length ? '1,' + before.length + 'c1,' + after.length : before.length ? '1,' + before.length + 'd0' : '0a1,' + after.length,
          ...before.map(line => '< ' + line), ...(before.length && after.length ? ['---'] : []), ...after.map(line => '> ' + line)]), 1);
    }
    case 'pacman': {
      const {flags, operands} = options(args, {'-Q': false, '-S': false, '-s': false, '-y': false, '-u': false});
      const combined = [...flags.keys()].sort().join('');
      const catalog = seed.catalog || {};
      if (combined === '-Q') {
        const names = operands.length ? operands : Object.keys(state.installed).sort();
        const found = [], missing = [];
        for (const name of names) {
          if (has(state.installed, name)) found.push(name + ' ' + state.installed[name]);
          else missing.push('error: package ' + name + ' was not found');
        }
        facts.push({kind: 'query', names, found: names.filter(name => has(state.installed, name))});
        return result(printed([...found, ...missing]), missing.length ? 1 : 0);
      }
      if (combined === '-S-s') {
        usage(command, operands.length === 1);
        const query = operands[0].toLowerCase();
        const found = Object.entries(catalog).filter(([name, item]) => (name + ' ' + item.desc).toLowerCase().includes(query));
        facts.push({kind: 'search', names: found.map(([name]) => name)});
        return result(printed(found.map(([name, item]) => item.repo + '/' + name + ' ' + item.version + '\n    ' + item.desc)), found.length ? 0 : 1);
      }
      if (flags.has('-y') && !flags.has('-u')) error('Учебная система ожидает полное обновление. Добавь -u, чтобы обновить установленные пакеты вместе с базой.');
      const full = combined === '-S-u-y';
      usage(command, (full || combined === '-S') && (full || operands.length > 0));
      if (!sudo) error('Permission denied: для изменения базы пакетов нужен учебный sudo.');
      for (const name of operands) if (!has(catalog, name)) error('Пакет не найден в учебном репозитории: ' + name);
      if (full) {
        state.db = true;
        for (const name of Object.keys(state.installed)) if (has(catalog, name)) state.installed[name] = catalog[name].version;
      }
      for (const name of operands) state.installed[name] = catalog[name].version;
      return result(printed([...(full ? [':: Синхронизированы базы пакетов', ':: Полное обновление выполнено'] : []), ...operands.map(name => 'установлен ' + name + ' ' + catalog[name].version)]));
    }
    case 'systemctl': {
      const {flags, operands} = options(args, {'--user': false, '--no-pager': false});
      const [verb, name] = operands;
      usage(command, operands.length === 2 && ['status','is-active','restart'].includes(verb));
      const scope = flags.has('--user') ? 'user' : 'system';
      const unit = name.endsWith('.service') ? name : name + '.service';
      const key = scope + ':' + unit;
      if (!has(state.services, key)) error('Служба ' + unit + ' не найдена в этой области. Проверь, нужна ли опция --user.');
      const service = state.services[key];
      if (verb === 'restart') {
        if (scope === 'system' && !sudo) error('Permission denied: системной службе нужен учебный sudo.');
        if (scope === 'user' && sudo) error('Запусти пользовательскую команду от student, чтобы обратиться к его службам.');
        const rule = seed.rules?.[key];
        const entry = rule && state.fs[pathOf(rule.path)];
        const fixed = !rule || (entry?.type === 'file' && (rule.mode ? entry.mode === rule.mode : entry.text.trim() === rule.text));
        service.status = fixed ? 'active' : 'failed';
        service.restarts++;
        return result(fixed ? 'Служба перезапущена.\n' : 'Служба снова завершилась с ошибкой. Проверь условия запуска и журнал.\n', fixed ? 0 : 1);
      }
      facts.push({kind: 'service', key, status: service.status});
      return result(verb === 'is-active' ? service.status + '\n' :
        '● ' + unit + ' — ' + service.label + '\n     Loaded: loaded\n     Active: ' + (service.status === 'active' ? 'active (running)' : service.status === 'inactive' ? 'inactive (dead)' : 'failed (Result: exit-code)') + '\n', service.status === 'active' ? 0 : 3);
    }
    case 'journalctl': {
      const {flags, operands} = options(args, {'--user': false, '-b': false, '--boot': false, '-u': true, '--unit': true, '--no-pager': false});
      usage(command, !operands.length);
      let name = flags.get('-u') || flags.get('--unit');
      if (name && !name.endsWith('.service')) name += '.service';
      const boot = flags.has('-b') || flags.has('--boot');
      const scope = flags.has('--user') ? 'user' : 'system';
      const entries = (seed.journal || []).filter(row => row.scope === scope && (!name || row.unit === name) && (!boot || row.boot === 0));
      const newer = Object.entries(state.services).filter(([key, value]) => key.startsWith(scope + ':') && (!name || key === scope + ':' + name) && value.restarts > 0)
        .map(([key, value]) => 'ноя 28 18:42:00 host ' + key.split(':')[1] + ': ' + (value.status === 'active' ? 'Started successfully' : 'Restart failed'));
      facts.push({kind: 'journal', scope, name, boot, messages: entries.map(row => row.message)});
      return result(printed([...entries.map(row => row.date + ' host ' + row.unit + ': ' + row.message), ...newer]) || '-- No entries --\n');
    }
    case 'uname':
      usage(command, args.length === 1 && args[0] === '-r'); facts.push({kind: 'kernel'}); return result((seed.kernel || '6.18.1-1-cachyos') + '\n');
    case 'niri': {
      const {flags, operands} = options(args, {'-c': true, '--config': true});
      if (operands.join(' ') === 'msg outputs' && !flags.size) {
        facts.push({kind: 'outputs'}); return result(seed.outputs || 'Нет учебных мониторов.\n');
      }
      usage(command, operands.join(' ') === 'validate' && args[0] === 'validate');
      const p = path(flags.get('-c') || flags.get('--config') || HOME+'/.config/niri/config.kdl');
      const raw = read(p);
      if (!/^\s*output\s+"[\w-]+"\s*\{\s*scale\s+[1-4](?:\.\d+)?\s*\}\s*$/u.test(raw)) error('Ошибка KDL в ' + p + '. Учебный валидатор ожидает блок output с параметром scale и закрывающей фигурной скобкой.');
      facts.push({kind: 'valid', path: p}); return result('Config is valid.\n');
    }
    case 'ip': {
      const {operands} = options(args, {'-br': false}); usage(command, ['link','link show'].includes(operands.join(' ')));
      facts.push({kind: 'link'}); return result(seed.link || 'lo    UNKNOWN\n');
    }
    case 'getent': {
      const names = plain(); usage(command, names.length === 2 && names[0] === 'hosts');
      facts.push({kind: 'resolve', name: names[1]});
      if (seed.dns && names[1] === seed.dns.name && seed.dns.address) return result(seed.dns.address + '  ' + names[1] + '\n');
      return result('', 2);
    }
    case 'wpctl': {
      const names = plain();
      if (names.join(' ') === 'status') {
        facts.push({kind: 'audio'}); return result(seed.audio?.status || 'Нет учебных устройств.\n');
      }
      usage(command, names.length === 2 && names[0] === 'get-volume');
      const id = names[1] === '@DEFAULT_AUDIO_SINK@' ? seed.audio?.default : names[1];
      const volumes = seed.audio?.volumes || {};
      if (!has(volumes, id)) error('Устройство не найдено. Проверь номер в wpctl status.');
      facts.push({kind: 'volume', id}); return result('Volume: ' + volumes[id] + '\n');
    }
  }
}

export function execute(state, seed, source) {
  let sudo = false;
  try {
    if (source.length > LIMITS.command) error('Команда длиннее ' + LIMITS.command + ' символов.');
    if (/[\x00-\x1f\x7f]/u.test(source)) error('Введи одну строку без управляющих символов.');
    const tokens = tokenize(source, {...state.env, HOME, SHELL: '/usr/bin/' + (seed.shell || 'bash'), XDG_SESSION_TYPE: seed.session || 'wayland'});
    if (!tokens.length) return {output: '', code: 0, facts: []};
    const redirectIndex = tokens.findIndex(token => token.op === '>' || token.op === '>>');
    const redirect = redirectIndex < 0 ? null : tokens.splice(redirectIndex);
    if (redirect && (redirect.length !== 2 || !redirect[1].word)) error('После > или >> укажи один путь к файлу, при необходимости в кавычках.');
    const stages = [[]];
    for (const token of tokens) {
      if (token.op === '|') stages.push([]);
      else stages.at(-1).push(token.word);
    }
    if (stages.length > 4 || stages.some(stage => !stage.length)) error('Введи команду с каждой стороны |. Поддерживается до четырёх команд.');
    if ((stages.length > 1 || redirect) && stages.some(stage => !readOnly.has(stage[stage[0] === 'sudo' ? 1 : 0]))) error('Конвейер и перенаправление работают с командами чтения. Список доступен через help.');
    if (redirect && stages.some(stage => stage[0] === 'sudo' && stage[1] === 'echo')) error('Перенаправление выполняет оболочка от student. sudo для echo не повышает права на запись.');
    for (const stage of stages) sudo ||= stage[0] === 'sudo';
    const next = structuredClone(state);
    let target;
    if (redirect) {
      const p = pathOf(redirect[1].word, next.cwd, false), entry = next.fs[p], dir = next.fs[parent(p)];
      if (p.length > LIMITS.path) error('Слишком длинный учебный путь.');
      if (!dir || dir.type !== 'dir') error('Папка назначения отсутствует. Проверь путь через pwd и ls.');
      if (entry?.type === 'dir') error('Для перенаправления укажи файл, а не папку.');
      const destination = entry || dir;
      if (!(Number(destination.mode[destination.owner === 'student' ? 0 : 2]) & 2)) error('Permission denied: перенаправление выполняет оболочка от student.');
      if (!entry && Object.keys(next.fs).length >= LIMITS.files) error('Достигнут предел учебных файлов.');
      target = {p, entry, prefix: redirect[0].op === '>>' ? entry?.text || '' : ''};
    }
    let output = '', code = 0, sources = [];
    const facts = [], diagnostics = [];
    for (const [index, stage] of stages.entries()) {
      const result = run(next, seed, stage, output, index > 0, sources);
      if (index > 0 && output !== result.output) facts.length = 0;
      output = result.output;
      sources = result.paths;
      code = result.code;
      facts.push(...result.facts);
      if (output.length > LIMITS.output) {
        if (redirect || index < stages.length - 1) error('Промежуточный вывод слишком длинный.');
        output = output.slice(0, LIMITS.output - 30) + '\n[Вывод сокращён]\n';
      }
    }
    if (target) {
      const value = target.prefix + output;
      if (value.length > LIMITS.file) error('Превышен размер учебного файла.');
      next.fs[target.p] = target.entry ? {...target.entry, text: value} : file(value);
      facts.length = 0;
      facts.push({kind: 'redirect', path: target.p, op: redirect[0].op});
      output = '';
    }
    const size = Object.entries(next.fs).reduce((total, [path, entry]) => total + bytes(path) + bytes(entry.text || ''),0);
    if (size > LIMITS.workspace) error('В этой попытке слишком много учебных данных. Удали лишние файлы или перезапусти задание.');
    Object.assign(state, next);
    if (sudo) diagnostics.push('[Учебный sudo] Команда получила права администратора в сценарии.');
    return {output, code, facts, diagnostics};
  } catch (err) {
    return {output: '', code: 2, facts: [], error: err.message, diagnostics: sudo ? ['[Учебный sudo] Виртуальное повышение прав.'] : []};
  }
}
