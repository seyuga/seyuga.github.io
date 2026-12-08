import {lesson, scenario, step, fact, fs, answer, all, hasItem, sameItems} from './format.mjs';

const path = name => '/home/student/' + name;
const grep = (name, word, rows, context) => {
  const matches = rows.flatMap((line, i) => line.includes(word) ? [{line, number: i + 1}] : []);
  return scenario(context, {files: {[path(name)]: rows.join('\n') + '\n'}},
    step('matches', 'Покажи все строки с «' + word + '» и их номера в ' + name + '.',
      fact('grep', {numbered: true, paths: hasItem(path(name)), matches: sameItems(...matches)}),
      'grep отбирает строки по образцу. | -n добавляет номер строки.', 'grep -n ' + word + ' ' + name),
    step('first', 'Какой номер у первой подходящей строки?', answer(String(matches[0].number)),
      'Прочитай первое число в выводе grep. | Номер указан перед двоеточием.', {answer: String(matches[0].number)}));
};
const pipe = (name, word, rows, context) => {
  const matching = rows.filter(line => line.includes(word)).join('\n') + '\n';
  const count = matching.trimEnd().split('\n').length;
  return scenario(context, {files: {[path(name)]: rows.join('\n') + '\n'}},
    step('filter', 'Оставь только строки с «' + word + '» из ' + name + '.', fact('grep', {paths: hasItem(path(name)), output: matching}),
      'Выбери нужные строки через grep. | Укажи образец и файл.', 'grep ' + word + ' ' + name),
    step('count', 'Передай эти строки через | и посчитай их.', fact('count', {count, input: matching, piped: true}),
      'Справа от | подставь команду, которая посчитает строки. | wc -l считает переводы строки.', 'grep ' + word + ' ' + name + ' | wc -l'));
};
const redirect = (src, target, term, extra, context) => {
  const expected = term + '\n';
  return scenario(context, {files: {[path(src)]: 'начало\n' + expected + 'конец\n', [path(target)]: 'старый список\n'}},
    step('overwrite', 'Перезапиши ' + target + ' строкой «' + term + '» из ' + src + '.', all(
      fact('redirect',{path:path(target),op:'>'}), fs(path(target),{entry:'file',text:expected})),
      'Сначала отфильтруй строку через grep. | Направь вывод через > в файл назначения.', 'grep ' + term + ' ' + src + ' > ' + target),
    step('append', 'Добавь строку «' + extra + '» в конец ' + target + ', сохранив предыдущую.', all(
      fact('redirect',{path:path(target),op:'>>'}), fs(path(target),{entry:'file',text:expected + extra + '\n'})),
      'echo печатает текст. | >> добавляет вывод в конец файла.', 'echo "' + extra + '" >> ' + target));
};
const shells = (name, bashValue, fishValue, shell, context) => scenario(context, {shell},
  step('current', 'Посмотри, какая оболочка назначена для входа.', fact('shell',{login:shell}),
    'SHELL — переменная окружения. | printenv SHELL покажет её значение.', 'printenv SHELL'),
  step('bash', 'В Bash экспортируй ' + name + ' со значением «' + bashValue + '».', fact('export',{shell:'bash',name,value:bashValue}),
    'Если приглашение показывает Fish, вызови bash. | В Bash нужен export ИМЯ=значение, без пробелов вокруг =.',
    [...(shell === 'bash' ? [] : ['bash']), 'export ' + name + '=' + bashValue]),
  step('fish', 'В Fish экспортируй ' + name + ' со значением «' + fishValue + '».', fact('export',{shell:'fish',name,value:fishValue}),
    'Открой Fish одноимённой командой. | set -x ИМЯ значение передаёт значение в окружение.', ['fish','set -x ' + name + ' ' + fishValue]),
  step('read', 'Выведи ' + name + ' через printenv в Fish.', fact('env',{shell:'fish',name,value:fishValue}),
    'Передавай имя переменной без знака $. | Используй printenv с её именем.', 'printenv ' + name));
const mode = (name, text, context) => scenario(context, {files:{[path(name)]:{text,mode:'640'}}},
  step('inspect','Посмотри подробные права файла ' + name + '.',fact('listed',{path:path(name),long:true}),
    'Подробная строка показывает владельца и права. | Используй ls -l ИМЯ.', 'ls -l ' + name),
  step('execute','Добавь владельцу право выполнения. Остальные права сохрани.',fs(path(name),{entry:'file',text,mode:'740'}),
    'Право выполнения обозначается x. | В chmod u+x буква u обозначает владельца, + добавляет право.', 'chmod u+x ' + name));
