import test from 'node:test';
import assert from 'node:assert/strict';
import {lessons, modules, lessonById} from '../course/index.mjs';
import {REPORT} from '../course/fundamentals.mjs';
import {advance, evaluate, start} from '../exercise.mjs';
import {execute, initial, pathOf} from '../terminal.mjs';

test('32 stable lessons, eight modules and one changed review per lesson', () => {
  assert.equal(modules.length,8);
  assert.ok(modules.every(module=>module.lessons.length===4 && module.sources.length));
  assert.equal(lessons.length,32);
  assert.equal(lessonById.size,32);
  for (const lesson of lessons) {
    assert.ok(lesson.outcome.length > 15);
    assert.notDeepEqual(lesson.train,lesson.review);
    for (const mode of ['train','review']) {
      const variant=lesson[mode];
      assert.ok(variant.context.length>15);
      assert.ok(variant.steps.length>=2);
      assert.equal(variant.steps.length,new Set(variant.steps.map(step=>step.id)).size);
      assert.ok(variant.steps.every(step=>step.task && step.solution.length && step.hints.length>=2));
    }
  }
});

for (const lesson of lessons) {
  for (const mode of ['train','review']) {
    test(lesson.id+' '+mode, () => {
      const draft=start(lesson,mode);
      for (const step of lesson[mode].steps) {
        assert.equal(evaluate(step.check,draft.state).ok,false,step.id+' was already satisfied before the step');
        assert.equal(draft.step,step.id);
        for (const entry of step.solution) {
          const input=typeof entry==='string' ? {command:entry} : {answer:entry.answer};
          const outcome=advance(lesson,mode,draft,input);
          if (outcome.result) assert.equal(outcome.result.error,undefined,String(entry));
          if (entry===step.solution.at(-1)) assert.ok(outcome.ok,step.id+' '+(outcome.why || ''));
        }
      }
      assert.equal(draft.step,null);
    });
  }
}

function session(id,mode='train') {
  const lesson=lessonById.get(id), draft=start(lesson,mode);
  return {lesson,draft,run: command=>advance(lesson,mode,draft,{command}), answer: answer=>advance(lesson,mode,draft,{answer})};
}

test('copy accepts equivalent paths and checks both files, then rename and remove',()=>{
  for (const command of [
    'cp отчёт.txt ~/Архив',
    'cp /home/student/Документы/отчёт.txt /home/student/Архив/',
    "cp './отчёт.txt' '../Архив/отчёт.txt'",
    'cp "$HOME/Документы/отчёт.txt" "$HOME/Архив/отчёт.txt"'
  ]) {
    const {run,draft}=session('files-copy');
    assert.equal(run(command).ok,true);
    assert.equal(draft.state.fs['/home/student/Документы/отчёт.txt'].text,REPORT);
    assert.equal(draft.state.fs['/home/student/Архив/отчёт.txt'].text,REPORT);
    assert.equal(run('mv ../Архив/отчёт.txt ../Архив/отчёт-архив.txt').ok,true);
    assert.equal(run('rm ./набросок.txt').done,true);
  }
  const {run}=session('files-copy');
  assert.match(run('cp пропал.txt ~/Архив').why,/pwd и ls/);
  assert.match(run('touch ../Архив/отчёт.txt').why,/отличается от условия/);
  assert.match(run('cp отчёт.txt /tmp').why,/отличается от условия/);
  assert.match(run('mv отчёт.txt ~/Архив').why,/Документы\/отчёт\.txt/);
  const other=session('files-copy');
  assert.match(other.run('cp отчёт.txt /tmp').why,/Архив\/отчёт\.txt/);
  const repeated=session('files-copy','review');
  assert.equal(repeated.run('cp ./смета.txt /home/student/Резерв/смета.txt').ok,true);
});

test('quoted and escaped names, strict unsupported flags and no shell execution',()=>{
  const {run}=session('files-create');
  assert.match(run('mkdir "Мои планы').why,/кавычки/);
  assert.equal(run("mkdir 'Мои планы'").ok,true);
  assert.equal(run('touch Мои\\ планы/план\\ на\\ неделю.txt').done,true);
  const state=initial();
  assert.match(execute(state,{},'rm -rf /').error,/Флаг/);
  assert.match(execute(state,{},'a'.repeat(601)).error,/длиннее/);
  assert.match(execute(state,{},'echo ok; touch nope').error,/операторов/);
  assert.match(execute(state,{},'echo $(id)').error,/подстановки/);
  assert.equal(execute(state,{},'printf secret').code,2);
  assert.equal(pathOf('../../../../../'),'/' );
});

