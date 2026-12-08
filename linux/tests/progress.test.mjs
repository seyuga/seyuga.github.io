import test from 'node:test';
import assert from 'node:assert/strict';
import {lessonById,lessons} from '../course/index.mjs';
import {advance,start} from '../exercise.mjs';
import {KEY, MAX_IMPORT, empty, decode, merge, complete, saveDraft, makeStore, continueLesson, localDay, dueLessons} from '../progress.mjs';

const january = date => new Date(2026,0,date,19,15);
const id = 'files-copy';
const specific = lessonById.get(id);
const storage = new Map();
const adapter = {
  getItem:key=>storage.get(key) ?? null,
  setItem:(key,value)=>storage.set(key,value),
  removeItem:key=>storage.delete(key)
};

test('review intervals count local calendar days and assistance preserves the stage',()=>{
  const progress=empty();
  complete(progress,id,'train',true,january(1));
  assert.equal(progress.records[id].repeat.due,'2026-01-02');
  assert.equal(progress.records[id].independent,false);
  assert.deepEqual(dueLessons(progress,'2026-01-01'),[]);
  assert.deepEqual(dueLessons(progress,'2026-01-02').map(x=>x.id),[id]);
  complete(progress,id,'review',true,january(2));
  assert.deepEqual([progress.records[id].repeat.stage,progress.records[id].repeat.due],[0,'2026-01-03']);
  complete(progress,id,'review',false,january(3));
  assert.deepEqual([progress.records[id].repeat.stage,progress.records[id].repeat.due],[1,'2026-01-06']);
  assert.equal(progress.records[id].independent,true);
  complete(progress,id,'review',false,january(6));
  assert.deepEqual([progress.records[id].repeat.stage,progress.records[id].repeat.due],[2,'2026-01-13']);
  complete(progress,id,'review',true,january(13));
  assert.deepEqual([progress.records[id].repeat.stage,progress.records[id].repeat.due],[2,'2026-01-14']);
  complete(progress,id,'review',false,january(14));
  assert.deepEqual([progress.records[id].repeat.stage,progress.records[id].repeat.due],[3,null]);
  complete(progress,id,'train',true,january(15));
  assert.equal(progress.records[id].independent,true);
  assert.equal(progress.records[id].repeat.due,null);
  assert.equal(localDay(new Date(2026,11,31,23,59),1),'2027-01-01');
});

test('JSON round trip, newer drafts, compatibility and import merge',()=>{
  const a=empty(),b=empty();
  const draft=start(specific,'train',january(2).toISOString());
  advance(specific,'train',draft,{command:'cp отчёт.txt ~/Архив'});
  saveDraft(a,id,'train',draft,january(2).toISOString());
  const older=start(specific,'train',january(1).toISOString());
  saveDraft(b,id,'train',older,january(1).toISOString());
  complete(a,'terminal-pwd','train',false,january(1));
  complete(b,'terminal-cd','train',true,january(1));
  complete(b,'terminal-pwd','train',true,january(1));
  complete(b,'terminal-pwd','review',false,january(2));
  complete(b,'terminal-pwd','review',false,january(5));
  complete(a,'terminal-pwd','review',true,january(10));
  const merged=merge(a,decode(JSON.stringify(b)).progress);
  assert.equal(merged.records[id].drafts.train.step,'rename');
  assert.equal(merged.records['terminal-pwd'].independent,true);
  assert.equal(merged.records['terminal-pwd'].repeat.stage,2);
  assert.equal(merged.records['terminal-cd'].status,'Пройден');
  const serialized=decode(JSON.stringify(merged));
  assert.deepEqual(serialized.progress,merged);
  const before=structuredClone(merged);
  const old=structuredClone(merged);
  old.records[id].drafts.train.fingerprint='previous-version';
  old.records[id].drafts.train.state={};
  old.records.future={unknown:true};
  const decoded=decode(JSON.stringify(old));
  assert.equal(decoded.skipped,2);
  assert.equal(decoded.progress.records[id].drafts.train,undefined);
  assert.equal(decoded.progress.records['terminal-cd'].status,'Пройден');
  const broken=structuredClone(merged);
  broken.records[id].drafts.train.state.fs['/home/student/Архив'].mode='999';
  assert.throws(()=>decode(JSON.stringify(broken)),/права/);
  assert.throws(()=>decode('{bad'),/корректным JSON/);
  assert.throws(()=>decode('{"version":99,"records":{}}'),/Версия/);
  assert.throws(()=>decode('x'.repeat(MAX_IMPORT+1)),/слишком большой/);
  assert.deepEqual(merged,before);
});

test('continue chooses the most recent open incomplete lesson; completion uses a durable clear marker',()=>{
  const progress=empty(),old=empty();
  saveDraft(progress,'terminal-cd','train',start(lessonById.get('terminal-cd'),'train'),january(2).toISOString());
  saveDraft(progress,id,'train',start(specific,'train'),january(3).toISOString());
  complete(progress,'terminal-pwd','train',false,january(4));
  assert.equal(continueLesson(progress).id,id);
  saveDraft(old,id,'train',start(specific,'train'),january(3).toISOString());
  complete(progress,id,'train',false,january(5));
  assert.equal(merge(progress,old).records[id].drafts.train,undefined);
  assert.equal(continueLesson(progress).id,'terminal-cd');
  for (const lesson of lessons) complete(progress,lesson.id,'train',true,january(6));
  assert.equal(continueLesson(progress),undefined);
});

test('tab writes merge completions and reset clears only the training key',async()=>{
  storage.clear();
  storage.set('some.other.app','safe');
  const first=makeStore(adapter,null),second=makeStore(adapter,null);
  await Promise.all([
    first.change(data=>complete(data,'terminal-pwd','train',true,january(1))),
    second.change(data=>complete(data,'terminal-cd','train',false,january(1)))
  ]);
  first.receive(storage.get(KEY));
  assert.equal(first.data.records['terminal-pwd'].status,'Пройден');
  assert.equal(first.data.records['terminal-cd'].independent,true);
  await first.reset();
  assert.equal(storage.has(KEY),false);
  assert.equal(storage.get('some.other.app'),'safe');
  second.receive(null);
  assert.deepEqual(second.data,empty());
});

test('unavailable storage keeps a session and an exportable record',async()=>{
  const denied=()=>{throw new Error('blocked');};
  const store=makeStore({getItem:denied,setItem:denied,removeItem:denied},null);
  assert.equal(store.writable,false);
  await store.change(data=>complete(data,id,'train',false,january(1)));
  assert.equal(store.writable,false);
  assert.equal(decode(JSON.stringify(store.data)).progress.records[id].status,'Пройден');
});
