import {lessons, lessonById} from './course/index.mjs';
import {fingerprint} from './exercise.mjs';
import {HOME, LIMITS, pathOf} from './terminal.mjs';

export const KEY = 'seyuga-linux-trainer:progress:v1';
export const MAX_IMPORT = 5 * 1024 * 1024;
export const SCHEMA = 1;
export const empty = () => ({version:SCHEMA, last:null, records:{}});
const modes = ['train','review'];
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const owns = (object,key) => Object.hasOwn(object,key);
const timestamp = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const bounded = (value, max) => typeof value === 'string' && value.length <= max && !value.includes('\0');

export function localDay(date = new Date(), offset = 0) {
  const shifted = new Date(date.getFullYear(),date.getMonth(),date.getDate() + offset,12);
  return [shifted.getFullYear(),String(shifted.getMonth()+1).padStart(2,'0'),String(shifted.getDate()).padStart(2,'0')].join('-');
}
const day = value => typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;

function problem(text) { throw new Error(text); }
function ensure(condition, text) { if (!condition) problem(text); }
function entries(value, limit, label) {
  ensure(object(value) && Object.keys(value).length <= limit,'Неверное поле «' + label + '».');
  return Object.entries(value);
}

function readState(raw, seed) {
  ensure(object(raw) && ['fish','bash'].includes(raw.shell) && typeof raw.db === 'boolean','Неверное состояние терминала.');
  const fs = {};
  const encoder = new TextEncoder();
  let bytes = 0;
  for (const [path,node] of entries(raw.fs,LIMITS.files,'файлы')) {
    ensure(bounded(path,LIMITS.path) && path.startsWith('/') && pathOf(path) === path && !/[\x00-\x1f\x7f]/u.test(path) &&
      object(node) && ['dir','file'].includes(node.type) && typeof node.mode === 'string' && /^[0-7]{3}$/.test(node.mode) &&
      ['root','student'].includes(node.owner),'Неверный путь, тип или права учебного файла.');
    ensure(node.type !== 'file' || bounded(node.text,LIMITS.file),'Неверное содержимое учебного файла.');
    bytes += encoder.encode(path).length + (node.type === 'file' ? encoder.encode(node.text).length : 0);
    fs[path] = {type:node.type,mode:node.mode,owner:node.owner,...(node.type === 'file' ? {text:node.text}:{})};
  }
  ensure(bytes <= LIMITS.workspace,'Слишком большой учебный каталог.');
  ensure(fs['/']?.type === 'dir' && fs[HOME]?.type === 'dir' && bounded(raw.cwd,LIMITS.path) &&
    owns(fs,raw.cwd) && fs[raw.cwd].type === 'dir','Не найдена текущая или домашняя папка.');
  for (const path of Object.keys(fs)) {
    if (path !== '/') ensure(fs[path.slice(0,path.lastIndexOf('/')) || '/']?.type === 'dir','Не найдена родительская папка учебного файла.');
  }
  const env = {};
  for (const [key,value] of entries(raw.env,32,'переменные')) {
    ensure(/^[A-Z][A-Z0-9_]{0,39}$/.test(key) && bounded(value,240) &&
      !['SHELL','HOME','XDG_SESSION_TYPE'].includes(key),'Неверная учебная переменная.');
    env[key] = value;
  }
  const installed = {};
  for (const [key,value] of entries(raw.installed,40,'пакеты')) {
    const versions = [seed.installed?.[key],seed.catalog?.[key]?.version];
    ensure((owns(seed.installed || {},key) || owns(seed.catalog || {},key)) && typeof value === 'string' &&
      versions.includes(value),'Неизвестная версия учебного пакета.');
    installed[key] = value;
  }
  const processes = {};
  for (const [pid,name] of entries(raw.processes,40,'процессы')) {
    ensure(owns(seed.processes || {},pid) && seed.processes[pid] === name,'Неизвестный учебный процесс.');
    processes[pid] = name;
  }
  const services = {};
  for (const [key,service] of entries(raw.services,40,'службы')) {
    ensure(owns(seed.services || {},key) && object(service) && service.label === seed.services[key].label &&
      ['active','inactive','failed'].includes(service.status) && Number.isSafeInteger(service.restarts) && service.restarts >= 0,
      'Неверное состояние учебной службы.');
    services[key] = {label:service.label,status:service.status,restarts:service.restarts};
  }
  ensure(Object.keys(services).length === Object.keys(seed.services || {}).length,'Не хватает учебной службы.');
  return {cwd:raw.cwd,shell:raw.shell,db:raw.db,fs,env,installed,processes,services};
}

