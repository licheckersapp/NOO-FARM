'use strict';
/* Farm map: the farm's own places (kraals, water, paddocks…) and where recent records were made.
   Map pictures come from OpenStreetMap; the farm's data never leaves the farm's database.
   The map library is only loaded when this page opens. */

const PLACE_KINDS = { kraal: 'Kraal', water: 'Water point', paddock: 'Paddock', store: 'Store', house: 'House', gate: 'Gate', other: 'Other' };
const MAP_LAYERS = {
  places: { label: 'Farm places', tone: 'var(--accent)' },
  sick: { label: 'Sick animals', tone: 'var(--bad)' },
  reports: { label: 'Daily reports', tone: 'var(--ok)' },
  proofs: { label: 'Job proof photos', tone: 'var(--info)' },
};
const MAP_DAYS = 30;
const canEditMap = () => isTop(me().role) || me().role === 'manager';

/* Everything with a location, newest first, shaped the same way for the map and the list. */
function mapPoints() {
  const since = addDays(today(), -MAP_DAYS), pts = [];
  S.places.forEach(p => pts.push({ layer: 'places', lat: p.lat, lng: p.lng, title: p.name, sub: PLACE_KINDS[p.kind], act: 'map.place', id: p.id }));
  S.sick.filter(s => s.lat != null && s.since >= since).forEach(s => pts.push({ layer: 'sick', lat: s.lat, lng: s.lng, title: sickTitle(s), sub: `${s.problem} · ${fmtDay(s.since)}`, act: 'map.sick', id: s.id }));
  S.reports.filter(r => r.lat != null && r.date >= since).forEach(r => pts.push({ layer: 'reports', lat: r.lat, lng: r.lng, title: `${sectionById(r.sec)?.name} report`, sub: `${fmtDay(r.date)} · ${firstName(r.by)}`, act: 'map.report', id: r.id }));
  S.tasks.forEach(t => {
    const p = t.proof.find(x => x.lat != null);
    if (p && isoDay(p.ts) >= since) pts.push({ layer: 'proofs', lat: p.lat, lng: p.lng, title: t.title, sub: `Proof by ${firstName(p.by)} · ${fmtDay(isoDay(p.ts))}`, act: 'task.open', id: t.id });
  });
  return pts;
}

