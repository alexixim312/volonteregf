'use strict';
/* ВолонтерЕГЭ — минимальный прототип без сервера: всё хранится в браузере (localStorage). */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const MOSCOW = [55.7558, 37.6173], RADIUS_M = 100;
const COLORS = {'экология':'#12A37F','помощь животным':'#E5822B','IT-волонтерство':'#2F45FF','помощь пожилым':'#8B5CF6','мероприятия':'#D6409F','образование':'#0EA5C6'};
const T0 = Date.now();
const lonlat = ([lat, lng]) => ol.proj.fromLonLat([lng, lat]);  // [широта, долгота] → координаты карты

/* ---------- сохранение ---------- */
const DEF = {status: {}, hours: 0, done: [], uni: 'hse'};
let P = {...DEF};
try { P = {...DEF, ...JSON.parse(localStorage.getItem('vege_profile') || '{}')}; } catch (e) {}
const save = () => { try { localStorage.setItem('vege_profile', JSON.stringify(P)); } catch (e) {} };

/* ---------- состояние ---------- */
const S = {tab: 'map', tag: '', maxH: '', radius: '10', origin: null, selected: null, map: null, markers: {}, meDot: null, expanded: false};
const fmtH = h => (Math.round(h * 100) / 100).toString().replace('.', ',') + ' ч';
const fmtDist = m => m < 1000 ? Math.round(m) + ' м' : (m / 1000).toFixed(1).replace('.', ',') + ' км';
const plural = n => n === 1 ? 'балл' : n < 5 ? 'балла' : 'баллов';
const startOf = t => new Date(T0 + t.in * 36e5);
function fmtStart(t) {
  const d = startOf(t), n = new Date(), d0 = x => new Date(x.getFullYear(), x.getMonth(), x.getDate());
  const diff = Math.round((d0(d) - d0(n)) / 864e5), tm = d.toLocaleTimeString('ru-RU', {hour: '2-digit', minute: '2-digit'});
  return diff === 0 ? 'сегодня, ' + tm : diff === 1 ? 'завтра, ' + tm : d.toLocaleDateString('ru-RU', {weekday: 'short', day: 'numeric', month: 'short'}) + ', ' + tm;
}
function dist(a, b) {
  const R = 6371000, r = Math.PI / 180, dp = (b[0] - a[0]) * r, dl = (b[1] - a[1]) * r;
  const x = Math.sin(dp / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
const tagsHtml = tags => tags.map(g => `<span class="tag"><i style="--c:${COLORS[g]}"></i>${esc(g)}</span>`).join(' ');
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3200); }
const st = t => P.status[t.id] || '';
const hot = t => (t.in <= 24 || t.spots <= 3) && t.spots > 0;

/* ---------- каркас ---------- */
function render() {
  $('#userbox').innerHTML = `<span class="chip-user"><b>${fmtH(P.hours)}</b></span>`;
  $('#nav').innerHTML = [['map', 'Карта', '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2ZM9 4v14M15 6v14"/>'], ['progress', 'Баллы', '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>']]
    .map(([id, l, ic]) => `<button data-tab="${id}" ${S.tab === id ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24">${ic}</svg><span>${l}</span></button>`).join('');
  document.querySelectorAll('#nav button').forEach(b => b.onclick = () => { S.tab = b.dataset.tab; render(); });
  if (S.map) { S.map.setTarget(null); S.map = null; S.src = null; }
  S.tab === 'map' ? viewMap($('#view')) : viewProgress($('#view'));
}