function readDraft(raw, lesson, mode) {
  if (raw.fingerprint !== fingerprint(lesson,mode)) return null;
  const current = lesson[mode].steps.find(step => step.id === raw.step);
  ensure(current && Array.isArray(raw.observed) && raw.observed.length <= 10 && new Set(raw.observed).size === raw.observed.length &&
    raw.observed.every(index => current.check.type === 'eachFact' && Number.isInteger(index) && index >= 0 && index < current.check.tests.length) &&
    typeof raw.assisted === 'boolean' && timestamp(raw.updated),'Неверный черновик урока «' + lesson.title + '».');
  return {fingerprint:raw.fingerprint,updated:raw.updated,step:raw.step,observed:raw.observed,
    assisted:raw.assisted,state:readState(raw.state,lesson[mode].seed)};
}

export function decode(input) {
  ensure(typeof input === 'string' && input.length <= MAX_IMPORT && new TextEncoder().encode(input).length <= MAX_IMPORT,'Файл прогресса слишком большой.');
  let data;
  try { data = JSON.parse(input); } catch { problem('Файл не является корректным JSON.'); }
  ensure(object(data) && data.version === SCHEMA,'Версия формата прогресса не поддерживается.');
  const progress = empty();
  let skipped = 0;
  if (data.last != null) {
    ensure(object(data.last) && bounded(data.last.id,100) && modes.includes(data.last.mode) && timestamp(data.last.updated),
      'Неверная ссылка на последний урок.');
    if (lessonById.has(data.last.id)) progress.last = {id:data.last.id,mode:data.last.mode,updated:data.last.updated};
  }
  for (const [id,value] of entries(data.records,128,'уроки')) {
    const lesson = lessonById.get(id);
    if (!lesson) { skipped++; continue; }
    ensure(object(value) && ['Не начат','В процессе','Пройден'].includes(value.status) &&
      typeof value.independent === 'boolean' && (value.status === 'Пройден' ? timestamp(value.completed) && object(value.repeat) :
        value.completed === null && value.repeat === null && !value.independent),
      'Неверная запись урока «' + lesson.title + '».');
    let repeat = null;
    if (value.repeat !== null) {
      const {stage,due,updated} = value.repeat;
      ensure(Number.isInteger(stage) && stage >= 0 && stage <= 3 && (stage === 3 ? due === null : day(due)) &&
        timestamp(updated),'Неверный срок повторения урока «' + lesson.title + '».');
      repeat = {stage,due,updated};
    }
    const drafts = {}, cleared = {};
    for (const [mode,when] of entries(value.cleared,2,'отметки сброса')) {
      ensure(modes.includes(mode) && timestamp(when),'Неверная дата сброса черновика.');
      cleared[mode] = when;
    }
    for (const [mode,raw] of entries(value.drafts,2,'черновики')) {
      ensure(modes.includes(mode) && object(raw),'Неверный вид черновика.');
      const draft = readDraft(raw,lesson,mode);
      if (draft && (!cleared[mode] || draft.updated > cleared[mode])) drafts[mode] = draft;
      else if (!draft) skipped++;
    }
    progress.records[id] = {status:value.status,independent:value.independent,completed:value.completed,repeat,drafts,cleared};
  }
  return {progress,skipped};
}

const recent = (a,b) => !a ? b : !b || a.updated >= b.updated ? a : b;
const blank = () => ({status:'Не начат',independent:false,completed:null,repeat:null,drafts:{},cleared:{}});
const latest = (a,b) => !b || (a && a > b) ? a : b;

export function merge(a,b) {
  const out = empty();
  out.last = recent(a.last,b.last);
  for (const id of new Set([...Object.keys(a.records),...Object.keys(b.records)])) {
    const left = a.records[id] || blank(), right = b.records[id] || blank();
    const entry = blank();
    entry.completed = latest(left.completed,right.completed);
    entry.independent = left.independent || right.independent;
    entry.repeat = left.repeat && right.repeat && left.repeat.stage !== right.repeat.stage ?
      (left.repeat.stage > right.repeat.stage ? left.repeat : right.repeat) : recent(left.repeat,right.repeat);
    for (const mode of modes) {
      const cleared = latest(left.cleared[mode],right.cleared[mode]);
      if (cleared) entry.cleared[mode] = cleared;
      const draft = recent(left.drafts[mode],right.drafts[mode]);
      if (draft && (!cleared || draft.updated > cleared)) entry.drafts[mode] = draft;
    }
    entry.status = entry.completed ? 'Пройден' : (left.status === 'В процессе' || right.status === 'В процессе' || entry.drafts.train) ?
      'В процессе' : 'Не начат';
    out.records[id] = entry;
  }
  return out;
}

