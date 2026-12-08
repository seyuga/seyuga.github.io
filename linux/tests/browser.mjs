import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {KEY} from '../progress.mjs';

const modulePath = process.env.PLAYWRIGHT_MODULE;
const {chromium} = await import(modulePath ? pathToFileURL(modulePath).href : 'playwright');
const url = new URL(process.env.TRAINER_URL || 'http://127.0.0.1:48731/linux/');
const browser = await chromium.launch();
const errors = [];

async function profile(options={}) {
  const context = await browser.newContext({acceptDownloads:true,...options});
  context.on('page',page=>{
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',message=>{ if (message.type()==='error') errors.push(message.text()); });
    page.on('response',response=>{ if (response.status()>=400) errors.push(response.status()+' '+response.url()); });
    page.on('requestfailed',request=>errors.push(request.url()+' '+request.failure()?.errorText));
  });
  return context;
}
const route = hash => new URL(hash,url).href;
const go = (page, hash = '#course') => page.goto(route(hash),{waitUntil:'networkidle'});
const commandField = page => page.getByRole('textbox',{name:'Команда терминала'});
const stepHeading = page => page.locator('#step-heading');
const storage = page => page.evaluate(key=>JSON.parse(localStorage.getItem(key)),KEY);
const waitRecord = (page,id,field,value,mode='train') =>
  page.waitForFunction(({key,id,field,value,mode})=>{
    const record = JSON.parse(localStorage.getItem(key) || '{}').records?.[id];
    return (field==='step' ? record?.drafts?.[mode]?.step : record?.[field]) === value;
  },{key:KEY,id,field,value,mode});

async function cmd(page,line,byButton=false) {
  const field=commandField(page);
  await field.fill(line);
  if (byButton) await page.getByRole('button',{name:'Выполнить',exact:true}).click();
  else await field.press('Enter');
}
async function answer(page,value) {
  await page.getByLabel('Твой ответ').fill(value);
  await page.getByRole('button',{name:'Проверить',exact:true}).click();
}
async function expectStep(page,text) {
  await page.locator('#step-heading').filter({hasText:text}).waitFor();
}
async function exportFile(page) {
  const download = page.waitForEvent('download');
  await page.getByRole('button',{name:'Скачать прогресс'}).click();
  const file = await download;
  assert.match(file.suggestedFilename(),/^linux-progress-\d{4}-\d\d-\d\d\.json$/);
  return readFile(await file.path());
}
async function importFile(page,content,expected) {
  await page.locator('#import-file').setInputFiles({name:'linux-progress.json',mimeType:'application/json',buffer:Buffer.from(content)});
  await page.locator('#storage-status').filter({hasText:expected}).waitFor();
}
async function noOverflow(page,width) {
  assert.deepEqual(await page.evaluate(()=>[innerWidth,document.documentElement.scrollWidth]),[width,width]);
}

