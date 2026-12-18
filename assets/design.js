/* The shared, offline design studio. Only validated theme values become CSS. */
(() => {
  'use strict';
  const C=window.fnsThemeCore, root=document.documentElement;
  if(!C)return;
  const site={
    ru:{
      launch:'Оформление FNS',title:'Твой стиль',subtitle:'Меняй вид приложения и сразу смотри результат.',
      presets:'Готовые темы',classic:'Классика',midnight:'Полночь',lavender:'Лаванда',paper:'Бумага',ocean:'Океан',forest:'Лес',
      glass:'Стекло',clear:'Прозрачный фон',opacity:'Заливка фона',panels:'Заливка панелей',blur:'Размытие',pure:'Без заливки',
      off:'Включи стекло для этой темы. Текст и заметки останутся непрозрачными.',
      pending:'Проверяем прозрачность окна…',desktop:'Сквозь окно видно рабочий стол.',wallpaper:'За окном видны системные обои.',
      local:'Окно непрозрачно. Стекло работает внутри FNS. Для фона можно выбрать фото.',
      web:'В браузере прозрачны только слои FNS. Для фона можно выбрать фото.',
      filled:'Заливка скрывает фон. Уменьши её, чтобы видеть сквозь окно.',
      photo:'За стеклом твоё фото. Убери его, чтобы использовать фон устройства.',
      reduced:'В системе отключена прозрачность. Настройки стекла сохранятся.',
      panelBlur:'Размытие действует на панели внутри FNS.',systemBlur:'Размытие за окном зависит от системы.',
      profileAdded:'Тема в коллекции. Нажми «Применить», чтобы сохранить изменения.',
      saveFailed:'Не удалось сохранить оформление. Повтори попытку или отмени изменения.',
      badName:'Введи до 60 символов без угловых скобок и служебных знаков.',
      palette:'Палитра',base:'Фон приложения',panel:'Панели',card:'Карточки',text:'Основной текст',muted:'Подписи',
      accent:'Акцент',onAccent:'Текст кнопок',border:'Рамки',thread:'Нити на доске',note:'Бумага по умолчанию',
      layout:'Шрифт и форма',font:'Шрифт',system:'Системный',montserrat:'Montserrat',serif:'С засечками',mono:'Моноширинный',
      density:'Плотность',normal:'Обычная',compact:'Компактная',roomy:'Свободная',radius:'Скругление',textScale:'Размер текста',
      texture:'Рисунок доски',none:'Без рисунка',dots:'Точки',grid:'Сетка',wall:'Фоновое изображение',overlay:'Затемнение фото',
      choose:'Выбрать фото',remove:'Убрать фото',profiles:'Мои темы',themeName:'Название темы',newProfile:'Выбери тему',
      saveProfile:'В коллекцию',removeProfile:'Убрать из коллекции',transfer:'Перенос оформления',
      transferHint:'Файл переносит оформление и выбранное фото, но не заметки и пароли. Работает на Android, Windows и Linux.',
      export:'Экспорт темы',import:'Импорт темы',cancel:'Отмена',apply:'Применить',invalid:'Не удалось прочитать тему или изображение.',
      badContrast:'Некоторые цвета могут читаться плохо. Проверь основной текст и текст кнопок.',
      saved:'Оформление сохранено.',tooMany:'Не удалось сохранить профиль. Проверь название и количество тем.',preparing:'Подготовка…',
      custom:'Моя тема',noteHint:'Цвета отдельных заметок останутся как есть. Классический вариант вернёт прежний вид.'
    },
    be:{
      launch:'Афармленне FNS',title:'Твой стыль',subtitle:'Наладжвай выгляд праграмы і адразу глядзі вынік.',
      presets:'Гатовыя тэмы',classic:'Класіка',midnight:'Поўнач',lavender:'Лаванда',paper:'Папера',ocean:'Акіян',forest:'Лес',
      glass:'Шкло',clear:'Празрысты фон',opacity:'Заліўка фону',panels:'Заліўка панэляў',blur:'Размыццё',pure:'Без заліўкі',
      off:'Уключы шкло для гэтай тэмы. Тэкст і нататкі застануцца непразрыстымі.',
      pending:'Правяраем празрыстасць акна…',desktop:'Праз акно відаць працоўны стол.',wallpaper:'За акном відаць сістэмныя шпалеры.',
      local:'Акно непразрыстае. Шкло працуе ўнутры FNS. Для фону можна выбраць фота.',
      web:'У браўзеры празрыстыя толькі слаі FNS. Для фону можна выбраць фота.',
      filled:'Заліўка хавае фон. Паменшы яе, каб бачыць скрозь акно.',
      photo:'За шклом тваё фота. Прыбяры яго, каб выкарыстоўваць фон прылады.',
      reduced:'У сістэме празрыстасць абмежаваная. Налады шкла захаваюцца.',
      panelBlur:'Размыццё дзейнічае на панэлі ўнутры FNS.',systemBlur:'Размыццё за акном залежыць ад сістэмы.',
      profileAdded:'Тэма ў калекцыі. Націсні «Ужыць», каб захаваць змены.',
      saveFailed:'Не ўдалося захаваць тэму. Паўтары спробу або скасуй змены.',
      badName:'Да 60 сімвалаў без вуглавых дужак і службовых знакаў.',
      palette:'Палітра',base:'Фон',panel:'Панэлі',card:'Карткі',text:'Тэкст',muted:'Подпісы',
      accent:'Акцэнт',onAccent:'Тэкст кнопак',border:'Рамкі',thread:'Ніткі на дошцы',note:'Папера',
      layout:'Шрыфт і форма',font:'Шрыфт',system:'Сістэмны',montserrat:'Montserrat',serif:'З засечкамі',mono:'Монашырынны',
      density:'Шчыльнасць',normal:'Звычайная',compact:'Кампактная',roomy:'Вольная',radius:'Скругленне',textScale:'Памер тэксту',
      texture:'Узор дошкі',none:'Без узору',dots:'Кропкі',grid:'Сетка',wall:'Фонавая выява',overlay:'Зацямненне фота',
      choose:'Выбраць фота',remove:'Прыбраць фота',profiles:'Мае тэмы',themeName:'Назва тэмы',newProfile:'Выберы тэму',
      saveProfile:'У калекцыю',removeProfile:'З калекцыі',transfer:'Перанос тэм',
      transferHint:'Файл змяшчае тэму і выбранае фота, але не нататкі ці паролі. Працуе на Android, Windows і Linux.',
      export:'Экспарт тэмы',import:'Імпарт тэмы',cancel:'Скасаваць',apply:'Ужыць',invalid:'Не ўдалося прачытаць тэму або выяву.',
      badContrast:'Некаторыя колеры дрэнна спалучаюцца. Правер асноўны тэкст і тэкст кнопак.',
      saved:'Тэма захавана.',tooMany:'Не ўдалося захаваць профіль. Правер назву і колькасць тэм.',preparing:'Падрыхтоўка…',
      custom:'Мая тэма',noteHint:'Колеры асобных нататак не зменяцца. Выберы класіку, каб вярнуць ранейшы выгляд.'
    },
    de:{
      launch:'Design von FNS',title:'Dein Stil',subtitle:'Gestalte die App mit direkter Vorschau.',
      presets:'Vorlagen',classic:'Klassisch',midnight:'Mitternacht',lavender:'Lavendel',paper:'Papier',ocean:'Ozean',forest:'Wald',
      glass:'Glas',clear:'Transparenter Hintergrund',opacity:'Deckkraft: Hintergrund',panels:'Deckkraft: Bereiche',blur:'Unschärfe',pure:'Ohne Füllung',
      off:'Aktiviere Glas für dieses Design. Texte und Notizen bleiben deckend.',
      pending:'Fenstertransparenz wird geprüft…',desktop:'Der Desktop ist durch das Fenster sichtbar.',wallpaper:'Dein Hintergrundbild ist hinter FNS sichtbar.',
      local:'Das Fenster ist undurchsichtig. Glas wirkt in FNS. Du kannst ein Foto als Hintergrund wählen.',
      web:'Im Browser sind nur die Ebenen in FNS transparent. Du kannst ein Hintergrundfoto wählen.',
      filled:'Die Füllung verdeckt den Hintergrund. Verringere die Deckkraft für mehr Durchblick.',
      photo:'Dein Foto liegt hinter dem Glas. Entferne es, um den Gerätehintergrund zu verwenden.',
      reduced:'Das System schränkt Transparenz ein. Deine Glaseinstellungen bleiben gespeichert.',
      panelBlur:'Die Unschärfe gilt für Bereiche in FNS.',systemBlur:'Das System steuert die Unschärfe hinter dem Fenster.',
      profileAdded:'Design in der Sammlung. Zum Speichern auf „Anwenden“ tippen.',
      saveFailed:'Speichern fehlgeschlagen. Versuche es erneut oder verwirf deine Änderungen.',
      badName:'Maximal 60 Zeichen, keine spitzen Klammern oder Steuerzeichen.',
      palette:'Farben',base:'Hintergrund',panel:'Bereiche',card:'Karten',text:'Haupttext',muted:'Hinweise',
      accent:'Akzent',onAccent:'Tastentext',border:'Rahmen',thread:'Linien',note:'Papier',
      layout:'Schrift und Form',font:'Schrift',system:'System',montserrat:'Montserrat',serif:'Serifen',mono:'Monospace',
      density:'Abstände',normal:'Normal',compact:'Kompakt',roomy:'Großzügig',radius:'Rundung',textScale:'Textgröße',
      texture:'Boardmuster',none:'Keins',dots:'Punkte',grid:'Raster',wall:'Hintergrundbild',overlay:'Foto abdunkeln',
      choose:'Foto wählen',remove:'Foto entfernen',profiles:'Meine Designs',themeName:'Designname',newProfile:'Design auswählen',
      saveProfile:'Zur Sammlung',removeProfile:'Aus Sammlung entfernen',transfer:'Designs übertragen',
      transferHint:'Die Datei enthält dein Design und das gewählte Foto, keine Notizen oder Passwörter. Für Android, Windows und Linux.',
      export:'Design exportieren',import:'Design importieren',cancel:'Abbrechen',apply:'Anwenden',invalid:'Design oder Bild konnte nicht gelesen werden.',
      badContrast:'Manche Farben erschweren das Lesen. Prüfe Haupttext und Schaltflächen.',
      saved:'Design gespeichert.',tooMany:'Profil nicht gespeichert. Prüfe den Namen und die Anzahl der Designs.',preparing:'Vorbereitung…',
      custom:'Mein Design',noteHint:'Einzelne Notizfarben bleiben erhalten. „Klassisch“ stellt die alte Ansicht wieder her.'
    },
    fr:{
      launch:'Apparence de FNS',title:'Ton style',subtitle:'Personnalise l’application et vois le résultat en direct.',
      presets:'Thèmes proposés',classic:'Classique',midnight:'Minuit',lavender:'Lavande',paper:'Papier',ocean:'Océan',forest:'Forêt',
      glass:'Verre',clear:'Fond transparent',opacity:'Opacité du fond',panels:'Opacité des panneaux',blur:'Flou',pure:'Sans fond',
      off:'Active le verre pour ce thème. Le texte et les notes restent opaques.',
      pending:'Vérification de la transparence…',desktop:'Le bureau est visible à travers la fenêtre.',wallpaper:'Le fond d’écran est visible derrière FNS.',
      local:'La fenêtre reste opaque. Le verre fonctionne dans FNS. Tu peux choisir une photo de fond.',
      web:'Dans le navigateur, seuls les calques de FNS sont transparents. Tu peux choisir une photo de fond.',
      filled:'La couleur masque le fond. Réduis son opacité pour voir à travers la fenêtre.',
      photo:'Ta photo est derrière le verre. Retire-la pour utiliser le fond de l’appareil.',
      reduced:'Le système limite la transparence. Tes réglages sont conservés.',
      panelBlur:'Le flou s’applique aux panneaux de FNS.',systemBlur:'Le système contrôle le flou derrière la fenêtre.',
      profileAdded:'Thème ajouté à la collection. Sélectionne « Appliquer » pour enregistrer.',
      saveFailed:'Enregistrement impossible. Réessaie ou annule les modifications.',
      badName:'60 caractères maximum, sans chevrons ni caractères de contrôle.',
      palette:'Palette',base:'Fond',panel:'Panneaux',card:'Cartes',text:'Texte',muted:'Légendes',
      accent:'Accent',onAccent:'Boutons',border:'Bordures',thread:'Liens',note:'Papier',
      layout:'Police et forme',font:'Police',system:'Système',montserrat:'Montserrat',serif:'Avec empattement',mono:'Chasse fixe',
      density:'Densité',normal:'Normale',compact:'Compacte',roomy:'Aérée',radius:'Arrondi',textScale:'Taille du texte',
      texture:'Motif du tableau',none:'Aucun',dots:'Points',grid:'Grille',wall:'Image de fond',overlay:'Assombrir la photo',
      choose:'Choisir une photo',remove:'Retirer la photo',profiles:'Mes thèmes',themeName:'Nom du thème',newProfile:'Choisir un thème',
      saveProfile:'Ajouter',removeProfile:'Retirer de la collection',transfer:'Transférer les thèmes',
      transferHint:'Le fichier contient le thème et la photo choisie, sans notes ni mots de passe. Compatible Android, Windows et Linux.',
      export:'Exporter le thème',import:'Importer le thème',cancel:'Annuler',apply:'Appliquer',invalid:'Lecture du thème ou de l’image impossible.',
      badContrast:'Certaines couleurs nuisent à la lisibilité. Vérifie le texte et les boutons.',
      saved:'Thème enregistré.',tooMany:'Profil non enregistré. Vérifie le nom et le nombre de thèmes.',preparing:'Préparation…',
      custom:'Mon thème',noteHint:'Les notes gardent leurs propres couleurs. Choisis « Classique » pour retrouver l’ancien style.'
    },
    zh:{
      launch:'FNS 外观',title:'你的风格',subtitle:'调整应用外观，即时查看效果。',
      presets:'预设主题',classic:'经典',midnight:'午夜',lavender:'薰衣草',paper:'纸张',ocean:'海洋',forest:'森林',
      glass:'玻璃',clear:'透明背景',opacity:'背景不透明度',panels:'面板不透明度',blur:'模糊',pure:'无填充',
      off:'为此主题启用玻璃效果。文字和笔记保持不透明。',
      pending:'正在检查窗口透明度…',desktop:'可以透过窗口看到桌面。',wallpaper:'可以在 FNS 后面看到系统壁纸。',
      local:'窗口不透明。玻璃效果仅在 FNS 内生效。可选择背景照片。',
      web:'在浏览器中，只有 FNS 内的图层透明。可选择背景照片。',
      filled:'填充色已遮住背景。降低不透明度即可透过窗口查看背景。',
      photo:'玻璃后面是你选的照片。移除照片即可使用设备背景。',
      reduced:'系统限制了透明效果。玻璃设置会保留。',
      panelBlur:'模糊效果应用于 FNS 内的面板。',systemBlur:'窗口后面的模糊效果由系统控制。',
      profileAdded:'主题已加入收藏。选择“应用”保存更改。',
      saveFailed:'无法保存主题。请重试或取消更改。',
      badName:'最多 60 个字符，不能包含尖括号或控制字符。',
      palette:'配色',base:'应用背景',panel:'面板',card:'卡片',text:'正文',muted:'次要文字',
      accent:'强调色',onAccent:'按钮文字',border:'边框',thread:'画板连线',note:'默认纸张',
      layout:'字体和形状',font:'字体',system:'系统',montserrat:'Montserrat',serif:'衬线体',mono:'等宽字体',
      density:'密度',normal:'标准',compact:'紧凑',roomy:'宽松',radius:'圆角',textScale:'文字大小',
      texture:'画板纹理',none:'无',dots:'点阵',grid:'网格',wall:'背景图片',overlay:'调暗照片',
      choose:'选择照片',remove:'移除照片',profiles:'我的主题',themeName:'主题名称',newProfile:'选择已保存的主题',
      saveProfile:'加入收藏',removeProfile:'移出收藏',transfer:'迁移主题',
      transferHint:'文件包含主题和所选照片，不包含笔记或密码。可在 Android、Windows 和 Linux 上使用。',
      export:'导出主题',import:'导入主题',cancel:'取消',apply:'应用',invalid:'无法读取主题或图片。',
      badContrast:'某些颜色可能不易辨认。请检查正文和按钮文字。',
      saved:'外观已保存。',tooMany:'无法保存主题。请检查名称和主题数量。',preparing:'正在准备…',
      custom:'我的主题',noteHint:'单独设置的笔记颜色保持不变。选择“经典”恢复原有外观。'
    },
    hi:{
      launch:'FNS का रूप',title:'अपना अंदाज़',subtitle:'ऐप का रूप बदलें और नतीजा तुरंत देखें।',
      presets:'तैयार थीम',classic:'क्लासिक',midnight:'आधी रात',lavender:'लैवेंडर',paper:'कागज़',ocean:'समुद्र',forest:'जंगल',
      glass:'काँच',clear:'पारदर्शी पृष्ठभूमि',opacity:'पृष्ठभूमि का रंग',panels:'पैनल का रंग',blur:'धुंधलापन',pure:'बिना रंग',
      off:'इस थीम में काँच का असर चालू करें। टेक्स्ट और नोट अपारदर्शी रहेंगे।',
      pending:'विंडो की पारदर्शिता जाँची जा रही है…',desktop:'विंडो के पीछे डेस्कटॉप दिख रहा है।',wallpaper:'FNS के पीछे सिस्टम का वॉलपेपर दिख रहा है।',
      local:'विंडो अपारदर्शी है। काँच का असर सिर्फ़ FNS में दिखेगा। आप पृष्ठभूमि में फ़ोटो लगा सकते हैं।',
      web:'ब्राउज़र में सिर्फ़ FNS की परतें पारदर्शी हैं। पृष्ठभूमि के लिए फ़ोटो चुन सकते हैं।',
      filled:'रंग से पृष्ठभूमि ढक गई है। पीछे देखने के लिए रंग की मात्रा घटाएँ।',
      photo:'काँच के पीछे आपकी फ़ोटो है। डिवाइस की पृष्ठभूमि देखने के लिए इसे हटाएँ।',
      reduced:'सिस्टम ने पारदर्शिता घटाई है। आपकी सेटिंग सहेजी रहेंगी।',
      panelBlur:'धुंधलापन FNS के पैनल पर लगेगा।',systemBlur:'विंडो के पीछे का धुंधलापन सिस्टम तय करता है।',
      profileAdded:'थीम संग्रह में जुड़ गई। बदलाव सहेजने के लिए “लागू करें” चुनें।',
      saveFailed:'थीम सहेजी नहीं गई। फिर कोशिश करें या बदलाव रद्द करें।',
      badName:'अधिकतम 60 अक्षर। कोणीय कोष्ठक और नियंत्रण चिह्न न डालें।',
      palette:'रंग',base:'ऐप का आधार',panel:'पैनल',card:'कार्ड',text:'मुख्य पाठ',muted:'सहायक पाठ',
      accent:'खास रंग',onAccent:'बटन का पाठ',border:'किनारे',thread:'बोर्ड की कड़ियाँ',note:'कागज़',
      layout:'फ़ॉन्ट और आकार',font:'फ़ॉन्ट',system:'सिस्टम',montserrat:'Montserrat',serif:'सेरिफ़',mono:'मोनोस्पेस',
      density:'घनत्व',normal:'सामान्य',compact:'सघन',roomy:'खुला',radius:'गोलाई',textScale:'पाठ का आकार',
      texture:'बोर्ड का पैटर्न',none:'कोई नहीं',dots:'बिंदु',grid:'ग्रिड',wall:'पृष्ठभूमि',overlay:'फ़ोटो गहरी करें',
      choose:'फ़ोटो चुनें',remove:'फ़ोटो हटाएँ',profiles:'मेरी थीम',themeName:'थीम का नाम',newProfile:'सहेजी थीम चुनें',
      saveProfile:'संग्रह में जोड़ें',removeProfile:'संग्रह से हटाएँ',transfer:'थीम ले जाएँ',
      transferHint:'फ़ाइल में थीम और चुनी गई फ़ोटो होगी, नोट और पासवर्ड नहीं। यह Android, Windows और Linux पर काम करती है।',
      export:'थीम निर्यात करें',import:'थीम आयात करें',cancel:'रद्द करें',apply:'लागू करें',invalid:'थीम या तस्वीर पढ़ी नहीं जा सकी।',
      badContrast:'कुछ रंगों से पढ़ना मुश्किल हो सकता है। मुख्य पाठ और बटन जाँचें।',
      saved:'रूप सहेजा गया।',tooMany:'प्रोफ़ाइल सहेजी नहीं गई। नाम और थीम की संख्या जाँचें।',preparing:'तैयारी हो रही है…',
      custom:'मेरी थीम',noteHint:'अलग-अलग नोट के रंग नहीं बदलेंगे। पुराना रूप वापस पाने के लिए “क्लासिक” चुनें।'
    },
    ja:{
      launch:'FNS の外観',title:'自分のスタイル',subtitle:'設定を変えると、すぐに見た目に反映されます。',
      presets:'テーマ一覧',classic:'クラシック',midnight:'真夜中',lavender:'ラベンダー',paper:'紙',ocean:'海',forest:'森',
      glass:'ガラス',clear:'透明な背景',opacity:'背景の不透明度',panels:'パネルの不透明度',blur:'ぼかし',pure:'塗りなし',
      off:'このテーマでガラス効果を有効にします。文字とノートは透明になりません。',
      pending:'ウィンドウの透明度を確認中…',desktop:'ウィンドウ越しにデスクトップが見えます。',wallpaper:'FNS の背後にシステムの壁紙が見えます。',
      local:'ウィンドウは不透明です。ガラス効果は FNS 内に適用されます。背景写真を選べます。',
      web:'ブラウザーでは FNS 内のレイヤーだけが透明です。背景写真を選べます。',
      filled:'塗りで背景が隠れています。不透明度を下げると背後が見えます。',
      photo:'選んだ写真がガラスの背後にあります。削除すると端末の背景を使用できます。',
      reduced:'システムが透明度を制限しています。ガラスの設定は保持されます。',
      panelBlur:'FNS 内のパネルにぼかしがかかります。',systemBlur:'ウィンドウの背後のぼかしはシステムによって決まります。',
      profileAdded:'コレクションに追加しました。「適用」で保存してください。',
      saveFailed:'テーマを保存できませんでした。もう一度試すか、変更を取り消してください。',
      badName:'山かっこと制御文字を使わず、60 文字以内で入力してください。',
      palette:'配色',base:'アプリ背景',panel:'パネル',card:'カード',text:'本文',muted:'補足',
      accent:'アクセント',onAccent:'ボタンの文字',border:'枠線',thread:'ボードの線',note:'用紙',
      layout:'書体と形',font:'フォント',system:'システム',montserrat:'Montserrat',serif:'セリフ',mono:'等幅',
      density:'間隔',normal:'標準',compact:'狭い',roomy:'広い',radius:'角の丸み',textScale:'文字サイズ',
      texture:'ボードの模様',none:'なし',dots:'ドット',grid:'方眼',wall:'背景画像',overlay:'写真を暗くする',
      choose:'写真を選択',remove:'写真を削除',profiles:'マイテーマ',themeName:'テーマ名',newProfile:'保存したテーマを選択',
      saveProfile:'コレクションに追加',removeProfile:'コレクションから削除',transfer:'テーマの移行',
      transferHint:'ファイルにはテーマと選んだ写真が含まれます。ノートやパスワードは含まれません。Android、Windows、Linux で使えます。',
      export:'テーマを書き出す',import:'テーマを読み込む',cancel:'キャンセル',apply:'適用',invalid:'テーマまたは画像を読み込めませんでした。',
      badContrast:'読みにくい色の組み合わせがあります。本文とボタンの文字を確認してください。',
      saved:'外観を保存しました。',tooMany:'設定を保存できません。名前とテーマ数を確認してください。',preparing:'準備中…',
      custom:'マイテーマ',noteHint:'個別のノートの色は変わりません。「クラシック」で元の見た目に戻せます。'
    },
    en:{
      launch:'FNS appearance',title:'Make it yours',subtitle:'Change the app and see your edits live.',
      presets:'Ready-made themes',classic:'Classic FNS',midnight:'Midnight',lavender:'Lavender',paper:'Paper',ocean:'Ocean',forest:'Forest',
      glass:'Glass',clear:'Transparent background',opacity:'Background fill',panels:'Panel fill',blur:'Blur',pure:'No fill',
      off:'Enable glass for this theme. Text and notes stay opaque.',
      pending:'Checking window transparency…',desktop:'The desktop is visible through this window.',wallpaper:'Your system wallpaper is visible behind FNS.',
      local:'The window is opaque. Glass works inside FNS. You can choose a background photo.',
      web:'Only the FNS layers are transparent in a browser. You can choose a background photo.',
      filled:'The fill covers the background. Reduce it to see through the window.',
      photo:'Your photo is behind the glass. Remove it to use the device background.',
      reduced:'The system has reduced transparency. Your glass settings are preserved.',
      panelBlur:'Blur applies to panels inside FNS.',systemBlur:'The system controls blur behind the window.',
      profileAdded:'Theme added to collection. Select Apply to save your changes.',
      saveFailed:'Could not save your theme. Try again or cancel your changes.',
      badName:'Use up to 60 characters without angle brackets or control characters.',
      palette:'Colours',base:'App background',panel:'Panels',card:'Cards',text:'Main text',muted:'Secondary text',
      accent:'Accent',onAccent:'Button text',border:'Borders',thread:'Board threads',note:'Default paper',
      layout:'Type and shape',font:'Font',system:'System',montserrat:'Montserrat',serif:'Serif',mono:'Monospace',
      density:'Density',normal:'Normal',compact:'Compact',roomy:'Roomy',radius:'Roundness',textScale:'Text size',
      texture:'Board texture',none:'None',dots:'Dots',grid:'Grid',wall:'Background image',overlay:'Image dimming',
      choose:'Choose photo',remove:'Remove photo',profiles:'My themes',themeName:'Theme name',newProfile:'Pick a saved theme',
      saveProfile:'Save to collection',removeProfile:'Remove from collection',transfer:'Move your themes',
      transferHint:'Theme files include your chosen photo, not notes or passwords. Use them on Android, Windows or Linux.',
      export:'Export theme',import:'Import theme',cancel:'Cancel',apply:'Apply',invalid:'Could not read the theme or image.',
      badContrast:'Some colours may be hard to read. Check the main text and button text.',
      saved:'Appearance saved.',tooMany:'Could not save this profile. Check the theme name and collection size.',preparing:'Preparing…',
      custom:'My theme',noteHint:'Individual note colours stay as they are. Switch to Classic to restore the previous look.'
    }
  };
  const labels=()=>site[document.documentElement.lang]||site.en;
  const L=k=>k==='classic'&&window.fnsWin.desktopSlim
    ?(labels().classic||site.en.classic)+' 4.0'
    :(labels()[k]||site.en[k]||k);
  const tones=['base','panel','card','text','muted','accent','onAccent','border','thread','note'];
  const settings={font:['system','montserrat','serif','mono'],density:['compact','normal','roomy'],texture:['none','dots','grid']};
  const faces={system:'system-ui,sans-serif',montserrat:'Montserrat,system-ui,sans-serif',serif:'Georgia,serif',mono:'ui-monospace,monospace'};
  const ranges={textScale:[85,135,1,'%'],radius:[0,28,1,'px'],overlay:[0,100,1,'%']};
  const el=(tag,id=null,cls=null)=>{const a=document.createElement(tag);if(id)a.id=id;if(cls)a.className=cls;return a;};
  const words=[];
  const tr=(node,key)=>{words.push([node,key]);node.textContent=L(key);return node;};
  const button=(key,fn,id=null)=>{
    const b=el('button',id);b.type='button';tr(b,key);b.addEventListener('click',fn);return b;
  };
  const launch=button('launch',open,'fnsThemeLaunch');launch.className='btn dim2';
  document.getElementById('setT').after(launch);
  const material=document.getElementById('fnsWindowMaterial');
  const materialLabel=document.getElementById('fnsMaterialLabel');
  const materialStatus=document.getElementById('fnsMaterialStatus');
  const materialWords={
    ru:['Материал интерфейса','Обычный','Матовое стекло','Непрозрачные панели. Фон остаётся.'],
    be:['Матэрыял інтэрфейсу','Звычайны','Матавае шкло','Непразрыстыя панэлі. Фон захоўваецца.'],
    en:['Interface material','Solid','Frosted glass','Opaque panels. Your background is kept.'],
    de:['Oberflächenmaterial','Einfarbig','Mattglas','Deckende Flächen. Der Hintergrund bleibt erhalten.'],
    fr:['Matériau de l’interface','Opaques','Verre dépoli','Panneaux opaques. Le fond est conservé.'],
    zh:['界面材质','不透明','磨砂玻璃','面板不透明，保留背景。'],
    hi:['इंटरफ़ेस की सतह','ठोस','धुँधला काँच','अपारदर्शी पैनल। पृष्ठभूमि बनी रहती है।'],
    ja:['画面の質感','不透明','すりガラス','パネルは不透明です。背景はそのままです。']
  };
  const wordsForMaterial=()=>materialWords[document.documentElement.lang]||materialWords.en;
  const desktopStatus={
    ru:['Windows управляет видимостью окон за FNS.','Системное стекло недоступно. Окно непрозрачно.'],
    be:['Windows кіруе бачнасцю вокнаў за FNS.','Сістэмнае шкло недаступнае. Акно непразрыстае.'],
    en:['Windows controls what is visible behind FNS.','System glass is unavailable. The window stays opaque.'],
    de:['Windows steuert, was hinter FNS sichtbar ist.','Systemglas ist nicht verfügbar. Das Fenster bleibt undurchsichtig.'],
    fr:['Windows détermine ce qui est visible derrière FNS.','Le verre système est indisponible. La fenêtre reste opaque.'],
    zh:['FNS 后方的可见内容由 Windows 控制。','系统玻璃不可用。窗口保持不透明。'],
    hi:['FNS के पीछे क्या दिखेगा, यह Windows तय करता है।','सिस्टम ग्लास उपलब्ध नहीं है। विंडो अपारदर्शी रहेगी।'],
    ja:['FNS の背後に見える内容は Windows が制御します。','システムのすりガラスは利用できません。ウィンドウは不透明なままです。']
  };
  const FROST=Object.freeze({fill:22,panels:94,blur:18});
  function requestedMaterial(){
    if(window.fnsWin.desktopSlim)return 'solid';
    const saved=db?.settings?.windowMaterial;
    if(saved==='solid'||saved==='frosted')return saved;
    // Preserve the intent of old glass preferences without applying their
    // old alpha values to the app. A theme takes priority over Classic.
    return (rendered?rendered.glass?.enabled:db?.settings?.glassTheme===true)?'frosted':'solid';
  }
  function nativeIntent(){
    return db?.settings?.windowMaterial==='frosted'&&db.settings.windowMaterialBackdrop===true;
  }
  material.addEventListener('change',()=>{
    if(!started||!db||!['solid','frosted'].includes(material.value))return;
    if(db.settings.windowMaterial!==material.value){
      db.settings.windowMaterial=material.value;
      // A portable material changes the appearance but never grants the
      // optional native backdrop permission on a different device.
      if(window.fnsWin.native&&material.value==='frosted')db.settings.windowMaterialBackdrop=true;
      else delete db.settings.windowMaterialBackdrop;
      persistDb();updateGlass();
    }
  });
  const fields={}; const colors={}; const presets={};
  let draft=null, editing=null, working=false, committing=false, epoch=0, rendered=null, installed=null;
  let ui;
  const defaultState=()=>({active:null,profiles:[]});
  function stored(){
    try{return C.normalizeState(db?.settings?.designTheme);}catch(_){return defaultState();}
  }
  function clone(t){return t===null?null:JSON.parse(JSON.stringify(t));}
  function custom(){return draft || (draft=clone(C.presets.midnight));}
  function safe(t){return t===null?null:C.normalizeTheme({...t,name:t.name?.trim()||L('custom')});}
  function luminance(hex){
    const c=hex.slice(1).match(/../g).map(s=>{const v=parseInt(s,16)/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});
    return .2126*c[0]+.7152*c[1]+.0722*c[2];
  }
  function contrast(a,b){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
  function lowContrast(c){
    return !!c&&Math.min(contrast(c.text,c.base),contrast(c.text,c.card),contrast(c.text,c.panel),
      contrast(c.muted,c.panel),contrast(c.onAccent,c.accent))<4.5;
  }
  function ink(hex){return contrast(hex,'#ffffff')>=contrast(hex,'#131020')?'#ffffff':'#131020';}
  function css(k,v){if(v==null)root.style.removeProperty('--fns-design-'+k);else root.style.setProperty('--fns-design-'+k,v);}
  const props=[...tones.map(t=>t==='onAccent'?'on-accent':t),'radius','scale','font','gap','row','scheme','photo','tint','board-pattern','note-ink','rules'];
  // A web backdrop-filter cannot expose another window. Negotiate the
  // compositor independently and only after a validated theme requests it.
  const reduced=matchMedia('(prefers-reduced-transparency: reduce), (forced-colors: active)');
  let glassId=0,glassKey='off',glassTimer,hostResult=null;
  const rgba=(hex,percent)=>percent===0?'transparent':
    'rgba('+hex.slice(1).match(/../g).map(s=>parseInt(s,16)).join(',')+','+percent/100+')';
  function glassStatus(){
    const on=requestedMaterial()==='frosted', behind=root.hasAttribute('data-fns-background-desktop');
    const localPhoto=!behind&&(!!rendered?.background||root.hasAttribute('data-fns-wallpaper'));
    let mode='off',hint='';
    if(on){
      if(reduced.matches)mode='reduced';
      else if(localPhoto)mode='photo';
      else if(root.hasAttribute('data-fns-background-preset'))mode='preset';
      else if(!behind&&root.hasAttribute('data-fns-wallpaper-loading'))mode='pending';
      else if(!window.fnsWin.native)mode='web';
      else if(!nativeIntent())mode='local';
      else if(hostResult===null)mode='pending';
      else if(hostResult?.supported===true&&hostResult.enabled===true&&(!behind||hostResult.desktop===true)){
        mode=window.fnsWin.platform==='android'?'wallpaper':'desktop';
        hint=' '+L(hostResult.blur===true?'systemBlur':'panelBlur');
      }else mode='local';
    }
    const hasNativeBackdrop=mode==='desktop'||mode==='wallpaper';
    root.toggleAttribute('data-fns-native-transparent',hasNativeBackdrop);
    root.toggleAttribute('data-fns-desktop-acrylic',behind&&hasNativeBackdrop&&hostResult?.desktop===true);
    if(on&&!reduced.matches)root.dataset.fnsWindow=mode;
    else delete root.dataset.fnsWindow;
    material.value=on?'frosted':'solid';
    const localDesktopWords=desktopStatus[document.documentElement.lang]||desktopStatus.en;
    const text=behind&&mode==='desktop'?localDesktopWords[0]:
      behind&&mode==='local'?localDesktopWords[1]:
      mode==='off'?wordsForMaterial()[3]:L(mode==='preset'?'local':mode)+hint;
    if(materialStatus.textContent!==text)materialStatus.textContent=text;
  }
  function updateGlass(force=false){
    window.fnsWallpaper?.syncPreset(false);
    const material=requestedMaterial(),active=material==='frosted'&&!reduced.matches;
    const behind=root.hasAttribute('data-fns-background-desktop');
    const previous=root.dataset.fnsMaterial,wasFlat=root.hasAttribute('data-fns-flat');
    root.dataset.fnsMaterial=material;
    root.toggleAttribute('data-fns-clear',active);
    root.toggleAttribute('data-fns-flat',reduced.matches);
    document.body.dataset.fnsGlass=String(active&&!rendered);
    if((previous!==material||wasFlat!==reduced.matches)&&db)applyAppearance();
    const c=rendered?.colors||C.presets.glass.colors;
    css('glass-fill',active?rgba(c.base,FROST.fill):null);
    css('glass-panel',active?rgba(c.panel,FROST.panels):null);
    css('glass-card',active?rgba(c.card,98):null);
    css('glass-blur',active?FROST.blur+'px':null);
    css('glass-filter',active?'blur('+FROST.blur+'px)':'none');
    css('glass-shadow',active?ink(c.text):null);
    // Migrating an old Classic preference or importing a palette must not
    // newly expose other apps behind a window. Only the new preset can.
    const localBackdrop=!!rendered?.background||root.matches('[data-fns-wallpaper],[data-fns-background-preset],[data-fns-wallpaper-loading]');
    const enabled=active&&nativeIntent()&&(behind||!localBackdrop)&&window.fnsWin.native;
    const blur=enabled?FROST.blur:0,key=enabled?(behind?'desktop':'on'):'off';
    if(key===glassKey&&(!force||!enabled)){glassStatus();return;}
    clearTimeout(glassTimer);
    const id=++glassId;
    glassKey=key;hostResult=null;glassStatus();
    const send=async(attempt=0)=>{
      let result;
      try{result=await window.fnsWin.setGlass(enabled,blur,enabled&&behind);}
      catch(e){
        // Only replay rejected, idempotent window requests, never saves or
        // exports. A newer preview, cancellation or display change wins.
        if(id===glassId&&e.message==='FNS: queue busy'&&attempt<2){
          glassTimer=setTimeout(()=>send(attempt+1),120*(attempt+1));return;
        }
        result=false;
      }
      if(id!==glassId)return;
      hostResult=result||false;glassStatus();
    };
    void send();
  }
  document.addEventListener('fns-wallpaper-change',()=>updateGlass(true));
  reduced.addEventListener('change',()=>updateGlass(true));
  window.fnsWin.onGlassChanged(()=>updateGlass(true));
  function display(theme){
    const previous=rendered,t=safe(theme);rendered=t;root.toggleAttribute('data-fns-design-photo',!!t?.background);
    root.toggleAttribute('data-fns-low-contrast',lowContrast(t?.colors));
    if(!t){delete root.dataset.fnsDesign;delete root.dataset.fnsDensity;for(const k of props)css(k,null);}
    else {
      root.dataset.fnsDesign='custom';root.dataset.fnsDensity=t.density;
      for(const k of tones)css(k==='onAccent'?'on-accent':k,t.colors[k]);
      css('radius',t.radius+'px');css('scale',String(t.textScale/100));css('font',faces[t.font]);
      css('gap',{compact:'6px',normal:'11px',roomy:'17px'}[t.density]);
      css('row',{compact:'68px',normal:'84px',roomy:'106px'}[t.density]);
      css('scheme',luminance(t.colors.base)>.34?'light':'dark');
      if(previous?.background!==t.background)css('photo',t.background?'url("'+t.background+'")':null);
      css('tint',t.background?'rgba(0,0,0,'+t.overlay/100+')':'transparent');
      css('note-ink',ink(t.colors.note));
      css('rules','repeating-linear-gradient(to bottom,transparent 0 38px,color-mix(in srgb,var(--des-note) 82%,var(--fns-design-note-ink)) 38px 39px)');
      const cell='color-mix(in srgb,'+t.colors.border+' 55%,transparent)';
      css('board-pattern',t.texture==='dots'?'radial-gradient('+cell+' 1.1px,transparent 1.7px)':
        t.texture==='grid'?'linear-gradient('+cell+' 1px,transparent 1px),linear-gradient(90deg,'+cell+' 1px,transparent 1px)':'none');
    }
    window.fnsWallpaper?.syncPreset(false);
    updateGlass();
    if(previous?.colors.thread!==t?.colors.thread&&typeof applyThread==='function'&&db)applyThread();
  }
  function section(key,parent,wide=false){
    const a=el('section',null,'dt-card'+(wide?' dt-wide':''));a.append(tr(el('h3'),key));parent.append(a);return a;
  }
  function setting(key,control,host){
    const r=el('label',null,'dt-control');r.append(tr(el('span'),key),control);host.append(r);
    return r;
  }
  function range(key,host){
    const a=el('input');a.type='range';a.dataset.themeField=key;
    [a.min,a.max,a.step]=ranges[key].slice(0,3);
    const row=setting(key,a,host),o=el('span',null,'dt-value');
    a.id='fnsTheme-'+key;row.htmlFor=a.id;o.setAttribute('aria-hidden','true');
    row.insertBefore(o,a);row.classList.add('dt-range');
    const showValue=()=>{o.textContent=a.value+ranges[key][3];a.setAttribute('aria-valuetext',o.textContent);};
    fields[key]={input:a,showValue};
    a.addEventListener('input',()=>{
      const t=custom();
      t[key]=Number(a.value);
      showValue();changed();
    });
  }
  function fileControl(id,type,accept,host,onFile){
    const wrap=el('div',id,'dt-actions'),f=el('input');f.type='file';f.accept=accept;f.hidden=true;
    const b=button(type,()=>f.click());wrap.append(b,f);host.append(wrap);
    f.addEventListener('change',()=>{const file=f.files?.[0];f.value='';if(file)onFile(file);});return wrap;
  }
  function build(){
    const d=el('dialog','fnsThemeDialog');d.setAttribute('aria-labelledby','fnsThemeTitle');
    const head=el('div',null,'dt-head'),title=el('div');title.append(tr(el('span',null,'dt-kicker'),'launch'),tr(el('h2','fnsThemeTitle'),'title'));
    head.append(title,button('cancel',discard,'fnsThemeCancel'));d.append(head);
    const body=el('div',null,'dt-body');d.append(body);
    const pre=section('presets',body,true),choices=el('div',null,'dt-presets');
    pre.append(tr(el('p'),'subtitle'),choices);
    presets.classic=button('classic',()=>{draft=null;refresh();},'fnsThemeClassic');
    choices.append(presets.classic);
    for(const key of Object.keys(C.presets).filter(key=>key!=='glass')){
      const b=button(key,()=>{draft=clone(C.presets[key]);refresh();});b.dataset.themePreset=key;
      const c=C.presets[key].colors;b.style.setProperty('--swatch',c.base);b.style.setProperty('--spot',c.accent);
      presets[key]=b;choices.append(b);
    }
    const palette=section('palette',body), grid=el('div',null,'dt-palette');
    palette.append(grid);const warn=tr(el('p',null,'dt-warning'),'badContrast');palette.append(warn);
    for(const key of tones){
      const a=el('input');a.type='color';a.dataset.themeColor=key;colors[key]=a;setting(key,a,grid);
      a.addEventListener('input',()=>{custom().colors[key]=a.value;changed();});
    }
    const shape=section('layout',body);
    for(const [key,options] of Object.entries(settings)){
      const s=el('select');s.dataset.themeField=key;fields[key]={input:s};
      for(const value of options){const o=tr(el('option'),value);o.value=value;s.append(o);}
      s.addEventListener('change',()=>{custom()[key]=s.value;changed();});setting(key,s,shape);
    }
    for(const key of ['radius','textScale'])range(key,shape);
    shape.append(tr(el('p'),'noteHint'));
    const photo=section('wall',body), picture=el('div',null,'dt-backdrop-preview');photo.append(picture);
    range('overlay',photo);
    const pa=fileControl('fnsThemeBackground','choose','image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp',photo,loadPhoto);
    const remove=button('remove',()=>{if(draft){draft.background=null;refresh();}});pa.append(remove);
    const collection=section('profiles',body);
    const name=el('input','fnsThemeName');name.type='text';name.maxLength=120;name.autocomplete='off';
    name.addEventListener('input',()=>{
      const points=Array.from(name.value.normalize('NFC'));
      if(points.length>60)name.value=points.slice(0,60).join('');
      const value=name.value.trim().normalize('NFC');
      try{if(value)C.normalizeTheme({name:value});}
      catch(_){name.setCustomValidity(L('badName'));notice('badName');return;}
      name.setCustomValidity('');notice('');custom().name=value;changed();
    });
    const saveLine=el('div',null,'dt-title-field');saveLine.append(name,button('saveProfile',saveProfile,'fnsThemeSaveProfile'));
    const line=el('div',null,'dt-profile-line'), picker=el('select','fnsThemeProfiles');
    picker.addEventListener('change',()=>{const p=editing.profiles.find(x=>x.id===picker.value);if(p){draft=clone(p.theme);refresh(p.id);}});
    line.append(picker,button('removeProfile',removeProfile,'fnsThemeRemoveProfile'));collection.append(saveLine,line);
    const transfer=section('transfer',body,true), media=el('div',null,'dt-actions');transfer.append(tr(el('p'),'transferHint'),media);
    fileControl('fnsThemeImport','import','.json,.txt,.fns-theme,application/json,text/plain',media,loadTheme);
    media.append(button('export',exportTheme,'fnsThemeExport'));
    const foot=el('div',null,'dt-foot'),status=el('output','fnsThemeStatus');status.setAttribute('role','status');
    const apply=button('apply',commit,'fnsThemeApply');
    foot.append(status,apply);d.append(foot);
    d.addEventListener('cancel',e=>{e.preventDefault();discard();});
    d.addEventListener('close',()=>{if(!d.open&&editing)cancelState();});
    document.body.append(d);
    ui={d,body,warn,picture,remove,name,picker,status,apply};
  }
  function updateLabels(){
    for(const [node,key] of words)node.textContent=L(key);
    const [label,solid,frosted]=wordsForMaterial();
    materialLabel.textContent=label;
    material.options[0].textContent=solid;material.options[1].textContent=frosted;
    if(ui){ui.name.placeholder=L('themeName');ui.name.setAttribute('aria-label',L('themeName'));ui.picker.setAttribute('aria-label',L('profiles'));}
    glassStatus();
  }
  function notice(k){ui.status.textContent=k?L(k):'';}
  function busy(on){
    working=on;ui.apply.disabled=on;ui.body.inert=on;
    document.getElementById('fnsThemeExport').disabled=on||!draft;
    document.getElementById('fnsThemeSaveProfile').disabled=on;
  }
  function changed(){
    try{display(draft);ui.warn.hidden=!root.hasAttribute('data-fns-low-contrast');
      // Bad palette choices must not hide Cancel, Apply or the reset preset.
      ui.d.classList.toggle('dt-contrast',!ui.warn.hidden);
      const active=rendered&&!rendered.background?JSON.stringify(rendered):null;
      for(const [key,b] of Object.entries(presets))b.setAttribute('aria-pressed',String(key==='classic'?!draft:
        active!==null&&active===JSON.stringify(C.normalizeTheme(C.presets[key]))));
      document.getElementById('fnsThemeExport').disabled=working||!draft;
    }catch(_){notice('invalid');}
  }
  function refresh(id=''){
    const t=draft||C.presets.midnight;
    for(const key of tones)colors[key].value=t.colors[key];
    for(const [key,f] of Object.entries(fields)){
      f.input.value=t[key];f.showValue?.();
    }
    ui.name.setCustomValidity('');ui.name.value=draft?.name||'';
    ui.picture.style.backgroundImage=t.background?'url("'+t.background+'")':'none';ui.picture.hidden=!t.background;
    ui.remove.disabled=!t.background;
    fields.overlay.input.disabled=!t.background;
    ui.picker.replaceChildren(new Option(L('newProfile'),''));
    for(const p of editing.profiles)ui.picker.add(new Option(p.name,p.id));
    ui.picker.value=id;
    document.getElementById('fnsThemeRemoveProfile').disabled=!ui.picker.value;
    notice('');changed();
  }
  function open(){
    if(!started||!db||ui?.d.open)return;
    if(!ui)build();
    editing=stored();draft=clone(editing.active);epoch++;
    updateLabels();busy(false);refresh();
    document.getElementById('themePanel').classList.remove('show');
    ui.d.showModal();ui.d.scrollTop=0;
  }
  function cancelState(){epoch++;editing=null;draft=null;display(stored().active);}
  function closeEditor(){
    ui.d.close();
    if(!started)return;
    const opener=document.getElementById(document.body.classList.contains('inhub')?'themeBtnHub':'themeBtn');
    const shown=opener?.getClientRects().length&&getComputedStyle(opener).visibility==='visible';
    (shown?opener:document.getElementById('fnsSidebarHandle')||document.getElementById('navToggle'))?.focus({preventScroll:true});
  }
  function discard(){if(!ui?.d.open)return false;if(committing)return true;cancelState();closeEditor();return true;}
  window.fnsWin.onBack(discard);
  async function commit(){
    if(working||!editing||!ui.name.reportValidity())return;
    let active;
    try{active=safe(draft);}catch(_){notice('invalid');return;}
    const before=db.settings.designTheme, generation=epoch;
    let updated;try{updated=C.normalizeState({active,profiles:editing.profiles});}catch(_){notice('tooMany');return;}
    if(active===null&&!updated.profiles.length)delete db.settings.designTheme;else db.settings.designTheme=updated;
    persistDb();busy(true);committing=true;
    try{
      await flushDb();
      if(generation!==epoch)return;
      editing=null;draft=null;installed=updated.active;display(installed);closeEditor();
    }catch(_){
      if(generation!==epoch)return;
      if(before===undefined)delete db.settings.designTheme;else db.settings.designTheme=before;
      persistDb();notice('saveFailed');
    }finally{committing=false;if(generation===epoch)busy(false);}
  }
  function saveProfile(){
    if(working||!editing||!ui.name.reportValidity())return;
    const name=ui.name.value.trim().normalize('NFC')||draft?.name||L('custom');
    const p=editing.profiles.find(x=>x.name===name);
    const id=p?.id||'theme-'+(globalThis.crypto?.randomUUID?.()||Date.now().toString(36));
    try{
      draft={...custom(),name};editing=C.saveProfile(editing,id,name,safe(draft));refresh(id);
      notice('profileAdded');
    }catch(_){notice('tooMany');}
  }
  function removeProfile(){
    if(!editing||!ui.picker.value)return;
    editing=C.removeProfile(editing,ui.picker.value);refresh();
  }
  async function loadPhoto(f){
    if(working||!editing)return;
    const g=epoch;busy(true);notice('preparing');
    let url;
    try{
      if(f.size>16*1024*1024||!(/^(?:image\/(?:png|jpeg|webp))$/.test(f.type)||(!f.type&&/\.(?:png|jpe?g|webp)$/i.test(f.name))))throw Error();
      const source=C.sourceImageInfo(new Uint8Array(await f.slice(0,C.MAX_SOURCE_HEADER).arrayBuffer()));
      if(!source || (f.type&&f.type!==source.mime))throw Error();
      if(g!==epoch||!editing)return;
      url=URL.createObjectURL(f);const image=new Image();
      await new Promise((ok,no)=>{const timer=setTimeout(no,8000);image.onload=()=>{clearTimeout(timer);ok();};image.onerror=()=>{clearTimeout(timer);no();};image.src=url;});
      const w=image.naturalWidth,h=image.naturalHeight;if(!w||!h||w*h>32e6)throw Error();
      if(g!==epoch||!editing)return;
      const cap=C.MAX_IMAGE_BYTES||320*1024;
      for(const length of [1600,1200,900,650]){
        const s=Math.min(1,length/Math.max(w,h)), canvas=el('canvas');
        canvas.width=Math.max(1,Math.round(w*s));canvas.height=Math.max(1,Math.round(h*s));
        const ctx=canvas.getContext('2d');ctx.fillStyle=custom().colors.base;ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
        for(const q of [.86,.73,.60]){
          const bg=canvas.toDataURL('image/jpeg',q);
          if(Math.floor((bg.length-23)*3/4)>cap)continue;
          if(g!==epoch||!editing)return;
          draft=safe({...custom(),background:bg});refresh();return;
        }
      }
      throw Error();
    }catch(_){if(g===epoch)notice('invalid');}
    finally{if(url)URL.revokeObjectURL(url);if(g===epoch)busy(false);}
  }
  function unwrap(text){
    const clean=text.replace(/^\uFEFF/,'').trim();
    return /^FNS Theme\r?\n/.test(clean)?clean.replace(/^FNS Theme\r?\n/,'').trim():clean;
  }
  async function loadTheme(file){
    if(working||!editing)return;
    const g=epoch;busy(true);notice('preparing');
    try{
      if(!file.size||file.size>524288)throw Error();
      const value=C.parseTheme(unwrap(await file.text()));
      if(g!==epoch||!editing)return;
      draft=value;refresh();
    }catch(_){if(g===epoch)notice('invalid');}
    finally{if(g===epoch)busy(false);}
  }
  async function exportTheme(){
    if(working||!editing||!ui.name.reportValidity())return;
    const g=epoch;busy(true);
    try{
      // The portable theme is data, never script or CSS. TXT uses the same
      // save dialog on all three native hosts; browser mode gets raw JSON.
      const text=JSON.stringify(JSON.parse(C.serializeTheme(draft)));
      if(new Blob([text]).size>500000)throw Error();
      if(window.fnsWin.native){
        const html='<pre>'+text.replace(/[&<>]/g,t=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[t]))+'</pre>';
        await window.fnsWin.export('FNS.fns-theme',{title:'FNS Theme',notes:[{html}]},'txt');
      }else{
        const a=el('a'),url=URL.createObjectURL(new Blob([text],{type:'application/json'}));
        a.href=url;a.download='FNS.fns-theme.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
      }
    }catch(_){if(g===epoch)notice('invalid');}
    finally{if(g===epoch)busy(false);}
  }
  window.fnsDesign=Object.freeze({
    refresh(){updateLabels();if(db){installed=stored().active;display(installed);}},
    refreshMaterial(){updateGlass();},
    thread(){return rendered?.colors.thread||null;},
    browserPalette(){const c=installed?.colors;return c?[c.base,c.panel,c.accent]:['','',''];}
  });
  updateLabels();
  const locale=new MutationObserver(updateLabels);
  locale.observe(root,{attributes:true,attributeFilter:['lang']});
})();
