import {first, files} from './fundamentals.mjs';
import {text, rights} from './text-rights.mjs';
import {packages, services} from './system.mjs';
import {desktop, diagnostics} from './desktop.mjs';

const core = ['GNU Coreutils','https://www.gnu.org/software/coreutils/manual/html_node/'];
const shell = ['GNU Bash','https://www.gnu.org/software/bash/manual/bash.html'];
const fish = ['Руководство Fish для пользователей Bash','https://fishshell.com/docs/current/fish_for_bash_users.html'];
const maintenance = ['ArchWiki · Обслуживание системы','https://wiki.archlinux.org/title/System_maintenance'];
const pacman = ['Руководство pacman','https://man.archlinux.org/man/pacman.8.en'];
const news = ['Новости Arch Linux','https://archlinux.org/news/'];
const catchWiki = ['CachyOS Wiki · После установки','https://wiki.cachyos.org/configuration/post_install_setup/'];
const catchFaq = ['CachyOS Wiki · Диагностика','https://wiki.cachyos.org/cachyos_basic/faq/'];
const niri = ['Niri · Конфигурация','https://niri-wm.github.io/niri/Configuration:-Introduction.html'];
const journal = ['Руководство journalctl','https://www.freedesktop.org/software/systemd/man/latest/journalctl.html'];
const wpctl = ['Руководство wpctl','https://pipewire.pages.freedesktop.org/wireplumber/man/wpctl.html'];

export const modules = [
  {id:'first-terminal',title:'Первый терминал',description:'Приглашение, пути и справка',lessons:first,sources:[core,shell]},
  {id:'files',title:'Файлы и папки',description:'Создание, чтение, копирование и поиск',lessons:files,sources:[
    core,['GNU findutils','https://man.archlinux.org/man/find.1.en']]},
  {id:'text-shells',title:'Текст и оболочки',description:'Поиск строк, конвейеры и переменные',lessons:text,sources:[
    ['GNU grep','https://man.archlinux.org/man/grep.1.en'],core,shell,fish]},
  {id:'rights-processes',title:'Права, процессы и диски',description:'Владельцы, процессы и свободное место',lessons:rights,sources:[
    core,['Руководство ps','https://man.archlinux.org/man/ps.1.en'],['Руководство sudo','https://www.sudo.ws/docs/man/sudo.man/']]},
  {id:'packages',title:'Пакеты Arch и CachyOS',description:'Поиск, обновление и источники пакетов',lessons:packages,sources:[
    pacman,maintenance,catchWiki,news,['ArchWiki · AUR','https://wiki.archlinux.org/title/Arch_User_Repository'],
    ['Руководство PKGBUILD','https://man.archlinux.org/man/PKGBUILD.5.en'],['Flatpak · Основные понятия','https://docs.flatpak.org/en/latest/basic-concepts.html']]},
  {id:'services',title:'Службы и журналы',description:'Состояние, область и причина сбоя',lessons:services,sources:[
    ['Руководство systemctl','https://www.freedesktop.org/software/systemd/man/latest/systemctl.html'],journal]},
  {id:'desktop',title:'Повседневный CachyOS',description:'Документация, ядро, мониторы и конфиг',lessons:desktop,sources:[catchWiki,catchFaq,niri,
    ['Niri · Команды IPC','https://niri-wm.github.io/niri/IPC.html'],
    ['Руководство os-release','https://www.freedesktop.org/software/systemd/man/latest/os-release.html'],core,pacman]},
  {id:'diagnostics',title:'Диагностика без подсказок',description:'Сеть, звук, обновления и итоговая работа',lessons:diagnostics,sources:[
    ['Руководство ip','https://man.archlinux.org/man/ip.8.en'],['Руководство getent','https://man.archlinux.org/man/getent.1.en'],
    wpctl,news,maintenance,catchFaq,journal]}
];
export const lessons = modules.flatMap(module => module.lessons.map(lesson => ({...lesson,module:module.id})));
export const lessonById = new Map(lessons.map(lesson => [lesson.id,lesson]));