Views.map = () => {
  ui.mapLayers ||= { places: true, sick: true, reports: true, proofs: true };
  const pts = mapPoints(), shown = pts.filter(p => ui.mapLayers[p.layer]);
  const chips = Object.entries(MAP_LAYERS).map(([k, l]) => `<button class="chip ${ui.mapLayers[k] ? 'on' : ''}" data-act="map.layer" data-k="${k}" aria-pressed="${!!ui.mapLayers[k]}"><i class="dot" style="background:${l.tone}"></i>${esc(l.label)} <b>${pts.filter(p => p.layer === k).length}</b></button>`).join('');
  return `${pageHead('Farm map', `The farm's places, and where sick animals, reports and job photos were recorded in the last ${MAP_DAYS} days.`,
    canEditMap() ? btn(`${ico('plus', 16)} Add a place`, 'map.add', {}, 'primary') : '')}
  <div class="chips map-chips">${chips}</div>
  <div class="map-box"><div id="farm-map" role="application" aria-label="Farm map"></div><p class="map-note muted small">Map © OpenStreetMap contributors</p></div>
  <section class="card"><h3>On the map ${shown.length ? `(${shown.length})` : ''}</h3>${shown.length ? `<ul class="mini map-list">${shown.map(p => `<li><button data-act="${p.act}" data-id="${p.id}"><i class="dot" style="background:${MAP_LAYERS[p.layer].tone}"></i><span class="grow">${esc(p.title)}<br><small class="muted">${esc(p.sub || '')}</small></span>${ico('chev', 16)}</button></li>`).join('')}</ul>`
    : empty('Nothing with a location yet', canEditMap() ? 'Add the farm’s places, and new reports, sick animals and job photos will appear here when people allow their location.' : 'New reports, sick animals and job photos appear here when people allow their location.')}</section>`;
};

let farmMap = null, mapMarkers = null, pickMarker = null;
/* Called after the page is drawn (see AfterRender in app.js). */
async function drawFarmMap() {
  const el = $('#farm-map'); if (!el) { farmMap = null; return; }
  try { await Promise.all([loadScript('js/vendor/leaflet-1.9.4.js'), loadStyle('css/leaflet-1.9.4.css')]); }
  catch { el.innerHTML = '<p class="muted pad">The map needs a signal the first time it opens. Try again when you are online.</p>'; return; }
  if (!farmMap || farmMap.getContainer() !== el) {
    farmMap = L.map(el, { zoomControl: true, attributionControl: false });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(farmMap);
    mapMarkers = L.layerGroup().addTo(farmMap);
    farmMap.on('click', e => { if (ui.mapPick) setPick(e.latlng.lat, e.latlng.lng); });
  }
  mapMarkers.clearLayers();
  const shown = mapPoints().filter(p => ui.mapLayers[p.layer]);
  shown.forEach(p => {
    const m = L.circleMarker([p.lat, p.lng], { radius: p.layer === 'places' ? 9 : 7, color: '#fff', weight: 2, fillColor: getComputedStyle(document.body).getPropertyValue(MAP_LAYERS[p.layer].tone.slice(4, -1)).trim() || '#245240', fillOpacity: 1 });
    m.bindTooltip(`${p.title}${p.sub ? ' · ' + p.sub : ''}`);
    m.on('click', () => Acts[p.act]?.({ id: p.id }));
    m.addTo(mapMarkers);
  });
  if (ui.mapFocus) { farmMap.setView([ui.mapFocus.lat, ui.mapFocus.lng], 17); ui.mapFocus = null; }
  else if (shown.length) farmMap.fitBounds(L.latLngBounds(shown.map(p => [p.lat, p.lng])).pad(0.25), { maxZoom: 17 });
  else if (!farmMap._loaded) farmMap.setView([1.37, 32.29], 7);   // all of Uganda until the farm has places
  setTimeout(() => farmMap?.invalidateSize(), 50);
}

Acts['map.layer'] = d => { ui.mapLayers[d.k] = !ui.mapLayers[d.k]; render(); };
Acts['map.focus'] = d => { closeOverlay(); ui.mapFocus = { lat: +d.lat, lng: +d.lng }; go('map'); };
Acts['map.sick'] = d => { const s = S.sick.find(x => x.id === d.id); if (s) { ui.section = s.sec; ui.livTab = 'sick'; go('livestock'); } };
Acts['map.report'] = d => { const r = S.reports.find(x => x.id === d.id); if (r) { ui.section = r.sec; ui.livTab = 'reports'; go('livestock'); } };

/* Adding or moving a place: tap the map, or use where the phone is now. */
function setPick(lat, lng) {
  const f = $('#modal-form'); if (!f) return;
  f.lat.value = lat.toFixed(6); f.lng.value = lng.toFixed(6);
  $('#pick-state').textContent = `Chosen: ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  if (pickMarker) pickMarker.setLatLng([lat, lng]); else if (window.L && ui.pickMap) pickMarker = L.marker([lat, lng]).addTo(ui.pickMap);
}
function placeForm(p) {
  return `${field('Name', inp('name', { value: p?.name || '', required: true, ph: 'Main kraal, Borehole, North paddock…' }))}
  ${field('Kind', sel('kind', Object.entries(PLACE_KINDS), p?.kind || 'kraal'))}
  <div class="field"><span class="lbl">Where</span><div id="pick-map" class="pick-map"></div>
  <div class="pick-foot"><span id="pick-state" class="small muted">${p ? `Now: ${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}` : 'Tap the map, or use where you are standing.'}</span>${btn(`${ico('pin', 14)} Where I am`, 'map.here', {}, 'sm')}</div>
  <input type="hidden" name="lat" value="${p?.lat ?? ''}"><input type="hidden" name="lng" value="${p?.lng ?? ''}"></div>
  ${field('Note', inp('note', { value: p?.note || '', ph: 'Optional' }))}`;
}
async function openPlaceForm(p) {
  openModal({ title: p ? `Edit ${p.name}` : 'Add a place to the farm map', body: placeForm(p) + (p ? lockNote('Changes are saved with your name.') : ''),
    onSubmit: async f => {
      if (!f.lat || !f.lng) { toast('Tap the map to choose where it is.', 'bad'); return false; }
      return (await act('save_place', { p_name: f.name, p_kind: f.kind, p_lat: +f.lat, p_lng: +f.lng, p_note: f.note, p_id: p?.id || null }, p ? 'Saved.' : 'Added to the map.')).ok || false;
    } });
  ui.mapPick = true; pickMarker = null;
  try { await Promise.all([loadScript('js/vendor/leaflet-1.9.4.js'), loadStyle('css/leaflet-1.9.4.css')]); } catch { $('#pick-state').textContent = 'The map needs a signal. Use “Where I am” instead.'; return; }
  const el = $('#pick-map'); if (!el) return;
  ui.pickMap = L.map(el, { attributionControl: false });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(ui.pickMap);
  const start = p || S.places[0] || farmMap?.getCenter?.() && { lat: farmMap.getCenter().lat, lng: farmMap.getCenter().lng };
  ui.pickMap.setView(start ? [start.lat, start.lng] : [1.37, 32.29], start ? 17 : 7);
  if (p) setPick(p.lat, p.lng);
  ui.pickMap.on('click', e => setPick(e.latlng.lat, e.latlng.lng));
  setTimeout(() => ui.pickMap?.invalidateSize(), 80);
}
onOverlayClose.add(() => { ui.mapPick = false; pickMarker = null; if (ui.pickMap) { ui.pickMap.remove(); ui.pickMap = null; } });
Acts['map.add'] = () => openPlaceForm(null);
Acts['map.here'] = () => {
  if (!navigator.geolocation) return toast('This phone cannot share its location.', 'bad');
  $('#pick-state').textContent = 'Finding your location…';
  navigator.geolocation.getCurrentPosition(pos => { setPick(pos.coords.latitude, pos.coords.longitude); ui.pickMap?.setView([pos.coords.latitude, pos.coords.longitude], 18); },
    () => { $('#pick-state').textContent = 'Could not find your location. Tap the map instead.'; }, { enableHighAccuracy: true, timeout: GPS_TIMEOUT_MS });
};
Acts['map.place'] = d => {
  const p = S.places.find(x => x.id === d.id); if (!p) return;
  openDrawer(p.name, `<p>${badge(PLACE_KINDS[p.kind], 'mute')} ${editedBadge(p)}</p>${p.note ? `<p>${esc(p.note)}</p>` : ''}
    <p class="muted small">${p.lat.toFixed(5)}, ${p.lng.toFixed(5)} · added by ${esc(firstName(p.by))}</p>${historyHtml(p)}
    ${canEditMap() ? `<div class="drawer-actions">${btn(`${ico('edit', 14)} Edit or move`, 'map.edit', { id: p.id })}${btn('Remove', 'map.remove', { id: p.id }, 'ghost danger-t')}</div>` : ''}`);
};
Acts['map.edit'] = d => openPlaceForm(S.places.find(x => x.id === d.id));
Acts['map.remove'] = d => askReason({ title: 'Remove this place from the map?', text: 'It stays in the history with your reason.', confirm: 'Remove',
  onDone: async (_, note) => (await act('remove_place', { p_id: d.id, p_reason: note }, 'Removed from the map.')).ok || false });
