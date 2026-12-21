'use strict';
/* "Where was this entered?" One reading of the phone's location when a form opens, saved with the record.
   The person can switch it off. Nothing is tracked in the background: once the form closes, the app stops asking.
   The reading goes in hidden fields (lat, lng, acc) so it travels with the form, also when it waits offline. */

const GPS_TIMEOUT_MS = 15000;

const gpsField = (why = 'Shows the owner this was done on the farm.') => `<div class="field gps-field" data-gps>
  <label class="check"><input type="checkbox" name="useGps" checked> <span>${ico('pin', 16)} Save where I am now</span></label>
  <small class="muted gps-why">${esc(why)}</small>
  <p class="gps-state small" aria-live="polite">Finding your location…</p>
  <input type="hidden" name="lat"><input type="hidden" name="lng"><input type="hidden" name="acc"></div>`;

/* The values a form sends: nothing when switched off or not found. */
const gpsArgs = d => (d.useGps && d.lat && d.lng ? { p_lat: +d.lat, p_lng: +d.lng, p_acc: d.acc ? Math.round(+d.acc) : null } : {});

function startGps(box) {
  box.dataset.started = '1';
  const state = $('.gps-state', box), set = (t, tone = '') => { state.textContent = t; state.className = `gps-state small ${tone}`; };
  if (!navigator.geolocation) return set('This phone cannot share its location. The record is saved without it.', 'muted');
  navigator.geolocation.getCurrentPosition(pos => {
    if (!box.isConnected) return;
    const { latitude, longitude, accuracy } = pos.coords;
    $('[name=lat]', box).value = latitude.toFixed(6); $('[name=lng]', box).value = longitude.toFixed(6); $('[name=acc]', box).value = Math.round(accuracy);
    set(`Location found, within about ${Math.round(accuracy)} m.`, 'pos');
  }, err => {
    if (!box.isConnected) return;
    set(err.code === 1 ? 'Location is blocked for this app. Allow it in the phone settings if you want to add it. The record is saved without it.'
                       : 'Could not find the location (try outside, away from roofs). The record is saved without it.', 'warn-t');
  }, { enableHighAccuracy: true, timeout: GPS_TIMEOUT_MS, maximumAge: 60000 });
}
/* Start as soon as a location field appears; switching it off clears the reading. */
new MutationObserver(() => $$('[data-gps]:not([data-started])').forEach(startGps)).observe(document.documentElement, { childList: true, subtree: true });
document.addEventListener('change', e => {
  if (e.target.name !== 'useGps') return;
  const box = e.target.closest('[data-gps]'); if (!box) return;
  $('.gps-state', box).hidden = !e.target.checked;
});

/* A small "on the map" link for a record that has a location. */
const mapLink = (lat, lng, label = 'On the map') => (lat != null && lng != null ? btn(`${ico('pin', 14)} ${label}`, 'map.focus', { lat, lng }, 'sm ghost') : '');