test('file reading and search alternatives and errors',()=>{
  const reading=session('files-read');
  assert.equal(reading.run('cat /home/student/доставка.txt').ok,true);
  assert.equal(reading.run('head -n1 ~/доставка.txt').ok,false);
  assert.equal(reading.run('head -n2 ./доставка.txt').ok,true);
  assert.equal(reading.run('tail -n1 /home/student/доставка.txt').done,true);
  for (const [mode,cmd,name] of [
    ['train','find ./Документы -name "квит*.pdf" -type f','Проект'],
    ['review','find /home/student/Фото -type f -name "кадр.?ng"','Август']
  ]) {
    const x=session('files-find',mode);
    assert.match(x.run('find /missing -name nope').why,/Нет такого пути/);
    assert.equal(x.run('find . -name nope').ok,false);
    assert.equal(x.run(cmd).ok,true);
    assert.equal(x.answer('wrong').ok,false);
    assert.equal(x.answer(name).done,true);
  }
  const text=session('text-grep');
  assert.equal(text.run('grep ВАЖНО заявки.txt').ok,false);
  assert.equal(text.run('grep -inF важно /home/student/заявки.txt').ok,true);
  assert.equal(text.answer('2').done,true);
});

test('numbered output, pipelines and redirection respect the input and result',()=>{
  const x=session('text-pipe');
  assert.equal(x.run('grep -F ГОТОВО ~/доставка.txt').ok,true);
  assert.equal(x.run('cat доставка.txt | wc -l').ok,false);
  assert.equal(x.run('grep -i готово ./доставка.txt | wc -l').done,true);
  const y=session('text-redirect');
  assert.equal(y.run('grep -F оплачено ~/итоги.txt > ./выборка.txt').ok,true);
  assert.equal(y.run('echo "сверено вручную" > выборка.txt').ok,false);
  assert.equal(y.run('grep оплачено итоги.txt > выборка.txt').ok,false);
  assert.equal(y.run('echo "сверено вручную" >> ~/выборка.txt').done,true);
});

test('permissions are checked without changing the file; normal process stop preserves notes',()=>{
  const rights=session('rights-denied');
  assert.equal(rights.run('ls -l /etc/backup-lab.conf').ok,true);
  assert.match(rights.run('cat /etc/backup-lab.conf').why,/Permission denied/);
  assert.equal(rights.run('sudo cat /etc/backup-lab.conf').done,true);
  const processes=session('processes-pid');
  assert.equal(processes.run('ps aux').ok,true);
  assert.match(processes.run('kill -9 452').why,/Флаг/);
  assert.equal(processes.run('kill -TERM 452').ok,true);
  assert.equal(processes.run('ps -ef').done,true);
});

test('journal needs the correct scope, unit and boot and accepts flag alternatives',()=>{
  for (const [mode,unit,message] of [['train','sync-lab','destination missing'],['review','upload-lab','input file missing']]) {
    const x=session('services-journal',mode);
    assert.equal(x.run('journalctl -u '+unit).ok,false);
    assert.equal(x.run('journalctl --user -b -u '+unit).ok,false);
    assert.equal(x.run('journalctl -b -u other').ok,false);
    const correct=x.run('journalctl --no-pager --unit='+unit+'.service --boot');
    assert.equal(correct.ok,true);
    assert.match(correct.result.output,new RegExp(message));
    assert.doesNotMatch(correct.result.output,/ноя 27|configuration loaded/);
    assert.equal(x.answer(message).done,true);
  }
});

test('repair fails without the correct change and verifies the right manager',()=>{
  const x=session('diagnostics-final','review');
  assert.equal(x.run('systemctl status agenda-lab').ok,false);
  assert.equal(x.run('systemctl --user status agenda-lab.service').ok,true);
  assert.equal(x.run('journalctl --user --boot -u agenda-lab').ok,true);
  assert.equal(x.run('systemctl --user restart agenda-lab').result.code,1);
  assert.equal(x.run('chmod 744 ~/agenda.sh').ok,true);
  assert.equal(x.run('systemctl --user restart agenda-lab.service').ok,true);
  assert.equal(x.run('systemctl --user status agenda-lab').done,true);
});