const permissions = (name, value, context) => {
  const loc = '/etc/' + name;
  return scenario(context,{files:{[loc]:{text:value,mode:'600',owner:'root'}}},
    step('inspect','Посмотри права и владельца ' + loc + '.',fact('listed',{path:loc,long:true}),
      'Permission denied означает отказ в доступе. | ls -l покажет, почему обычный пользователь не может читать файл.', 'ls -l ' + loc),
    step('read','Прочитай файл доступом администратора, сохранив владельца, права и содержимое.',all(
      fact('cat',{paths:hasItem(loc),output:value}), fs(loc,{entry:'file',text:value,mode:'600',owner:'root'})),
      'Чтение нужно один раз, поэтому хватает повышения прав для одной команды. | Поставь sudo перед cat.', 'sudo cat ' + loc));
};
const processes = (pid, name, other, context) => scenario(context,{processes:{[pid]:name,[other]:'notes'}},
  step('inspect','Найди PID процесса ' + name + ' в списке.', fact('processes',{pids:hasItem(pid)}),
    'PID — числовой номер запущенного процесса. | ps -e покажет все учебные процессы.', 'ps -e'),
  step('stop','Отправь обычный сигнал завершения только процессу ' + name + '.', all({type:'process', pid, present:false},{type:'process',pid:other,present:true}),
    'Список подсказывает число для kill. | kill PID по умолчанию отправляет TERM.', 'kill ' + pid),
  step('verify','Обнови список и проверь, что осталось.',fact('processes',{pids:sameItems(other)}),
    'Повтори чтение списка процессов. | Введи ps -e.', 'ps -e'));
const disks = (first, second, large, small, context, df) => scenario(context,{dirs:['~/'+first,'~/'+second],
  df,sizes:{['~/'+first]:large*1024**3,['~/'+second]:small*1024**3}},
  step('disk','Проверь, сколько места занято на файловой системе с домашней папкой.',fact('df'),
    'df работает с файловыми системами. | -h делает размеры читаемыми.', 'df -h ~'),
  step('folders','Посмотри суммарный объём обоих каталогов по отдельности.',{type:'eachFact', tests:[
    {kind:'du',fields:{path:path(first)}},{kind:'du',fields:{path:path(second)}}]},
    'du показывает расход места папкой. | -s оставляет итог, -h переводит число в K, M или G. Введи две команды.', ['du -sh '+first,'du -sh '+second]),
  step('largest','Какая из двух папок заняла больше места? Впиши имя.',answer(first),
    'Сравни последние два числа из du. | Здесь оба размера показаны в гигабайтах.',{answer:first}));
export const text = [
  lesson('text-grep','Найти строки и номера','grep выводит строки, подходящие под образец. -n добавляет номер строки, -i игнорирует регистр, -F ищет буквальный текст. Без -F некоторые символы образца имеют специальный смысл.',
    {command:'grep -n "доставлено" почта.txt',output:'8:Письмо доставлено',note:'Цифра 8 — номер строки в файле. Кавычки пригодятся, если образец содержит пробел.'},
    'Можно быстро перейти к месту ошибки или найти упоминания в большом файле.',
    grep('заявки.txt','ВАЖНО',['Принято','ВАЖНО позвонить','Архив','ВАЖНО проверить'],'Отметь номера срочных действий в списке заявок.'),
    grep('дневник.txt','ПРОПУСК',['Вход','Выход','ПРОПУСК среда','Ок','ПРОПУСК пятница'],'Найди пропуски в дневнике.')),
  lesson('text-pipe','Соединить команды конвейером','| передаёт стандартный вывод команды слева на стандартный ввод команды справа. Такая цепочка называется конвейером. wc -l считает переводы строк. У строк, напечатанных grep, есть перевод строки.',
    {command:'grep парковка расходы.txt | wc -l',output:'3',note:'Слева остаются расходы на парковку. Справа -l оставляет только счётчик строк.'},
    'Конвейер превращает длинный список в короткий ответ без промежуточного файла.',
    pipe('доставка.txt','ГОТОВО',['ГОТОВО заказ 10','В пути 11','ГОТОВО заказ 12','Возврат 14'],'Подсчитай завершённые доставки.'),
    pipe('билеты.txt','ОПЛАТА',['Бронь 1','ОПЛАТА 2','ОПЛАТА 3','ОПЛАТА 4','Бронь 5'],'Подсчитай оплаченные билеты.')),
  lesson('text-redirect','Записать и дописать результат','> направляет вывод в файл и перезаписывает прежнее содержимое. >> добавляет вывод в конец. echo печатает текст и перевод строки. Перед > проверь назначение, даже если ожидаешь пустой вывод.',
    {command:'echo "среда" > очередь.txt\necho "четверг" >> очередь.txt',output:'',note:'В итоге в файле две строки. Сначала файл перезаписан, потом строка добавлена.'},
    'Сохраняй результаты проверки в отдельном файле, чтобы сравнить их позже.',
    redirect('итоги.txt','выборка.txt','оплачено','сверено вручную','Обнови рабочий список по итогам покупок и добавь подтверждение сверки.'),
    redirect('маршрут.txt','стоянки.txt','остановка','конец списка','Подготовь список стоянок для поездки.')),
  lesson('text-shells','Переменные в Bash и Fish','Оболочку выдаёт приглашение тренажёра. SHELL обычно указывает оболочку входа. После вызова bash или fish переменная может остаться прежней. Экспорт делает значение доступным программам, запущенным из этой оболочки. Fish зависит от установки, а в симуляторе переключение упрощено.',
    {command:'export EDITOR=nano\nset -x EDITOR nano\nprintenv EDITOR',output:'nano',note:'Первая строка для Bash, вторая для Fish. -x экспортирует переменную. Третья читает значение в текущей оболочке.'},
    'Синтаксис сработает только при учёте оболочки, для которой написана инструкция.',
    shells('TRAIN_MODE','draft','review','bash','Передай учебным программам режим просмотра из двух оболочек.'),
    shells('TRAIN_COLOR','green','lavender','fish','Настрой учебную переменную цвета в Bash и Fish.'),{tag:'Зависит от оболочки',minutes:8})
];

