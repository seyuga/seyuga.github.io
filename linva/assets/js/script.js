const status = document.querySelector('#copy-status');
for (const button of document.querySelectorAll('.copy-command')) {
  button.hidden = false;
  button.addEventListener('click', async () => {
    try {
      const command = document.getElementById(button.dataset.copy).textContent.trim();
      await navigator.clipboard.writeText(command);
      button.textContent = 'Скопировано';
      status.textContent = 'Команда скопирована';
      window.setTimeout(() => { button.textContent = 'Копировать'; }, 2500);
    } catch {
      status.textContent = 'Не удалось скопировать. Выдели команду и скопируй её вручную.';
      button.textContent = 'Выдели команду';
    }
  });
}