export const statusOf = (progress,id) => progress.records[id]?.status || 'Не начат';
export const completedCount = progress => lessons.filter(lesson => statusOf(progress,lesson.id) === 'Пройден').length;
export const continueLesson = progress => {
  const incomplete = lessons.filter(lesson => statusOf(progress,lesson.id) !== 'Пройден');
  const mostRecent = incomplete.reduce((latest,lesson) => {
    const when = progress.records[lesson.id]?.drafts.train?.updated;
    return when && (!latest || when > latest.when) ? {lesson,when} : latest;
  },null);
  return mostRecent?.lesson || incomplete[0];
};
export const dueLessons = (progress,today = localDay()) => lessons.filter(lesson => {
  const due = progress.records[lesson.id]?.repeat?.due;
  return due && due <= today;
});

export function saveDraft(progress,id,mode,draft,now) {
  const entry = progress.records[id] ||= blank();
  const updated = !entry.cleared[mode] || now > entry.cleared[mode] ? now :
    new Date(Date.parse(entry.cleared[mode]) + 1).toISOString();
  if (!entry.completed && mode === 'train') entry.status = 'В процессе';
  entry.drafts[mode] = structuredClone({...draft,updated});
  progress.last = {id,mode,updated};
}

export function complete(progress,id,mode,assisted,now = new Date()) {
  const entry = progress.records[id] ||= blank();
  const timestamp = now.toISOString();
  const updated = latest(timestamp,entry.drafts[mode]?.updated);
  entry.completed = latest(entry.completed,updated);
  entry.status = 'Пройден';
  entry.independent ||= !assisted;
  entry.cleared[mode] = latest(entry.cleared[mode],updated);
  delete entry.drafts[mode];
  progress.last = {id,mode,updated};
  const stage = entry.repeat?.stage || 0;
  if (!entry.repeat || (mode === 'review' && stage < 3)) {
    const next = mode === 'review' && !assisted ? stage+1 : stage;
    entry.repeat = {stage:next,due:next === 3 ? null : localDay(now, !assisted && mode === 'review' ? [1,3,7][next] : 1),updated};
  }
}

export function makeStore(storage, locks = globalThis.navigator?.locks) {
  let data = empty(), writable = true, generation = 0, corrupt = false;
  let latestReset = null;
  function getStored() {
    const raw = storage.getItem(KEY);
    if (raw == null) return empty();
    try { return decode(raw).progress; }
    catch { corrupt = true; return empty(); }
  }
  try { data = getStored(); }
  catch { writable = false; }
  const run = callback => locks?.request ? locks.request(KEY,callback) : Promise.resolve().then(callback);
  return {
    get data() { return data; },
    get writable() { return writable; },
    get corrupt() { return corrupt; },
    change(callback) {
      const era = generation, snapshot = structuredClone(data);
      callback(snapshot);
      data = snapshot;
      return run(() => {
        if (era !== generation) return;
        try {
          const merged = merge(data,getStored());
          storage.setItem(KEY,JSON.stringify(merged));
          data = merged; writable = true; corrupt = false;
        } catch { writable = false; }
      });
    },
    receive(raw) {
      if (corrupt && raw === null) corrupt = false;
      if (raw === null) {
        if (latestReset !== null) return;
        generation++;
        data = empty();
        return;
      }
      try {
        const incoming = decode(raw).progress;
        // Ignore queued notifications that predate a local reset.
        if (latestReset !== null && (!incoming.last || incoming.last.updated <= latestReset)) return;
        data = merge(data,incoming);
      } catch { corrupt = true; }
    },
    reset() {
      generation++;
      latestReset = new Date().toISOString();
      data = empty();
      return run(() => {
        try { storage.removeItem(KEY); writable = true; corrupt = false; }
        catch { writable = false; }
      });
    }
  };
}
