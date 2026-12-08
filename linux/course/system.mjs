import {lesson, scenario, step, fact, fs, answer, all, hasItem} from './format.mjs';

const item = (repo, version, desc) => ({repo, version, desc});
const catalog = {
  bash:item('core','5.3.3-1','The GNU Bourne Again shell'),
  glibc:item('core','2.42-3','GNU C Library'),
  ripgrep:item('extra','15.1.0-1','Fast recursive text search'),
  tree:item('extra','2.2.1-1','Directory listing as a tree'),
  nano:item('core','8.7-1','Small text editor'),
  fd:item('extra','10.3.0-1','Simple file finder'),
  'linux-cachyos':item('cachyos','6.18.2-1','Учебный пакет ядра CachyOS')
};
const lookup = (name, query, found, context) => scenario(context, {catalog,installed:{[name]:catalog[name].version}},
  step('installed','Узнай, какая версия ' + name + ' установлена.',fact('query',{found:hasItem(name)}),
    'Для локальной базы есть режим Query. | Используй pacman -Q и имя.', 'pacman -Q ' + name),
  step('available','Найди ' + found + ' в списке доступных по запросу «' + query + '».',fact('search',{names:hasItem(found)}),
    'Нужна база репозиториев, а затем режим поиска. | Сочетание -Ss ищет совпадения.', 'pacman -Ss ' + query),
  step('meaning','Какой из двух пакетов уже установлен? Впиши имя.',answer(name),
    'Смотри на результат локального запроса. | Поиск в базе репозиториев лишь показывает доступность.',{answer:name}));
const upgrade = (installed, name, context) => scenario(context, {catalog,installed},
  step('before','Проверь текущую версию ' + name + '.',fact('query',{found:hasItem(name)}),
    'Сначала зафиксируй версию из локальной базы. | Используй режим -Q.', 'pacman -Q '+name),
  step('upgrade','Обнови всю учебную систему одной операцией.',all(
    {type:'db'},...Object.keys(installed).map(name=>({type:'package',name,version:catalog[name].version}))),
    'Обновление должно затронуть установленные пакеты вместе с базой. | Для изменения нужен sudo и сочетание -Syu.', 'sudo pacman -Syu'),
  step('after','Снова проверь установленную версию ' + name + '.',fact('query',{found:hasItem(name)}),
    'Повтори локальный запрос и сравни две версии. | Используй ту же команду pacman -Q.', 'pacman -Q '+name),
  step('reason','Что рискует нарушить выборочное обновление после синхронизации базы: «зависимости» или «имена файлов»?',
    answer('зависимости'),'Версия новой программы должна подходить к установленным библиотекам. | Впиши слово «зависимости».',{answer:'зависимости'}));
const install = (name, description, context) => scenario(context,{catalog,installed:{bash:catalog.bash.version}},
  step('search','Найди доступный пакет ' + name + '.',fact('search',{names:hasItem(name)}),
    'Ищи в настроенных репозиториях, то есть источниках пакетов. | pacman -Ss принимает слово или имя пакета.', 'pacman -Ss '+name),
  step('install','Установи ' + name + ' (' + description + '). Учебная база уже актуальна.',{type:'package',name,version:catalog[name].version},
    'Режим -S устанавливает доступный пакет. | Поставь sudo перед pacman -S и укажи имя пакета.', 'sudo pacman -S '+name),
  step('verify','Подтверди установку запросом локальной базы.',fact('query',{found:hasItem(name)}),
    'Теперь нужен список установленных пакетов. | Используй -Q и имя пакета.', 'pacman -Q '+name));
