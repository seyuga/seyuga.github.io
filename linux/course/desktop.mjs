import {lesson, scenario, step, fact, fs, answer, all, hasItem, sameItems} from './format.mjs';
import {repair} from './system.mjs';

const docs = (id, filename, title, page, issue) => scenario(
  'Нужно найти официальную инструкцию по теме «' + issue + '». Начни с определения дистрибутива.',
  {files:{'/etc/os-release':
    'NAME="CachyOS Linux"\nID=cachyos\nID_LIKE=arch\nPRETTY_NAME="CachyOS Linux"\nDOCUMENTATION_URL="https://wiki.cachyos.org/"\n',
    [filename]:'A  CachyOS Wiki — Post Install\n   https://wiki.cachyos.org/configuration/post_install_setup/\n' +
      'B  CachyOS Wiki — FAQ & Troubleshooting\n   https://wiki.cachyos.org/cachyos_basic/faq/\n' +
      'C  Arch Linux — News\n   https://archlinux.org/news/\n'}},
  step('identify','Прочитай /etc/os-release.',fact('cat',{paths:hasItem('/etc/os-release')}),
    'Данные о системе хранятся в обычном текстовом файле. | Введи cat /etc/os-release.', 'cat /etc/os-release'),
  step('wiki','Открой ' + filename + ' и выбери страницу CachyOS Wiki по своей задаче.',fact('cat',{paths:hasItem('/home/student/'+filename)}),
    'Сверь домен с DOCUMENTATION_URL, а затем тему страницы. | Прочитай список через cat ' + filename + '.', 'cat ' + filename),
  step('choice','Впиши букву или URL страницы «' + title + '».',answer(id,page),
    'В учебном списке есть две страницы CachyOS. | Найди точное название и скопируй букву первой колонки либо URL.',{answer:id}));
const kernel = (name, running, installed, transition, context) => scenario(context,{kernel:running,installed:{[name]:installed}},
  step('running','Выведи версию запущенного ядра.',fact('kernel'),
    'uname сообщает о запущенном ядре. | Флаг -r выводит выпуск ядра.', 'uname -r'),
  step('installed','Выведи версию локального пакета ' + name + '.',fact('query',{found:hasItem(name)}),
    'Версия файла ядра и работающего ядра могут отличаться после обновления. | Спроси локальную базу pacman через -Q.', 'pacman -Q '+name),
  step('when',transition === 'перезагрузка' ?
    'Новый пакет уже на диске. Что нужно для загрузки нового ядра, «перезагрузка» или «выход из профиля»?' :
    'Базовые версии совпали. Обновлённое ядро уже запущено? Ответь «да» или «нет».',
    answer(transition,...(transition === 'перезагрузка' ? ['после перезагрузки','перезагрузить'] : [])),
    'Сравни базовый номер выпуска, он стоит до обозначения сборки. | Для смены ядра системе нужно заново загрузиться.',{answer:transition}));
const display = (main, side, size, secondary, context) => scenario(context,{session:'wayland',outputs:
  'Output "Внешний экран" ('+main+')\n  Current mode: '+size+' px, 143.980 Hz\n  Logical position: 0, 0\n' +
  'Output "Второй экран" ('+side+')\n  Current mode: '+secondary+' px, 60.000 Hz\n  Logical position: 2560, 0\n'},
  step('type','Выведи тип текущей сессии.',fact('session',{value:'wayland'}),
    'Окружение хранит тип графической сессии в XDG_SESSION_TYPE. | Используй printenv XDG_SESSION_TYPE.', 'printenv XDG_SESSION_TYPE'),
  step('outputs','Открой список экранов Niri.',fact('outputs'),
    'У Niri есть команды запроса работающего окружения. | Введи niri msg outputs.', 'niri msg outputs'),
  step('monitor','Впиши имя разъёма для экрана ' + size + ' с частотой около 144 Гц.',answer(main),
    'Найди соответствующий Current mode. | Имя разъёма указано в скобках после названия экрана.',{answer:main}));
