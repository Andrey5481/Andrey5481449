
<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SportWire Studio</title>
<link rel="stylesheet" href="css/app.css">
</head>
<body>
<div id="app">

  <header class="topbar">
    <button class="icon-btn" id="btnLeftToggle" title="Компоненты — показать/скрыть панель">
      <svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
    </button>
    <div class="brand">
      <svg class="logo" viewBox="0 0 40 40" aria-hidden="true">
        <rect x="1" y="1" width="38" height="38" rx="10" fill="#12181f" stroke="#2b3948"/>
        <path d="M9 14h7l4 12h11" fill="none" stroke="#ff7a1a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="9" cy="14" r="2.6" fill="#ff7a1a"/>
        <circle cx="31" cy="26" r="2.6" fill="#31d0aa"/>
        <path d="M9 26h6M25 14h6" stroke="#3d5063" stroke-width="2" stroke-linecap="round"/>
      </svg>
      <div class="brand-text">
        <span class="brand-name">SportWire</span>
        <span class="brand-sub">Studio · схемы электропроводок</span>
      </div>
    </div>

    <input id="projTitle" class="proj-title" value="Новый проект" spellcheck="false" title="Название проекта">

    <div class="view-switch" role="tablist" aria-label="Вид проекта">
      <button class="view-btn active" data-view="schem">Схема</button>
      <button class="view-btn" data-view="harness">Жгуты</button>
    </div>

    <div class="tb-group">
      <button class="icon-btn" id="btnNew" title="Новый проект (Ctrl+N)">
        <svg viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>
      </button>
      <button class="icon-btn" id="btnOpen" title="Открыть проект (Ctrl+O)">
        <svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>
      </button>
      <button class="icon-btn" id="btnSave" title="Сохранить проект (Ctrl+S)">
        <svg viewBox="0 0 24 24"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/></svg>
      </button>
      <span class="tb-sep"></span>
      <button class="icon-btn" id="btnUndo" title="Отменить (Ctrl+Z)">
        <svg viewBox="0 0 24 24"><path d="M9 14 4 9l5-5"/><path d="M4 9h11a4 4 0 0 1 0 8h-1"/></svg>
      </button>
      <button class="icon-btn" id="btnRedo" title="Повторить (Ctrl+Y)">
        <svg viewBox="0 0 24 24"><path d="m15 14 5-5-5-5"/><path d="M20 9H9a4 4 0 0 0 0 8h1"/></svg>
      </button>
    </div>

    <div class="spacer"></div>

    <div class="tb-group">
      <button class="icon-btn" id="btnChecksTop" title="Проверки">
        <svg viewBox="0 0 24 24"><path d="M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>
      </button>
      <button class="icon-btn" id="btnSpecTop" title="Спецификация">
        <svg viewBox="0 0 24 24"><path d="M8 6h11M8 12h11M8 18h11"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/></svg>
      </button>
    </div>

    <div class="tb-group zoom-group">
      <button class="icon-btn small" id="btnZoomOut" title="Уменьшить">
        <svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg>
      </button>
      <button class="zoom-val" id="zoomVal" title="Сбросить масштаб">100%</button>
      <button class="icon-btn small" id="btnZoomIn" title="Увеличить">
        <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>
      </button>
      <button class="icon-btn small" id="btnFit" title="Показать всё (0)">
        <svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>
      </button>
    </div>

    <div class="tb-group export-group">
      <button class="btn ghost" id="btnPng" title="Экспорт схемы в PNG">PNG</button>
      <button class="btn ghost" id="btnPdf" title="Экспорт схемы в PDF">PDF</button>
      <button class="icon-btn" id="btnPrint" title="Печать (Ctrl+P)">
        <svg viewBox="0 0 24 24"><path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="7" rx="1"/></svg>
      </button>
    </div>
  </header>

  <main class="layout">
    <aside class="side left">
      <div class="side-tabs">
        <button class="side-tab active" data-tab="lib">Компоненты</button>
        <button class="side-tab" data-tab="wires">Провода</button>
        <button class="side-tab" data-tab="devices">Устройства</button>
      </div>
      <div class="search-row">
        <svg viewBox="0 0 24 24" class="search-ico"><circle cx="11" cy="11" r="7"/><path d="m16.5 16.5 4 4"/></svg>
        <input id="search" placeholder="Поиск компонента" spellcheck="false">
      </div>
      <div id="palette" class="palette scroll"></div>
    </aside>

    <section class="canvas-wrap" id="canvasWrap">
      <svg id="board">
        <defs>
          <pattern id="gridMinor" width="20" height="20" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="1" fill="#1b2530"/>
          </pattern>
          <pattern id="gridMajor" width="100" height="100" patternUnits="userSpaceOnUse">
            <rect width="100" height="100" fill="url(#gridMinor)"/>
            <path d="M0 0H100M0 0V100" stroke="#141c25" stroke-width="1"/>
          </pattern>
        </defs>
        <g id="viewport">
          <rect id="gridRect" x="-6000" y="-6000" width="12000" height="12000" fill="url(#gridMajor)"/>
          <g id="layerWires"></g>
          <g id="layerComps"></g>
          <g id="layerOverlay"></g>
        </g>
      </svg>

      <div class="empty-state" id="emptyState">
        <div class="empty-card">
          <div class="empty-badge">SportWire Studio</div>
          <h1>Схема электропроводки<br>спортивного автомобиля</h1>
          <p>Создайте собственный компонент в панели «Компоненты» (иконка ☰ слева вверху) или добавьте устройство PDM30 / G4X Fury во вкладке «Устройства» — контакты соединяются проводами с цветовой маркировкой и сечением.</p>
          <div class="empty-actions">
            <button class="btn ghost" id="btnBlank">Начать с пустого листа</button>
          </div>
          <div class="empty-hints">
            <span><b>Пробел</b> панорама</span><span><b>Колесо</b> масштаб</span><span><b>Двойной клик</b> по проводу — изгиб</span>
          </div>
        </div>
      </div>

      <div class="wire-hint" id="wireHint" hidden>Тяните провод: кликните по контакту назначения · <b>Esc</b> отмена</div>
    </section>

    <aside class="side right">
      <div class="side-tabs">
        <button class="side-tab active" data-tab="props">Свойства</button>
        <button class="side-tab" data-tab="checks">Проверки</button>
        <button class="side-tab" data-tab="spec">Спецификация</button>
      </div>
      <div id="inspector" class="inspector scroll"></div>
    </aside>
  </main>

  <footer class="statusbar">
    <div class="status-left">
      <span id="statCoords">x 0 · y 0</span>
      <span class="dot-sep"></span>
      <span id="statCounts">0 компонентов · 0 проводов</span>
    </div>
    <div class="status-right">
      <span id="statSave" class="save-ind">Автосохранение включено</span>
      <span class="dot-sep"></span>
      <span id="statZoom">100%</span>
    </div>
  </footer>
