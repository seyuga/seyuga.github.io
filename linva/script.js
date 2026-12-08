const copy = document.querySelector('#copy');
const status = document.querySelector('#copy-status');
if (copy) copy.hidden = false;
copy?.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(document.querySelector('#command').textContent.trim());
    copy.textContent = 'Скопировано';
    status.textContent = 'Команда скопирована';
    window.setTimeout(() => { copy.textContent = 'Копировать'; }, 2500);
  } catch {
    status.textContent = 'Не удалось скопировать. Выдели команду и скопируй её вручную.';
    copy.textContent = 'Выдели команду';
  }
});