const sources = (name, source, dependency, known) => {
  const cards = 'A  extra/tree             пакет из официального репозитория Arch\n' +
    'B  cachyos/linux-cachyos  пакет из репозитория CachyOS\n' +
    'C  aur/' + name + '        рецепт от сообщества AUR\n' +
    'D  flathub/org.gimp.GIMP  приложение Flatpak из внешнего источника\n';
  const recipe = 'pkgname=' + name + '\npkgver=1.0\npkgrel=1\narch=(any)\n' +
    "depends=('" + dependency + "')\nsource=('" + source + "')\n" +
    "sha256sums=('4bf5122f344554c53bde2ebb8cd2b7e3d1600ad631c385a5d7cce23c7785459a')\n" +
    'package() {\n  install -Dm644 "$srcdir/' + (source.split('/').at(-1)) + '" "$pkgdir/usr/share/doc/' + name + '/README.txt"\n}\n';
  return scenario('Перед тобой четыре учебные карточки. Разбери их происхождение и прочитай рецепт до любой сборки. Адрес в рецепте вымышленный.',
    {files:{'~/карточки.txt':cards,'~/PKGBUILD':recipe}},
    step('cards','Прочитай карточки источников в карточки.txt.',fact('cat',{paths:hasItem('/home/student/карточки.txt')}),
      'Файл короткий, просмотри его целиком. | Используй cat карточки.txt.', 'cat карточки.txt'),
    step('archive','Какая карточка относится к официальному репозиторию Arch? Впиши букву.',answer('A','А'),
      'В строке указано имя репозитория и имя пакета. | Найди префикс extra/.',{answer:'A'}),
    step('cachyos','Какая карточка относится к репозиторию CachyOS? Впиши букву.',answer('B','В','Б'),
      'CachyOS добавляет свои источники к репозиториям Arch. | Найди префикс cachyos/.',{answer:'B'}),
    step('source','Впиши букву карточки с ' + known.description + '.',answer(known.letter), 'Подсмотри в выводе cat происхождение каждой карточки. | Буква указана в первом столбце.',{answer:known.letter}),
    step('recipe','Прочитай учебный PKGBUILD как текст.',fact('cat',{paths:hasItem('/home/student/PKGBUILD')}),
      'Рецепт — текст Bash, его можно открыть без запуска. | Выведи cat PKGBUILD.', 'cat PKGBUILD'),
    step('dependency','Какой пакет указан в depends? Впиши только имя.',answer(dependency),
      'depends перечисляет требуемые пакеты. | Сними кавычки и скобки.',{answer:dependency}),
    step('download','Какой URL указан в source? Скопируй его из текста.',answer(source),
      'source перечисляет скачиваемые файлы. | Выбери только URL без кавычек и скобок.',{answer:source}));
};

