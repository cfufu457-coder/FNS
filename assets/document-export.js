/* Export readable documents without replacing the lossless .fns.json route. */
(() => {
  'use strict';
  if(window.fnsWin.desktopSlim)return;
  if (!FNS_NATIVE) return;
  const terms = {
    ru: ['Документ', 'Экспорт доски', 'Экспорт заметки', 'Выбери формат', 'Сохранить', 'Отмена', 'Заметка', 'Не удалось сохранить файл'],
    be: ['Дакумент', 'Экспарт дошкі', 'Экспарт нататкі', 'Абяры фармат', 'Захаваць', 'Адмена', 'Нататка', 'Не ўдалося захаваць файл'],
    en: ['Document', 'Export board', 'Export note', 'Choose a format', 'Save', 'Cancel', 'Note', 'Could not save the file'],
    de: ['Dokument', 'Tafel exportieren', 'Notiz exportieren', 'Format wählen', 'Speichern', 'Abbrechen', 'Notiz', 'Datei konnte nicht gespeichert werden'],
    fr: ['Document', 'Exporter le tableau', 'Exporter la note', 'Choisir un format', 'Enregistrer', 'Annuler', 'Note', 'Impossible d’enregistrer le fichier'],
    zh: ['文档', '导出看板', '导出笔记', '选择格式', '保存', '取消', '笔记', '无法保存文件'],
    hi: ['दस्तावेज़', 'बोर्ड निर्यात करें', 'नोट निर्यात करें', 'फ़ॉर्मैट चुनें', 'सहेजें', 'रद्द करें', 'नोट', 'फ़ाइल सहेजी नहीं जा सकी'],
    ja: ['文書', 'ボードを書き出す', 'ノートを書き出す', '形式を選択', '保存', 'キャンセル', 'ノート', 'ファイルを保存できませんでした']
  };
  const labels = () => terms[lang()] || terms.en;
  const rememberText = {
    ru:'Запомнить формат для этой заметки', be:'Запомніць фармат для гэтай нататкі',
    en:'Remember format for this note', de:'Format für diese Notiz merken',
    fr:'Mémoriser le format pour cette note', zh:'记住这条便签的格式',
    hi:'इस नोट का फ़ॉर्मैट याद रखें', ja:'このノートの形式を記憶する'
  };
  const create = (tag, id, text) => {
    const item = document.createElement(tag);
    if (id) item.id = id;
    if (text) item.textContent = text;
    return item;
  };
  const dialog = create('dialog', 'fnsDocExport');
  dialog.setAttribute('aria-labelledby', 'fnsDocExportTitle');
  const css = create('style');
  css.textContent = '#fnsDocExport{max-width:min(360px,calc(100vw - 42px));width:100%;box-sizing:border-box;color:#fff;background:#251937;border:1px solid #9375c4;border-radius:16px;padding:22px;font:inherit;box-shadow:0 12px 50px #0009}#fnsDocExport::backdrop{background:#100824a6}#fnsDocExportTitle{font-size:20px;margin:0 0 15px}#fnsDocExportFormat{display:block;width:100%;min-height:44px;background:#351f4d;color:white;border:1px solid #8060a5;border-radius:8px;padding:4px 10px;font:inherit;margin:7px 0 18px}#fnsDocExport>div{display:flex;justify-content:flex-end;gap:8px}#fnsDocNote{margin-inline-start:auto}#fnsDocBoard,#fnsDocNote{white-space:nowrap}';
  document.head.append(css);
  const title = create('h2','fnsDocExportTitle');
  const label = create('label','fnsDocExportLabel');
  label.htmlFor = 'fnsDocExportFormat';
  const format = create('select','fnsDocExportFormat');
  for (const [value,name] of [
    ['pdf','PDF (.pdf)'], ['docx','Word (.docx)'], ['pptx','PowerPoint (.pptx)'],
    ['txt','TXT (.txt)'], ['md','Markdown (.md)']
  ]) {
    const opt = create('option',null,name);
    opt.value = value;
    format.append(opt);
  }
  const formats = new Set([...format.options].map(item=>item.value));
  const rememberLabel = create('label','fnsDocRememberLabel');
  const remember = create('input','fnsDocRememberFormat');
  const rememberName = create('span');
  remember.type = 'checkbox';
  rememberLabel.style.cssText = 'align-items:center;gap:8px;margin-bottom:12px;line-height:1.35';
  rememberLabel.append(remember,rememberName);
  const actions = create('div');
  const saveButton = create('button','fnsDocSave');
  const cancel = create('button','fnsDocCancel');
  for (const item of [saveButton,cancel]) {
    item.type = 'button';
    item.className = 'btn blue';
    actions.append(item);
  }
  cancel.addEventListener('click', () => dialog.close());
  dialog.append(title,label,format,rememberLabel,actions);
  document.body.append(dialog);

  let mode = '';
  let busy = false;
  let boardBtn, noteBtn;
  const updateLabels = () => {
    const t=labels();
    for (const [item,name] of [[boardBtn,t[1]], [noteBtn,t[2]]]) {
      if (!item) continue;
      item.textContent = t[0];window.fnsIcons.set(item,'export');
      item.setAttribute('aria-label',name);
      item.title = name;
    }
  };
  const show = (kind, preferred = null) => () => {
    if (busy || (kind === 'note' ? !focusNote : !state.id)) return;
    mode = kind;
    const t = labels();
    title.textContent = t[kind === 'note' ? 2 : 1];
    label.textContent = t[3];
    saveButton.textContent = t[4];
    cancel.textContent = t[5];
    // Choose a useful default for the current editing mode, without tying
    // the stored FNS document or slide data to an external package format.
    const note = kind === 'note' ? focusNote : null;
    format.value = formats.has(preferred) ? preferred : note ?
      (formats.has(note.exportFormat) ? note.exportFormat :
        note.editorMode === 'presentation' ? 'pptx' : 'docx') : 'pdf';
    remember.checked = false;
    rememberLabel.style.display = note ? 'flex' : 'none';
    rememberName.textContent = rememberText[lang()] || rememberText.en;
    if (!dialog.open) dialog.showModal();
  };
  window.fnsDocumentExport=Object.freeze({
    openPresentation(){
      if(focusNote?.editorMode==='presentation')show('note','pptx')();
    }
  });
  const button = (id,kind) => {
    const node = create('button',id);
    node.type = 'button';
    node.className = 'btn blue';
    node.addEventListener('click',show(kind));
    return node;
  };
  // Mount after the same startup event relocates the existing controls on phones.
  addEventListener('DOMContentLoaded',() => {
    boardBtn = button('fnsDocBoard','board');
    noteBtn = button('fnsDocNote','note');
    document.getElementById('shareBtn')?.after(boardBtn);
    document.getElementById('nfStats')?.before(noteBtn);
    updateLabels();
    new MutationObserver(updateLabels).observe(document.documentElement,{
      attributes:true,attributeFilter:['lang']
    });
  },{once:true});

  // Keep the existing note editor snapshot in the application's state.
  function model(note, title) {
    ensureHtml(note);
    const html = window.fnsClean.html(
      (note.html || '') + (Array.isArray(note.imgs) ? note.imgs.map(imgFigHtml).join('') : '')
    );
    return {title, html};
  }
  function exportModels(note, title) {
    // The existing PPTX builder makes editable shapes from these ordinary
    // title/HTML records. The inactive document stays in the FNS workspace.
    if (note?.editorMode === 'presentation' && window.fnsSlides) {
      return window.fnsSlides.exportNotes(note);
    }
    return [model(note, title)];
  }
  saveButton.addEventListener('click',async () => {
    if (busy || (mode === 'note' ? !focusNote : !state.id)) return;
    const t = labels();
    try {
      busy = true;
      saveButton.disabled = true;
      snapshotEditor();
      const once = mode === 'note';
      const index = Math.max(0,state.notes.findIndex(n => n.id === focusNote?.id));
      const title = once ? t[6] + ' ' + (index + 1) : (state.name || 'FNS');
      const notes = once ? exportModels(focusNote, title) :
        state.notes.flatMap((note,i)=>exportModels(note, t[6] + ' ' + (i + 1)));
      const chosen = format.value;
      if (once && remember.checked && formats.has(chosen) && !closing &&
          state.notes.includes(focusNote) && focusNote.exportFormat !== chosen) {
        focusNote.exportFormat = chosen;
        focusNote.updated = Date.now();
        markDirty();
        save(true);
      }
      dialog.close();
      await progress(window.fnsWin.export(title, {title,notes}, chosen));
    } catch (error) {
      dialog.close();
      alert(t[7] + '\n' + error.message);
    } finally {
      busy = false;
      saveButton.disabled = false;
    }
  });
  dialog.addEventListener('keydown', e => {
    if (e.key === 'Escape') e.stopPropagation();
  });
})();