export const rights = [
  lesson('rights-chmod','Прочитать и изменить права файла','ls -l показывает тип и три тройки прав: владельца, группы и остальных. r — чтение, w — запись, x — выполнение. chmod u+x добавляет x владельцу. В числовой записи r=4, w=2, x=1, их сумма даёт цифру каждой тройки.',
    {command:'ls -l проба.sh\nchmod u+x проба.sh',output:'-rw-r-----  1 student student  25  проба.sh',note:'-l — подробный список. Было 640, после chmod станет 740. Группа сохранит чтение.'},
    'Например, так подготавливают собственный скрипт к запуску.',
    mode('подготовка.sh','#!/bin/sh\necho Подготовка\n','Сценарий подготовки уже записан. Добавь выполнение только владельцу.'),
    mode('отчёт.sh','#!/bin/sh\necho Отчёт\n','У нового файла отчёта уже настроено чтение для группы. Сохрани его.')),
  lesson('rights-denied','Разобрать отказ в доступе','Permission denied означает, что действие запрещено текущему пользователю. Сначала сверь имя, владельца и права через ls -l. sudo запускает одну команду с правами администратора при наличии разрешения. В упражнении sudo действует на учебные данные.',
    {command:'ls -l /etc/lab-notes.conf\nsudo cat /etc/lab-notes.conf',output:'-rw-------  1 root root  9  /etc/lab-notes.conf\nmode=on',note:'-l показывает права. Только root может читать и писать, поэтому sudo нужен только для cat.'},
    'Понимание владельца позволяет применить нужный доступ без изменения прав файла.',
    permissions('backup-lab.conf','schedule=daily\n','Учебный резервный сервис использует закрытый конфиг. Проверь расписание.'),
    permissions('index-lab.conf','interval=30\n','Нужно прочитать интервал индексирования из закрытого конфига.')),
  lesson('processes-pid','Найти и завершить процесс','Процесс — запущенная программа. PID — её числовой идентификатор. ps -e показывает все процессы, а сочетание -ef добавляет подробности через -f. kill отправляет сигнал. По умолчанию это TERM, просьба завершиться обычным способом.',
    {command:'ps -e\nkill 310\nps -e',output:'  PID TTY          TIME CMD\n  310 pts/0    00:00:00 preview',note:'-e включает все процессы. Найди строку нужной программы перед отправкой сигнала, затем проверь список снова.'},
    'Подходит для зависшей задачи, когда удаётся однозначно определить нужный процесс.',
    processes('452','thumbnailer','673','Программа миниатюр застряла. Текстовый редактор нужно оставить запущенным.'),
    processes('928','photo-import','507','Импорт фото завис. Останови только импорт.')),
  lesson('disks-space','Найти расход места','df показывает занятое и свободное место на файловой системе. du считает место, занятое файлами по пути. -h делает размеры читаемыми. У du -s показывает общий итог по папке. Измерения могут отличаться из-за удалённых открытых файлов и особенностей файловой системы.',
    {command:'df -h ~\ndu -sh ~/Загрузки',output:'Filesystem      Size  Used Avail Use% Mounted on\n/dev/vda2        48G   46G  2.0G  96% /\n12G     /home/student/Загрузки',note:'df показывает весь раздел, а du — только Загрузки. -sh сочетает итог и читаемый размер.'},
    'Сначала находишь заполненный раздел, затем сужаешь поиск до конкретной папки.',
    disks('Видео','Фото',21,4,'У домашней папки почти кончилось свободное место. Сравни две подозрительные папки.'),
    disks('Резерв','Музыка',34,8,'Места мало на другом учебном диске. Найди более объёмную из двух папок.',
      'Filesystem      Size  Used Avail Use% Mounted on\n/dev/vda3        80G   74G  6.0G  93% /\n'),{practice:'df -h ~ и du -sh ~/Загрузки читают данные. Если папка называется иначе, подставь её путь.'})
];
