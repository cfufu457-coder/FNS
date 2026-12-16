(() => {
  if (window.fnsWin.platform !== 'android') return;
  const panel = document.getElementById('themePanel');
  const close = document.createElement('button');
  let restore = null;
  close.id = 'fnsPhoneSettingsClose';
  close.type = 'button';
  window.fnsIcons.set(close,'close');
  const labels = {ru:'Закрыть настройки',be:'Закрыць налады',en:'Close settings',de:'Einstellungen schließen',fr:'Fermer les paramètres',zh:'关闭设置',hi:'सेटिंग्स बंद करें',ja:'設定を閉じる'};
  const observer = new MutationObserver(() => {
    close.setAttribute('aria-label', labels[lang()] || labels.en);
    if (panel.classList.contains('show') && !panel.contains(document.activeElement)) {
      restore = document.activeElement;
      close.focus({preventScroll:true});
    }
  });
  close.setAttribute('aria-label',labels[lang()] || labels.en);
  panel.append(close);
  observer.observe(panel,{attributes:true,attributeFilter:['class']});
  new MutationObserver(() => close.setAttribute('aria-label',labels[lang()] || labels.en))
    .observe(document.getElementById('setT'),{childList:true});
  close.addEventListener('click', () => {
    panel.classList.remove('show');
    if (restore instanceof HTMLElement && restore.isConnected) restore.focus({preventScroll:true});
    restore = null;
  });
})();