export const packages = [
  lesson('packages-query','Найти установленный и доступный пакет',
    'Ты различил установленный пакет и пакет, доступный в репозитории.',
    'Пакет содержит программу или другой компонент. pacman управляет пакетами. -Q (Query) читает локальную базу. -S (Sync) работает с доступными пакетами, а -s добавляет поиск по имени и описанию. Запросы читают базы и ничего не устанавливают.',
    {command:'pacman -Q bash\npacman -Ss "text editor"',output:'bash 5.3.3-1\ncore/nano 8.7-1',note:'Первая строка показывает локальную версию. Во второй показан доступный пакет из репозитория core.'},
    'Так ты проверишь, что уже есть на компьютере и что можно установить.',
    lookup('nano','recursive','ripgrep','Редактор уже есть. Проверь его версию и найди инструмент поиска по папкам.'),
    lookup('bash','finder','fd','Проверь оболочку и найди утилиту для поиска файлов.')),
  lesson('packages-upgrade','Обновить систему целиком',
    'Учебная база и установленные пакеты обновились вместе. Ты проверил новую версию.',
    'Arch и CachyOS обновляют установленные пакеты вместе. В -Syu флаг -S включает работу с репозиториями, -y синхронизирует базы, -u обновляет все установленные пакеты. После обновления только базы отдельный новый пакет может ожидать более новую версию библиотеки, чем есть на диске. sudo повышает права для изменения системы.',
    {command:'sudo pacman -Syu',output:':: Синхронизированы базы пакетов\n:: Полное обновление выполнено',note:'Учебный вывод сокращён. В реальной системе прочитай список и запросы pacman. Сначала проверь актуальные уведомления дистрибутива.'},
    'Полное обновление сохраняет согласованность версий зависимостей.',
    upgrade({bash:'5.3.2-1',glibc:'2.42-2'},'bash','В учебной системе установлены старые версии оболочки и библиотеки. Обнови обе.'),
    upgrade({nano:'8.6-1','linux-cachyos':'6.18.1-1'},'linux-cachyos','Есть новые версии ядра и редактора. Проверь ядро в базе до и после обновления.'),{minutes:8}),
  lesson('packages-install','Установить пакет и проверить результат',
    'Новый пакет появился в локальной базе установленных.',
    'pacman -S устанавливает пакет из настроенной базы, sudo выдаёт право внести изменения. Зависимости — пакеты, нужные программе для работы. Когда базы устарели и ты собираешься их синхронизировать, используй полное обновление и установку в одной операции: sudo pacman -Syu ИМЯ.',
    {command:'pacman -Ss tree\nsudo pacman -S tree\npacman -Q tree',output:'extra/tree 2.2.1-1\nустановлен tree 2.2.1-1\ntree 2.2.1-1',note:'-Ss ищет, -S устанавливает, -Q подтверждает, что пакет теперь в локальной базе. Пример предполагает актуальную базу.'},
    'После установки можно подтвердить её даже до запуска программы.',
    install('ripgrep','поиск по тексту','Для проекта понадобился быстрый поиск по тексту.'),
    install('fd','поиск файлов','Для сортировки каталога нужна утилита поиска имён файлов.')),
  lesson('packages-sources','Разобрать источник пакета и PKGBUILD',
    'Ты разобрал источники пакетов и нашёл зависимость и адрес загрузки в PKGBUILD.',
    'Официальные репозитории Arch и дополнительные репозитории CachyOS распространяют готовые пакеты для pacman. AUR хранит пользовательские рецепты сборки, которым нужна проверка. Flatpak — отдельный формат и менеджер, Flathub — один из его источников. В PKGBUILD проверь source (адреса), depends (зависимости), sha256sums (контрольные суммы) и команды функций. install -D создаёт необходимые каталоги, -m644 назначает права 644 в учебном рецепте.',
    {command:'cat PKGBUILD',output:"depends=('bash')\nsource=('https://example.org/readme.txt')",note:'Это фрагмент другого рецепта. bash — зависимость, readme.txt — исходный файл. Функция package описывает, что окажется в пакете.'},
    'Зная источник, ты найдёшь правильную документацию и сможешь оценить, какой код будет выполнен.',
    sources('lab-notes','https://example.org/lab-notes.txt','bash',{description:'пользовательским рецептом AUR',letter:'C'}),
    sources('lab-poster','https://example.org/lab-poster.txt','glibc',{description:'приложением Flatpak',letter:'D'}),{minutes:10})
];

const unit = (scope, name) => scope + ':' + name + '.service';
const service = (label,status) => ({label,status,restarts:0});
const event = (scope,name,message,boot=0) => ({scope,unit:name+'.service',message,boot,date:boot ? 'ноя 27 20:03:00' : 'ноя 28 18:31:00'});
const status = (name, label, state, context,sameName = false) => {
  const services = {[unit('system',name)]:service(label,state)};
  if (sameName) services[unit('user',name)] = service('Пользовательская одноимённая служба','active');
  return scenario(context,{services},
    step('status','Открой состояние системной службы ' + name + '.',fact('service',{key:unit('system',name),status:state}),
      'Состояние менеджера служб читается через systemctl. | Используй systemctl status и имя.', 'systemctl status '+name),
    step('answer','Какое слово указано после Active:? Введи только первое слово.',answer(state),
      'В выводе начни со строки Active. | Там может быть active, inactive или failed.',{answer:state}));
};
const scoped = (systemName,userName,context) => scenario(context,{services:{
  [unit('system',systemName)]:service('Системная задача','active'),
  [unit('user',userName)]:service('Задача профиля','active')}},
  step('system','Проверь системную службу ' + systemName + '.',fact('service',{key:unit('system',systemName)}),
    'Без флага области systemctl обращается к системному менеджеру. | Используй systemctl status и имя.', 'systemctl status '+systemName),
  step('user','Проверь службу профиля ' + userName + '.',fact('service',{key:unit('user',userName)}),
    'Нужен менеджер текущего пользователя. | Добавь --user к systemctl перед status.', 'systemctl --user status '+userName));