</div>

<div id="typeModal" class="modal" hidden>
  <div class="modal-card">
    <h3>Свой компонент</h3>
    <p class="modal-sub">На схеме будет компактная иконка и таблица контактов. Названия контактов можно переименовать у каждого экземпляра.</p>
    <label>Название</label>
    <input id="typeName" class="input" placeholder="Разъём DT8">
    <label>Префикс обозначения</label>
    <input id="typePrefix" class="input" value="X">
    <label>Категория</label>
    <select id="typeCat" class="input">
      <option value="Питание">Питание</option>
      <option value="Коммутация">Коммутация</option>
      <option value="Управление">Управление</option>
      <option value="Исполнители">Исполнители</option>
      <option value="Датчики">Датчики</option>
      <option value="Пассивные элементы">Пассивные элементы</option>
      <option value="Соединитель">Соединитель</option>
      <option value="Пользовательские" selected>Пользовательские</option>
    </select>
    <div class="row2">
      <div class="field"><label>Количество контактов</label><input id="typeCount" class="input" type="number" min="1" max="60" value="4"></div>
      <div class="field"><label>Нумерация</label>
        <select id="typeNumMode" class="input">
          <option value="num" selected>Цифры (1, 2, 3…)</option>
          <option value="upper">Буквы (A, B, C…)</option>
          <option value="lower">Буквы (a, b, c…)</option>
        </select>
      </div>
    </div>
    <label>Названия контактов — по одному в строке (без номеров)</label>
    <textarea id="typePins" class="textarea" rows="6" spellcheck="false" placeholder="12+&#10;GND&#10;CAN-H"></textarea>

    <label>Фото разъёма</label>
    <div class="photo-row">
      <button class="btn ghost" id="typePhotoBtn">Загрузить фото</button>
      <button class="btn ghost" id="typePhotoClear" hidden>Убрать</button>
      <input type="file" id="typePhoto" accept="image/*" hidden>
    </div>
    <img id="typePhotoPrev" class="photo-prev" alt="" hidden>

    <div class="row2" style="margin-top:10px">
      <div class="field"><label>Рядов</label><input id="typeRows" class="input" type="number" min="1" max="10" value="1"></div>
      <div class="field"><label>Контактов в ряду</label><input id="typeCols" class="input" type="number" min="1" max="20" value="4"></div>
    </div>
    <div class="pinout-head"><span>2D-распиновка</span><button class="btn ghost" id="typeFlip">Вид: спереди</button></div>
    <div class="pinout-preview" id="typePinout"></div>

    <div class="modal-actions">
      <button class="btn ghost" id="typeCancel">Отмена</button>
      <button class="btn primary" id="typeCreate">Создать</button>
    </div>
  </div>
</div>

<div id="printSheet" aria-hidden="true"></div>
<input type="file" id="bgInput" accept="image/*" hidden>
<div id="toasts" class="toasts"></div>
<div id="ghost" class="ghost" hidden></div>

<div id="compMenu" class="ctx-menu" hidden></div>
  <input type="file" id="compPhoto" accept="image/*" hidden>
  <button id="btnPaths" class="btn-paths" title="Показать/скрыть пути проводов">
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
      <path d="M2 8c4 0 6 6 10 6s8-4 12 1"/><circle cx="5" cy="19" r="1.6" fill="currentColor" stroke="none"/>
      <path d="M19 13.5l3 3-3 3"/>
    </svg>
  </button>
  <script src="js/lib.js"></script>
  <script src="js/app.js"></script>
</body>
</html>