const kdl = (name, port, scale, context) => {
  const path = '/home/student/' + name;
  const partial = 'output "' + port + '" {\n    scale ' + scale + '\n';
  return scenario(context,{files:{[path]:partial}},
    step('read','Прочитай учебную копию ' + name + '.',fact('cat',{paths:hasItem(path)}),
      'В конфигурации легко увидеть структуру, если напечатать её целиком. | Используй cat и имя.', 'cat '+name),
    step('fix','Закрой незавершённый блок output. Сохрани имя экрана и масштаб.',fs(path,{entry:'file',pattern:
      '^\\s*output\\s+"'+port+'"\\s*\\{\\s*scale\\s+'+scale.replace('.','\\.')+'\\s*\\}\\s*$'}),
      'У каждой открывающей фигурной скобки есть закрывающая. | Допиши отдельную строку через echo и >>.', "echo '}' >> "+name),
    step('validate','Запусти проверку именно для этой копии.',all(fact('valid',{path}),fs(path,{entry:'file',pattern:
      '^\\s*output\\s+"'+port+'"\\s*\\{\\s*scale\\s+'+scale.replace('.','\\.')+'\\s*\\}\\s*$'})),
      'Валидатор проверяет, что файл можно разобрать. | Укажи учебную копию через niri validate -c ИМЯ.', 'niri validate -c '+name));
};
export const desktop = [
  lesson('desktop-distro','Опознать CachyOS и найти инструкцию',
    'Ты определил дистрибутив и выбрал страницу его документации по своей задаче.',
    '/etc/os-release хранит название и идентификаторы дистрибутива. ID — текущий дистрибутив, ID_LIKE — родственная система, DOCUMENTATION_URL — адрес документации, если он указан. Дистрибутив — сборка Linux с набором пакетов и настроек.',
    {command:'cat /etc/os-release',output:'NAME="Arch Linux"\nID=arch',note:'Здесь учебный пример с Arch. По ID можно выбрать документацию для установленной системы.'},
    'Инструкция для родственной системы полезна после проверки, что шаг подходит твоему дистрибутиву.',
    docs('A','страницы.txt','Post Install','https://wiki.cachyos.org/configuration/post_install_setup/','как обновлять систему после установки'),
    docs('B','закладки.txt','FAQ & Troubleshooting','https://wiki.cachyos.org/cachyos_basic/faq/','как разобраться с ошибкой пакетов'),
    {practice:'Открой cat /etc/os-release на своём компьютере. Сравни ID и ссылку на руководство.'}),
  lesson('desktop-kernel','Сравнить запущенное и установленное ядро',
    'Ты сравнил запущенное ядро с установленным пакетом и определил, нужно ли перезагружаться.',
    'Ядро связывает программы с оборудованием. uname -r показывает выпуск, который уже запущен: -r означает release. pacman -Q показывает версию установленного пакета. Суффиксы выпуска и пакета могут различаться. Имя пакета зависит от установки CachyOS. После обновления ядра новый выпуск используется при следующей загрузке, если загрузчик выбрал его.',
    {command:'uname -r\npacman -Q linux-lts',output:'6.12.18-1-lts\nlinux-lts 6.12.19-1',note:'В запущенном выпуске 6.12.18, а на диске уже 6.12.19.'},
    'После обновления так можно проверить, на каком ядре возникла проблема.',
    kernel('linux-cachyos','6.18.1-1-cachyos','6.18.2-1','перезагрузка','Систему обновили, но компьютер ещё продолжает работу. Сравни выпуски.'),
    kernel('linux-cachyos-lts','6.12.71-1-cachyos-lts','6.12.71-1','да','После плановой загрузки проверь, совпадает ли выпуск с установленным LTS-ядром.'),{tag:'Зависит от установки'}),
  lesson('desktop-outputs','Найти монитор в Niri',
    'Ты узнал тип сессии и нашёл разъём нужного экрана в выводе Niri.',
    'Сессия — графическое окружение, в котором открыт рабочий стол. XDG_SESSION_TYPE обычно сообщает wayland или x11. Niri — окружение Wayland, а niri msg outputs обращается к запущенному Niri и показывает подключённые экраны. Имя разъёма зависит от оборудования.',
    {command:'printenv XDG_SESSION_TYPE\nniri msg outputs',output:'wayland\nOutput "Панель" (eDP-1)\n  Current mode: 1920x1200 px, 60.000 Hz',note:'eDP-1 — имя выхода, 60.000 Hz — частота обновления.'},
    'Имя выхода нужно, чтобы адресовать настройку конкретному монитору.',
    display('DP-2','HDMI-A-1','2560x1440','1920x1080','Подключены два монитора. Определи разъём экрана с высокой частотой.'),
    display('HDMI-A-2','DP-1','1920x1080','2560x1440','После перестановки кабелей нужно заново сопоставить экраны.'),{tag:'Niri · учебный вывод'}),
  lesson('desktop-kdl','Исправить учебный конфиг Niri',
    'Валидатор принял исправленную копию. Имя выхода и масштаб сохранены.',
    'Niri использует KDL, текстовый формат с блоками. Фигурные скобки ограничивают блок, а строки внутри задают свойства. niri validate проверяет синтаксис. -c (или --config) выбирает отдельный файл. Учебный валидатор разбирает небольшой блок output. Настоящий Niri проверяет весь конфиг.',
    {command:'cat проба.kdl\nniri validate -c проба.kdl',output:'output "DP-3" {\n    scale 2\n}\nConfig is valid.',note:'Блок имеет пару скобок. -c направляет проверку в копию. В Niri основной конфиг может перечитываться сразу после изменения.'},
    'Проверяй копию отдельно, прежде чем менять конфиг рабочего стола.',
    kdl('экран.kdl','DP-2','1','После редактирования копия конфига перестала проходить проверку. Восстанови блок экрана.'),
    kdl('монитор.kdl','HDMI-A-2','1.5','В другой копии пропала часть блока монитора. Сохрани текущий масштаб.'),{tag:'Niri · учебный валидатор',minutes:9})
];