try {
  const desktop=await profile({viewport:{width:1440,height:900}});
  let page=await desktop.newPage();
  await go(page);
  await page.keyboard.press('Tab');
  assert.equal(await page.locator(':focus').innerText(),'Перейти к содержанию');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator(':focus').getAttribute('id'),'main');
  assert.equal(await page.locator('.topic').count(),8);
  await page.getByRole('link',{name:'Начать тренировку'}).click();
  await expectStep(page,'Выведи полный путь');
  await noOverflow(page,1440);
  const [task,term]=await Promise.all([page.locator('.current-step').boundingBox(),page.locator('.terminal').boundingBox()]);
  assert.ok(term.x>=task.x+task.width && term.y===task.y);
  await cmd(page,'pwd');
  await expectStep(page,'имя последней папки');
  await waitRecord(page,'terminal-pwd','step','name');
  await page.reload({waitUntil:'networkidle'});
  await expectStep(page,'имя последней папки');
  assert.match(await page.locator('#terminal-output').innerText(),/восстановлено/);
  await cmd(page,'pwd');
  await commandField(page).press('ArrowUp');
  assert.equal(await commandField(page).inputValue(),'pwd');
  await commandField(page).press('ArrowDown');
  assert.equal(await commandField(page).inputValue(),'');
  await answer(page,'Документы');
  await expectStep(page,'Урок пройден');
  await waitRecord(page,'terminal-pwd','status','Пройден');
  assert.equal((await storage(page)).records['terminal-pwd'].independent,true);
  await page.close();
  page=await desktop.newPage();
  await go(page);
  assert.match(await page.locator('.hero').innerText(),/Пройдено 1 из 32/);
  assert.match(await page.getByRole('link',{name:'Продолжить'}).getAttribute('href'),/terminal-cd$/);

  await go(page,'#lesson/files-copy');
  await expectStep(page,'Сделай копию');
  await page.getByRole('button',{name:'Показать решение'}).click();
  await expectStep(page,'Сделай копию');
  assert.match(await page.locator('#solution-content').innerText(),/cp отчёт.txt/);
  await cmd(page,'touch ~/Архив/отчёт.txt');
  assert.match(await page.locator('.feedback').first().innerText(),/отличается от условия/);
  await cmd(page,'cp ./отчёт.txt ../Архив/отчёт.txt');
  await expectStep(page,'Переименуй');
  await waitRecord(page,'files-copy','step','rename');
  await page.reload({waitUntil:'networkidle'});
  await expectStep(page,'Переименуй');
  await cmd(page,'cat ~/Архив/отчёт.txt');
  assert.match(await page.locator('#terminal-output').innerText(),/Проверено 12 заявок/);
  await cmd(page,'cd ../Архив');
  await waitRecord(page,'files-copy','step','rename');
  await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).records['files-copy'].drafts.train.state.cwd.endsWith('/Архив'),KEY);
  await page.reload({waitUntil:'networkidle'});
  assert.match(await page.locator('.terminal-form .prompt').innerText(),/Архив/);
  await page.getByRole('button',{name:'Подсказка',exact:true}).click();
  assert.match(await page.locator('#hint-content').innerText(),/mv/);
  await page.getByRole('button',{name:'Ещё подсказка'}).click();
  assert.equal(await page.locator('#hint-content p').count(),2);
  await page.getByRole('button',{name:'Начать задание заново'}).click();
  await expectStep(page,'Сделай копию');
  await cmd(page,'cat ../Архив/отчёт.txt');
  assert.match(await page.locator('#terminal-output').innerText(),/Нет такого пути/);
  assert.match(await page.locator('.terminal-form .prompt').innerText(),/Документы/);
  await cmd(page,'cp отчёт.txt ~/Архив');
  await cmd(page,'mv ~/Архив/отчёт.txt ~/Архив/отчёт-архив.txt');
  await cmd(page,'rm набросок.txt');
  await expectStep(page,'Урок пройден');
  await waitRecord(page,'files-copy','status','Пройден');
  assert.equal((await storage(page)).records['files-copy'].independent,true);
  assert.match(await page.locator('.lesson-end').innerText(),/копия получила новое имя/);
  await page.getByRole('button',{name:'Начать задание заново'}).click();
  await page.getByRole('button',{name:'Подсказка',exact:true}).click();
  await cmd(page,'cp отчёт.txt ~/Архив');
  await cmd(page,'mv ~/Архив/отчёт.txt ~/Архив/отчёт-архив.txt');
  await cmd(page,'rm набросок.txt');
  await expectStep(page,'Урок пройден');
  assert.equal((await storage(page)).records['files-copy'].independent,true);

  await page.getByRole('link',{name:'Попробовать вариант'}).click();
  await expectStep(page,'смета.txt');
  assert.match(await page.locator('.terminal-form .prompt').innerText(),/Записи/);
  await cmd(page,'cp смета.txt ~/Резерв');
  await cmd(page,'mv ~/Резерв/смета.txt ~/Резерв/смета-резерв.txt');
  await cmd(page,'rm старое.txt');
  await expectStep(page,'Повторение выполнено');
  await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).records['files-copy'].repeat.stage===1,KEY);
  await go(page,'#review');
  assert.match(await page.locator('main').innerText(),/Этап 2 из 3/);

  const tabs=await Promise.all([desktop.newPage(),desktop.newPage()]);
  await Promise.all([go(tabs[0],'#lesson/files-create'),go(tabs[1],'#lesson/terminal-hidden')]);
  await Promise.all([cmd(tabs[0],'mkdir "Мои планы"'),cmd(tabs[1],'ls -la')]);
  await Promise.all([cmd(tabs[0],'touch "Мои планы/план на неделю.txt"'),answer(tabs[1],'.параметры')]);
  await Promise.all(tabs.map(tab=>expectStep(tab,'Урок пройден')));
  await waitRecord(tabs[0],'terminal-hidden','status','Пройден');
  await waitRecord(tabs[1],'files-create','status','Пройден');
  await Promise.all(tabs.map(tab=>tab.close()));

  await go(page,'#lesson/terminal-cd');
  await cmd(page,'cd ..');
  await waitRecord(page,'terminal-cd','step','target');
  const file=await exportFile(page);
  const data=JSON.parse(file);
  assert.equal(data.records['terminal-cd'].drafts.train.state.cwd,'/home/student/Учёба');
  assert.doesNotMatch(file.toString(),/набросок|history/);
  const clean=await profile({viewport:{width:360,height:800},isMobile:true,hasTouch:true});
  const mobile=await clean.newPage();
  await go(mobile);
  assert.match(await mobile.locator('.hero').innerText(),/Пройдено 0 из 32/);
  await noOverflow(mobile,360);
  await importFile(mobile,file,'Прогресс объединён');
  assert.match(await mobile.locator('.hero').innerText(),/Пройдено 4 из 32/);
  await mobile.getByRole('link',{name:'Продолжить'}).click();
  await expectStep(mobile,'Зайди');
  await noOverflow(mobile,360);
  const [mobileTask,mobileTerm]=await Promise.all([mobile.locator('.current-step').boundingBox(),mobile.locator('.terminal').boundingBox()]);
  assert.ok(mobileTerm.y>=mobileTask.y+mobileTask.height);
  assert.equal(await commandField(mobile).getAttribute('autocapitalize'),'off');
  assert.equal(await commandField(mobile).getAttribute('autocorrect'),'off');
  await cmd(mobile,'cd Готовое',true);
  await cmd(mobile,'pwd',true);
  await expectStep(mobile,'Урок пройден');

  const second=await profile();
  const other=await second.newPage();
  await go(other,'#lesson/terminal-cd');
  await cmd(other,'cd ..');
  await cmd(other,'cd Готовое');
  await cmd(other,'pwd');
  await waitRecord(other,'terminal-cd','status','Пройден');
  await go(other);
  await importFile(other,file,'Прогресс объединён');
  assert.match(await other.locator('.hero').innerText(),/Пройдено 5 из 32/);
  assert.equal((await storage(other)).records['terminal-cd'].drafts.train,undefined);
  await importFile(other,'{wrong','Текущий прогресс сохранён');
  assert.match(await other.locator('.hero').innerText(),/Пройдено 5 из 32/);
  await other.evaluate(()=>localStorage.setItem('other-app-test','yes'));
  await other.getByRole('button',{name:'Сбросить',exact:true}).click();
  await other.keyboard.press('Escape');
  assert.match(await other.locator('.hero').innerText(),/Пройдено 5 из 32/);
  await other.getByRole('button',{name:'Сбросить',exact:true}).click();
  await other.getByRole('button',{name:'Сбросить прогресс',exact:true}).click();
  await other.locator('.hero').filter({hasText:'Пройдено 0 из 32'}).waitFor();
  assert.equal(await other.evaluate(()=>localStorage.getItem('other-app-test')),'yes');

  await go(mobile,'#cheatsheet');
  await mobile.getByRole('searchbox').fill('найти большой файл');
  await mobile.getByRole('heading',{name:'find -size'}).waitFor();
  await noOverflow(mobile,360);
  await go(mobile,'#lesson/typo');
  await mobile.getByRole('link',{name:'К списку уроков'}).waitFor();

  const denied=await profile();
  await denied.addInitScript(()=>{
    Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Blocked','SecurityError');}});
  });
  const isolated=await denied.newPage();
  await go(isolated);
  await isolated.locator('#storage-status').filter({hasText:'Автосохранение недоступно'}).waitFor();
  await isolated.getByRole('link',{name:'Начать тренировку'}).click();
  await cmd(isolated,'pwd');
  await answer(isolated,'Документы');
  await expectStep(isolated,'Урок пройден');
  assert.equal(JSON.parse(await exportFile(isolated)).records['terminal-pwd'].status,'Пройден');
  assert.deepEqual(errors,[]);
  console.log('OK '+url.href+' · десктоп 1440, телефон 360, клавиатура, черновики, зачёты, две вкладки, повторение, JSON, сброс, недоступное хранилище, ссылки и консоль.');
} finally {
  await browser.close();
}
