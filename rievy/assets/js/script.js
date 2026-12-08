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

const installTablist = document.querySelector('.install-tabs[role="tablist"]');
const installTabs = Array.from(document.querySelectorAll('.install-tab[role="tab"]'));
const installPanels = Array.from(document.querySelectorAll('.install-panel[role="tabpanel"]'));

if (installTablist && installTabs.length && installPanels.length) {
  const selectInstallTab = (tab, updateHash = false) => {
    const panelId = tab.getAttribute('aria-controls');
    const activePanel = document.getElementById(panelId);
    if (!activePanel) return;

    for (const candidate of installTabs) {
      const selected = candidate === tab;
      candidate.setAttribute('aria-selected', String(selected));
      candidate.tabIndex = selected ? 0 : -1;
    }
    for (const panel of installPanels) panel.hidden = panel !== activePanel;
    if (updateHash) {
      history.replaceState(null, '', `${location.pathname}${location.search}#${panelId}`);
    }
  };

  const matchingTab = () => {
    const panelId = location.hash.slice(1);
    return installTabs.find(tab => tab.getAttribute('aria-controls') === panelId);
  };

  for (const tab of installTabs) {
    tab.addEventListener('click', () => selectInstallTab(tab, true));
  }

  installTablist.addEventListener('keydown', event => {
    const currentIndex = installTabs.indexOf(event.target.closest('.install-tab'));
    if (currentIndex < 0) return;

    let nextIndex = currentIndex;
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % installTabs.length;
    else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + installTabs.length) % installTabs.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = installTabs.length - 1;
    else return;

    event.preventDefault();
    const nextTab = installTabs[nextIndex];
    selectInstallTab(nextTab, true);
    nextTab.focus();
  });

  window.addEventListener('hashchange', () => {
    const tab = matchingTab();
    if (tab) selectInstallTab(tab);
  });

  selectInstallTab(matchingTab() || installTabs.find(tab => tab.getAttribute('aria-selected') === 'true') || installTabs[0]);
}

for (const link of document.querySelectorAll('[data-open-archive]')) {
  link.addEventListener('click', () => {
    const archive = document.getElementById('previous-releases');
    if (archive) archive.open = true;
  });
}