/* ---------- карта ---------- */
function viewMap(v) {
  v.innerHTML = `<div class="mapscreen">
    <section class="panel" id="panel" aria-label="Список задач"><div class="panel-head">
      <button class="grab" id="grab" aria-label="Развернуть список"></button>
      <div class="chips" id="f-tags">${TAGS.map(t => `<button class="chip" data-tag="${esc(t)}" aria-pressed="${S.tag === t}">${esc(t)}</button>`).join('')}</div>
      <div class="chips" id="f-dur">${[['', 'Любая длительность'], ['1', 'до 1 ч'], ['2', 'до 2 ч'], ['4', 'до 4 ч']].map(([x, l]) => `<button class="chip" data-d="${x}" aria-pressed="${S.maxH === x}">${l}</button>`).join('')}</div>
      <div class="panel-meta"><span id="count"></span><label>Радиус <select id="radius">${[['2','2 км'],['5','5 км'],['10','10 км'],['30','30 км'],['','любой']].map(([x, l]) => `<option value="${x}" ${S.radius === x ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
    </div><div class="list" id="list"></div></section>
    <div class="mapwrap"><div id="map" role="application" aria-label="Карта задач"></div><div class="hint-bar" id="hint"></div><button class="btn sm locate" id="locate">Где я?</button></div></div>`;
  S.src = new ol.source.Vector();
  S.map = new ol.Map({
    target: 'map',
    layers: [new ol.layer.Tile({source: new ol.source.OSM()}), new ol.layer.Vector({source: S.src})],
    view: new ol.View({center: lonlat(S.origin || MOSCOW), zoom: 11, maxZoom: 18}),
    controls: [new ol.control.Zoom(), new ol.control.Attribution({collapsible: false})]});
  S.map.on('singleclick', e => { const f = S.map.forEachFeatureAtPixel(e.pixel, x => x); if (f && f.get('id')) pick(f.get('id')); });
  S.map.on('pointermove', e => { S.map.getTargetElement().style.cursor = S.map.hasFeatureAtPixel(e.pixel) ? 'pointer' : ''; });
  $('#f-tags').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.tag = S.tag === b.dataset.tag ? '' : b.dataset.tag; chips(); draw(); };
  $('#f-dur').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.maxH = b.dataset.d; chips(); draw(); };
  $('#radius').onchange = e => { S.radius = e.target.value; draw(); };
  $('#grab').onclick = () => { S.expanded = !S.expanded; $('#panel').classList.toggle('expanded', S.expanded); };
  $('#locate').onclick = () => locate(false);
  function chips() {
    document.querySelectorAll('#f-tags button').forEach(b => b.setAttribute('aria-pressed', S.tag === b.dataset.tag));
    document.querySelectorAll('#f-dur button').forEach(b => b.setAttribute('aria-pressed', S.maxH === b.dataset.d));
  }
  if (!S.origin) locate(true);
  draw();
}
function locate(quiet) {
  if (!navigator.geolocation) return quiet || toast('Браузер не поддерживает геолокацию.');
  navigator.geolocation.getCurrentPosition(p => { S.origin = [p.coords.latitude, p.coords.longitude]; if (S.map) { S.map.getView().animate({center: lonlat(S.origin), zoom: 13, duration: 400}); draw(); } },
    () => quiet || toast('Нет доступа к геолокации. Показываем задачи рядом с центром Москвы.'), {enableHighAccuracy: true, timeout: 8000});
}
function visible() {
  const o = S.origin || MOSCOW;
  return TASKS.filter(t => (!S.tag || t.tags.includes(S.tag)) && (!S.maxH || t.hours <= +S.maxH) && (!S.radius || dist(o, [t.lat, t.lng]) <= S.radius * 1000))
    .map(t => ({...t, d: dist(o, [t.lat, t.lng])})).sort((a, b) => a.d - b.d);
}
function draw() {
  if (!S.map) return;
  const list = visible();
  S.src.clear();
  const dot = (fill, r, label) => new ol.style.Style({
    image: new ol.style.Circle({radius: r, fill: new ol.style.Fill({color: fill}), stroke: new ol.style.Stroke({color: '#fff', width: 3})}),
    text: label ? new ol.style.Text({text: label, font: '700 14px Onest, sans-serif', fill: new ol.style.Fill({color: '#2B1D00'})}) : undefined});
  list.forEach(t => {
    const isHot = hot(t), sel = S.selected === t.id;
    const f = new ol.Feature({geometry: new ol.geom.Point(lonlat([t.lat, t.lng])), id: t.id});
    f.setStyle(dot(isHot ? '#FFB21A' : COLORS[t.tags[0]], sel ? 15 : isHot ? 13 : 10, isHot ? '!' : ''));
    S.src.addFeature(f);
  });
  if (S.origin) { const me = new ol.Feature({geometry: new ol.geom.Point(lonlat(S.origin))}); me.setStyle(dot('#2F45FF', 8)); S.src.addFeature(me); }
  $('#hint').textContent = S.origin ? 'Задачи отсортированы по расстоянию от вас.' : 'Геопозиция не определена — считаем от центра Москвы. Нажмите «Где я?».';
  $('#count').textContent = list.length ? `Найдено задач: ${list.length}` : '';
  const el = $('#list');
  el.innerHTML = list.length ? list.map(t => `<button class="task ${S.selected === t.id ? 'sel' : ''}" data-id="${t.id}">
      <div class="task-top"><h3>${esc(t.title)}</h3>${hot(t) ? '<span class="badge hot">Горит</span>' : ''}</div>
      <div class="task-meta"><span>${fmtStart(t)}</span><span>${fmtH(t.hours)}</span><span>${fmtDist(t.d)}</span><span>мест: ${t.spots - (st(t) ? 1 : 0)}</span></div>
      <div>${tagsHtml(t.tags)}</div>
      ${st(t) ? `<span class="badge ok">${{booked: 'Вы записаны', in: 'Смена идёт', done: 'Часы зачтены'}[st(t)]}</span>` : ''}</button>`).join('')
    : '<div class="empty">В этом радиусе нет задач с такими фильтрами.<br>Увеличьте радиус или сбросьте фильтры.</div>';
  el.onclick = e => { const b = e.target.closest('.task'); if (b) pick(b.dataset.id); };
}
function pick(id) { S.selected = id; const t = TASKS.find(x => x.id === id); S.map.getView().animate({center: lonlat([t.lat, t.lng]), zoom: Math.max(S.map.getView().getZoom(), 14), duration: 500}); draw(); openTask(t); }

/* ---------- карточка задачи ---------- */
function openModal(html) {
  $('#modal-root').innerHTML = `<div class="modal-bg" id="mbg"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`;
  $('#mbg').onclick = e => { if (e.target.id === 'mbg') closeModal(); };
  document.querySelectorAll('[data-close]').forEach(b => b.onclick = closeModal);
  document.addEventListener('keydown', esc_); return $('.modal');
}
const esc_ = e => { if (e.key === 'Escape') closeModal(); };
function closeModal() { document.removeEventListener('keydown', esc_); $('#modal-root').innerHTML = ''; }

function openTask(t) {
  const s = st(t);
  const m = openModal(`<div class="modal-head"><div><h2>${esc(t.title)}</h2><div class="note">${esc(t.org)} · проверенная НКО</div></div><button class="x" data-close aria-label="Закрыть">×</button></div>
    <div>${tagsHtml(t.tags)}</div><p>${esc(t.text)}</p>
    <div class="facts"><div class="fact"><small>Начало</small><b>${fmtStart(t)}</b></div><div class="fact"><small>Длительность</small><b>${fmtH(t.hours)}</b></div>
      <div class="fact"><small>Адрес</small><b>${esc(t.address)}</b></div><div class="fact"><small>Свободно мест</small><b>${t.spots - (s ? 1 : 0)} из ${t.spots}</b></div></div>
    ${s === 'booked' || s === 'in' ? `<label class="check" style="margin-bottom:14px"><input type="checkbox" id="fake" checked><span>Режим показа: считать, что я на месте<br><small class="note">Подставит координаты задачи вместо GPS. Снимите галочку, чтобы проверить настоящую геолокацию (до ${RADIUS_M} м).</small></span></label>` : ''}
    <div id="err"></div><div class="actions" id="acts"></div>`);
  const add = (cls, label, fn) => { const b = document.createElement('button'); b.className = 'btn ' + cls; b.textContent = label; b.onclick = fn; $('#acts', m).appendChild(b); };
  const set = (status, msg) => { if (status) P.status[t.id] = status; else delete P.status[t.id]; save(); closeModal(); toast(msg); render(); };
  if (!s) add('', 'Записаться', () => set('booked', 'Вы записаны. На месте нажмите «Я на месте».'));
  else if (s === 'booked') { add('', 'Я на месте — начать смену', () => gps(t, m, () => set('in', 'Вы отметились. Смена началась.'))); add('danger', 'Отменить запись', () => set('', 'Запись отменена.')); }
  else if (s === 'in') add('amber', 'Завершить смену', () => gps(t, m, () => {
    P.hours = Math.round((P.hours + t.hours) * 100) / 100; P.done.push({title: t.title, org: t.org, hours: t.hours}); set('done', `Зачтено ${fmtH(t.hours)}!`);
  }));
  else $('#acts', m).innerHTML = '<span class="badge ok">Часы за эту задачу зачтены</span>';
}
/* Проверка присутствия по GPS: телефон должен быть не дальше 100 м от точки задачи */
function gps(t, m, ok) {
  const fail = msg => $('#err', m).innerHTML = `<div class="err">${esc(msg)}</div>`;
  if ($('#fake')?.checked) return ok();
  if (!navigator.geolocation) return fail('Браузер не поддерживает геолокацию.');
  navigator.geolocation.getCurrentPosition(p => {
    const d = dist([p.coords.latitude, p.coords.longitude], [t.lat, t.lng]);
    d <= RADIUS_M ? ok() : fail(`Вы в ${Math.round(d)} м от места проведения. Подойдите ближе, чем на ${RADIUS_M} м.`);
  }, () => fail('Не удалось определить местоположение. Разрешите доступ к геолокации.'), {enableHighAccuracy: true, timeout: 10000});
}

/* ---------- баллы ---------- */
function viewProgress(v) {
  const u = UNIS[P.uni] || UNIS.hse, steps = u.steps, maxH = steps[steps.length - 1][0];
  let pts = 0, next = null;
  steps.forEach(([h, p]) => { if (P.hours >= h) pts = p; else if (!next) next = [h, p]; });
  const hint = next ? `Осталось <b>${fmtH(next[0] - P.hours)}</b> до ${next[1]} ${plural(next[1])} в ${esc(u.name)}` : `Максимум по шкале ${esc(u.name)} набран — ${pts} ${plural(pts)}`;
  v.innerHTML = `<div class="scroll"><div class="wrap"><div class="ticket">
    <div class="ticket-main"><small>Накоплено волонтёрских часов</small><div class="big">${String(P.hours).replace('.', ',')}<span>ч</span></div><small>${P.done.length} задач завершено</small></div>
    <div class="ticket-cut"></div><div class="ticket-sub">
      <div class="pts"><div><small>Баллы к ЕГЭ</small><br><b>${pts} / ${steps[steps.length - 1][1]}</b></div>
        <label><span class="sr">Вуз</span><select id="uni">${Object.entries(UNIS).map(([k, x]) => `<option value="${k}" ${k === P.uni ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label></div>
      <div class="ladder" aria-hidden="true"><div class="ladder-fill" style="width:${Math.min(100, P.hours / maxH * 100)}%"></div>
        ${steps.map(([h, p]) => `<div class="tick ${P.hours >= h ? 'hit' : ''}" style="left:${h / maxH * 100}%"><span>${h} ч → ${p}</span></div>`).join('')}</div>
      <div class="next">${hint}</div></div></div>
    <p class="note" style="margin-top:10px">Шкала демонстрационная: точные правила начисления баллов уточняйте в правилах приёма вуза.</p>
    <div class="section"><h2>История</h2><div class="hist">${P.done.length ? P.done.slice().reverse().map(c => `<div class="hist-i"><div><b>${esc(c.title)}</b><br><span class="note">${esc(c.org)}</span></div><b>${fmtH(c.hours)}</b></div>`).join('') : '<div class="empty">Пока пусто. Запишитесь на задачу на карте.</div>'}</div></div>
    <div class="section"><button class="btn danger block" id="reset">Сбросить мой прогресс</button></div></div></div>`;
  $('#uni').onchange = e => { P.uni = e.target.value; save(); render(); };
  $('#reset').onclick = () => { if (confirm('Удалить записи и накопленные часы на этом устройстве?')) { P = {...DEF, status: {}, done: []}; save(); render(); } };
}

/* ---------- запуск ---------- */
if (window.ol) render();
else $('#view').innerHTML = '<div class="scroll"><div class="wrap"><div class="empty"><h2>Карта не загрузилась</h2><p>Проверьте подключение к интернету и обновите страницу.</p></div></div></div>';