const network = (dev, status, resolution, cause, context) => scenario(context,{link:'lo               UNKNOWN        00:00:00:00:00:00 <LOOPBACK,UP,LOWER_UP>\n' +
  dev.padEnd(17)+status+(status==='UP' ? '             02:00:00:00:00:02 <BROADCAST,UP,LOWER_UP>\n' :
    '           02:00:00:00:00:02 <NO-CARRIER,BROADCAST,UP>\n'),
  dns:{name:'example.org',address:resolution}},
  step('link','Проверь состояние сетевого интерфейса ' + dev + '.',fact('link'),
    'Первый вопрос — есть ли связь на интерфейсе. | ip -br link печатает краткий список.', 'ip -br link'),
  step('name','Проверь разрешение имени example.org.',fact('resolve',{name:'example.org'}),
    'getent обращается к настроенным источникам имён. | Введи getent hosts example.org.', 'getent hosts example.org'),
  step('diagnose','Какую ветку проверять первой в этом сценарии, «связь» или «DNS»?',answer(cause),
    'Сравни статус интерфейса и наличие адреса в выводе getent. | DOWN и NO-CARRIER означают, что сначала проверяют связь. При UP и пустом ответе исследуй разрешение имён.',{answer:cause}));
const sound = (id, device, other, volume, muted, context) => {
  const v = volume+(muted ? ' [MUTED]' : '');
  const percent = String(Math.round(Number(volume)*100));
  return scenario(context,{audio:{default:id,volumes:{[id]:v,[other]:'0.90'},status:
      'PipeWire\n └─ Audio\n     ├─ Sinks:\n     │  * '+id+'. '+device+'  [vol: '+v+']\n     │    '+other+'. Другой выход  [vol: 0.90]\n'}},
    step('find','Открой список звуковых устройств.',fact('audio'),
      'wpctl управляет аудиосеансом WirePlumber. | Подкоманда status покажет доступные выходы.', 'wpctl status'),
    step('identify','Какой числовой ID у выхода по умолчанию?',answer(id),
      'Найди отметку * в разделе Sinks. | Возьми число перед названием устройства.',{answer:id}),
    step('verify','Проверь громкость выхода по умолчанию.',fact('volume',{id}),
      'Ищи звёздочку в разделе Sinks. | Укажи номер в wpctl get-volume или используй @DEFAULT_AUDIO_SINK@.', 'wpctl get-volume '+id),
    step('volume','Впиши громкость в процентах, только число.',answer(percent,percent+'%'),
      '1.00 соответствует 100%. | Умножь значение Volume на 100.',{answer:percent}),
    step('mute','У выхода сейчас mute? Ответь «да» или «нет».',answer(muted?'да':'нет'),
      'Mute означает выключенный звук. | Если видна метка [MUTED], звук выключен.',{answer:muted?'да':'нет'}));
};
const updateNotes = (kind, name, context) => {
  const path='/home/student/'+name+'/'+name+'.conf', fresh=path+'.pacnew';
  const warning = kind === 'signature' ? 'error: signature is invalid' : 'warning: '+path+' installed as '+fresh;
  const files = {'~/уведомление.txt':warning+'\n',...(kind === 'merge' ?
    {[path]:'channel=work\nlimit=50\n',[fresh]:'channel=default\nlimit=100\n'}:{})};
  return scenario(context,{files},
    step('read','Прочитай учебное уведомление из обновления.',fact('cat',{paths:hasItem('/home/student/уведомление.txt')}),
      'Уведомление сохранено как обычный текст. | Сначала используй cat уведомление.txt.', 'cat уведомление.txt'),
    ...(kind === 'merge' ? [
      step('diff','Сравни текущий конфиг и файл .pacnew, оставив оба файла на месте.',
        all(fact('diff',{paths:sameItems(path,fresh)}),fs(path,{text:files[path]}),fs(fresh,{text:files[fresh]})),
        'Для сравнения двух текстов подходит diff. | Добавь -u, чтобы увидеть различия с пометками + и -.', 'diff -u '+path+' '+fresh),
      step('decision','Какую строку про channel ты хочешь сохранить как локальную настройку? Впиши её целиком.',answer('channel=work'),
        'Знак - показывает текущий файл, когда он передан первым. | Локальное значение ищи в текущем конфиге.',{answer:'channel=work'})
    ] : [
      step('decision','Что выбрать первым, «официальная инструкция», «отключить подписи» или «удалить все пакеты»?',
        answer('официальная инструкция','проверить официальную инструкцию','cachyos wiki'),
        'Подписи подтверждают подлинность пакетов. | Найди точную формулировку ошибки в документации дистрибутива, сохраняя проверку.',{answer:'официальная инструкция'})
    ]));
};
export const diagnostics = [
  lesson('diagnostics-network','Отличить проблему связи от DNS',
    'Ты проверил интерфейс и разрешение имени, затем выбрал направление диагностики.',
    'Сетевой интерфейс — сетевое подключение на компьютере. DNS переводит имена в адреса. ip -br link показывает интерфейсы кратко: -br означает brief. getent hosts проверяет разрешение имени средствами этой системы и может использовать не только DNS. В реальной сети UP и пустой результат — повод проверить DNS и доступность сети, а не доказательство одной причины.',
    {command:'ip -br link\ngetent hosts example.net',output:'enp3s0  UP  <BROADCAST,UP,LOWER_UP>\n192.0.2.18  example.net',note:'Учебный адрес из диапазона для документации. LOWER_UP указывает на нижний уровень связи, а строка с адресом подтверждает разрешение имени.'},
    'Проверки помогают выбрать следующий шаг вместо случайной смены настроек.',
    network('enp4s0','DOWN',null,'связь','После перестановки рабочего стола перестал открываться сайт. Кабельное соединение могло пропасть. Выбери первую ветку проверки.'),
    network('wlan0','UP',null,'DNS','Учебный роутер доступен по числовому адресу. По имени сайт не открывается. Выбери первую ветку проверки.'),{tag:'Учебная сеть',minutes:8}),
  lesson('diagnostics-audio','Проверить активный выход звука',
    'Ты нашёл выход по умолчанию и проверил громкость и отключение звука.',
    'WirePlumber управляет аудиосеансом PipeWire. wpctl status показывает устройства, в разделе Sinks выход по умолчанию отмечен *. wpctl get-volume принимает его ID или @DEFAULT_AUDIO_SINK@. Значение 0.50 соответствует 50%, метка [MUTED] означает выключенный звук.',
    {command:'wpctl status\nwpctl get-volume 31',output:'* 31. Колонки  [vol: 0.55]\nVolume: 0.55',note:'Звёздочка указывает на выход по умолчанию. Громкость 55%, метки mute нет.'},
    'При тишине сначала проверь, куда по умолчанию идёт звук и включён ли он.',
    sound('42','Проводные наушники','61','0.35',true,'Тишина после подключения наушников. Проверь выход по умолчанию.'),
    sound('73','USB колонки','21','0.68',false,'После подключения USB-колонок проверь новый выход и состояние звука.'),{tag:'Учебный вывод PipeWire'}),
  lesson('diagnostics-update','Разобрать сообщение обновления',
    'Ты разобрал сообщение обновления и выбрал подходящий следующий шаг.',
    'Строка обновления может быть ошибкой подписи или уведомлением о новом конфиге. Подпись проверяет подлинность, поэтому оставляй проверку включённой и сверяй точный текст с официальной документацией. .pacnew — новая версия конфига рядом с локальной. diff -u показывает строки с - из старого файла, с + из нового и контекст в едином формате.',
    {command:'diff -u ~/.config/пример.conf ~/.config/пример.conf.pacnew',output:'-color=dark\n+color=light',note:'-u показывает различие в едином формате. Сначала выясни значение опций, затем перенеси нужные изменения.'},
    'Чтение сообщения помогает сохранить настройки и целостность пакетов.',
    updateNotes('merge','программа','Обновление оставило отдельный .pacnew. Сверь его с текущими настройками.'),
    updateNotes('signature','пример','Обновление завершилось сообщением о подписи. Выбери первый шаг.'),{minutes:9}),
  lesson('diagnostics-final','Лабораторная работа: вернуть запуск',
    'Ты нашёл причину в журнале, внёс одно исправление и подтвердил, что служба активна.',
    'Собери цепочку из предыдущих уроков. Состояние службы задаёт направление, журнал сообщает причину, одно изменение проверяет гипотезу. После перезапуска снова проверь активность. Здесь любое действие выполняется в учебной среде.',
    {command:'systemctl status demo\njournalctl -b -u demo',output:'Active: failed (Result: exit-code)\ndemo.service: config missing',note:'Пример из другой задачи. -b выбирает текущую загрузку, -u выбирает службу. Следующий шаг зависит от строки журнала.'},
    'Тот же порядок работает при реальном сбое, даже если ты впервые видишь приложение.',
    repair({name:'preview-lab',config:'/home/student/preview.conf',bad:'renderer=',good:'renderer=software',
      failure:'/home/student/preview.conf: expected renderer=software',context:'Окно предпросмотра перестало запускаться. Его фоновая часть называется preview-lab. Проведи диагностику.',lab:true}),
    repair({name:'agenda-lab',scope:'user',config:'/home/student/agenda.sh',bad:'644',good:'#!/bin/sh\nprintf "agenda ready\\n"\n',mode:'744',
      failure:'/home/student/agenda.sh: Permission denied while executing',context:'Помощник календаря не появляется после входа. Его пользовательская служба называется agenda-lab.',lab:true}),{minutes:12})
];