const logs = (name, other, failure, old, context) => scenario(context,
  {journal:[event('system',name,old,-1),event('system',other,'configuration loaded'),event('system',name,'starting job'),event('system',name,failure)]},
  step('filter','Покажи журнал ' + name + ' только с текущей загрузки.',fact('journal',{name:name+'.service',scope:'system',boot:true,messages:hasItem(failure)}),
    'Ограничь источник и период. | journalctl -b берёт текущую загрузку, -u выбирает службу.', 'journalctl -b -u '+name),
  step('reason','Какой текст идёт после имени службы в строке с причиной? Впиши сообщение.',answer(failure),
    'Первая строка сообщает о запуске, вторая о причине сбоя. | Возьми часть после двоеточия за именем службы.',{answer:failure}));
export function repair({name,scope='system',config,bad,good,failure,context,lab=false,mode}) {
  const key = unit(scope,name), action = scope === 'system' ? 'sudo ' : '', prefix = scope === 'user' ? '--user ' : '';
  const wrong = mode ? {text:good,mode:bad} : bad + '\n';
  const data = {files:{[config]:wrong},
    services:{[key]:service('Учебное приложение','failed')},
    journal:[event(scope,name,'obsolete log entry',-1),event(scope,'other-lab','started'),event(scope,name,failure)],
    rules:{[key]:{path:config,...(mode ? {mode} : {text:good})}}};
  const change = mode ? 'chmod u+x ' + config : 'echo "' + good + '" > ' + config;
  const wanted = fs(config, {entry:'file',text:mode ? good : good+'\n',...(mode ? {mode} : {})});
  const checkConfig = fact('cat',{paths:hasItem(config)});
  return scenario(context, data,
    step('status','Проверь состояние службы ' + name + '.',fact('service',{key,status:'failed'}),
      'Для начала определи состояние нужной службы. | Введи systemctl ' + prefix + 'status ' + name + '.', 'systemctl '+prefix+'status '+name),
    step('journal','Найди строку сбоя в журнале этой службы за текущую загрузку.',
      fact('journal',{scope,name:name+'.service',boot:true,messages:hasItem(failure)}),
      'Выбери область, службу и текущую загрузку. | У journalctl используй ' + prefix + '-b -u и имя службы.', 'journalctl '+prefix+'-b -u '+name),
    ...(lab ? [] : [step('inspect','Прочитай учебный файл ' + config + '.',checkConfig,
      'Сверь сообщение с файлом, который упоминается в журнале. | cat с полным путём покажет содержимое.', 'cat '+config)]),
    step('fix',mode ? 'Дай владельцу файла право выполнения. Сохрани остальное.' :
      lab ? 'Внеси одно минимальное исправление в файл, указанный в журнале.' : 'Установи в ' + config + ' значение «' + good + '» одной строкой.',wanted,
      mode ? 'Сообщение о выполнении указывает на права скрипта. | Вызови chmod u+x с путём из журнала.' :
      'Разбери, какой путь и какое значение ожидает служба. | Запиши ожидаемую строку через echo и >.',
      change),
    step('restart','Перезапусти службу после исправления.',all(wanted,{type:'service',key,status:'active',restarts:1}),
      'Служба прочитает исправление при следующем запуске. | Используй ' + action + 'systemctl ' + prefix + 'restart ' + name + '.', action+'systemctl '+prefix+'restart '+name),
    step('verify','Подтверди, что служба снова активна.',all(wanted,fact('service',{key,status:'active'})),
      'Успех команды перезапуска стоит подтвердить отдельной проверкой. | Используй systemctl ' + prefix + 'is-active ' + name + '.', 'systemctl '+prefix+'is-active '+name));
}
export const services = [
  lesson('services-status','Прочитать состояние службы',
    'Ты нашёл текущее состояние службы в строке Active.',
    'Служба — программа или задача, которой управляет systemd. systemctl status показывает загрузку определения и фактическое состояние. Active: active (running) означает, что процесс работает, inactive (dead) — что он остановлен, failed — что запуск или выполнение закончились ошибкой.',
    {command:'systemctl status lab-example',output:'● lab-example.service\n     Loaded: loaded\n     Active: inactive (dead)',note:'Loaded подтверждает, что определение известно менеджеру. Состояние процесса видно по Active.'},
    'Это первый быстрый способ проверить, жива ли фоновая часть приложения.',
    status('backup-lab','Резервное копирование','failed','Проверь фоновую задачу резервирования после неудачной ночной копии.'),
    status('print-lab','Очередь печати','inactive','Проверь системную очередь печати перед отправкой документа.',true),{practice:'Состояние службы можно безопасно прочитать через systemctl status ИМЯ, если знаешь её имя.'}),
  lesson('services-scope','Выбрать область службы',
    'Ты проверил системную службу и службу профиля в их областях.',
    'У systemd есть системный менеджер и отдельные менеджеры пользователей. Обычный systemctl обращается к системным службам. --user выбирает менеджер текущего пользователя, например для службы рабочего стола. Для чтения состояния повышение прав обычно не нужно.',
    {command:'systemctl --user status pipewire',output:'● pipewire.service\n     Active: active (running)',note:'--user выбирает сеанс текущего пользователя. На компьютере имя зависит от установленных компонентов.'},
    'Неверная область иногда выглядит как отсутствующая служба.',
    scoped('network-lab','music-lab','Сеть работает на уровне компьютера. Музыкальный помощник работает только в твоём профиле. Проверь обе службы.'),
    scoped('timer-lab','wallpaper-lab','Сверь состояние общего таймера и меняющего обои помощника профиля.')),
  lesson('services-journal','Отфильтровать журнал по сбою',
    'Ты нашёл причину сбоя в журнале нужной службы за текущую загрузку.',
    'Журнал systemd хранит сообщения о работе приложений и служб. journalctl читает этот журнал. -u задаёт unit (модуль службы), -b ограничивает вывод текущей загрузкой, --no-pager печатает прямо в терминал. У пользовательского журнала есть --user.',
    {command:'journalctl -b -u example-lab --no-pager',output:'ноя 28 18:31:00 host example-lab.service: input directory missing',note:'-b убирает прошлые загрузки, -u выбирает службу, --no-pager отключает пролистыватель.'},
    'Фильтры убирают старые записи и сообщения соседних служб.',
    logs('sync-lab','print-lab','destination missing','network unavailable','Синхронизация остановилась после загрузки. Отдели свежую ошибку от вчерашней.'),
    logs('upload-lab','index-lab','input file missing','timeout waiting for internet','После включения не работает отправка файла. Нужна причина из текущего запуска.')),
  lesson('services-repair','Исправить причину и проверить службу',
    'После одного исправления и перезапуска проверка показала active.',
    'Сначала прочитай состояние и свежий журнал. Сверь жалобу программы с файлом, внеси одно изменение, затем запроси restart и проверь is-active. Системному перезапуску обычно нужны права администратора. Здесь они виртуальные.',
    {command:'echo "enabled=yes" > /home/student/print.conf\nsudo systemctl restart print-lab\nsystemctl is-active print-lab',output:'active',note:'Первое действие меняет учебную настройку. Последняя команда проверяет службу после перезапуска.'},
    'Проверка после изменения показывает, сработала ли твоя гипотеза.',
    repair({name:'index-lab',config:'/home/student/index.conf',bad:'folder=',good:'folder=Документы',
      failure:'index.conf needs folder=Документы',context:'Поиск по документам перестал обновлять результаты. Найди причину и восстанови индексацию.'}),
    repair({name:'notify-lab',scope:'user',config:'/home/student/notify.conf',bad:'channel=',good:'channel=desktop',
      failure:'notify.conf needs channel=desktop',context:'В твоём профиле пропали уведомления. Верни канал отправки.'}),{minutes:10})
];
