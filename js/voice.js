'use strict';
/* Voice notes and signatures inside forms.
   Both keep their result as a File on the field element (el.blob). The form sends it like any picked photo
   (see the modal submit in ui.js: fields marked data-blob-field), so offline saving and uploads work the same way. */

const VOICE_MAX_SECONDS = 120;
const VOICE_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg'];

/* ---------------------------------------------------------------- voice */
const voiceField = (name = 'voice', label = 'Voice note') => `<div class="field blobfield voice-field" data-blob-field="${name}">
  <span class="lbl">${esc(label)} <small class="muted">(optional, up to 2 minutes)</small></span>
  <div class="vf-body">${voiceIdle()}</div></div>`;
const voiceIdle = () => `<button type="button" class="btn" data-act="voice.rec">${ico('mic', 16)} Record</button>`;
const voicePlayer = (url, label = 'Voice note') => (url ? `<div class="voice-play"><span class="muted small">${ico('mic', 14)} ${esc(label)}</span><audio controls preload="none" src="${esc(url)}"></audio></div>` : '');

let recording = null;   // { rec, stream, field, timer, started }

function stopRecording(save = true) {
  if (!recording) return;
  const r = recording;
  r.save = save;
  clearInterval(r.timer);
  if (r.rec.state !== 'inactive') r.rec.stop(); else r.stream.getTracks().forEach(t => t.stop());
}

Acts['voice.rec'] = async (d, e, el) => {
  const field = el.closest('[data-blob-field]');
  if (recording) stopRecording(false);
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return toast('This phone cannot record sound in the browser. Type the note instead.', 'bad');
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch { return toast('The app was not allowed to use the microphone. Allow it in the phone settings for this site, then try again.', 'bad'); }
  const type = VOICE_TYPES.find(t => MediaRecorder.isTypeSupported?.(t)) || '';
  const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined), chunks = [];
  recording = { rec, stream, field, started: Date.now(), save: true };
  rec.ondataavailable = ev => ev.data.size && chunks.push(ev.data);
  rec.onstop = () => {
    stream.getTracks().forEach(t => t.stop());
    const mine = recording?.rec === rec ? recording : null;
    if (mine) recording = null;
    if (!mine?.save || !field.isConnected || !chunks.length) { if (field.isConnected) $('.vf-body', field).innerHTML = voiceIdle(); return; }
    const base = (rec.mimeType || type || 'audio/webm').split(';')[0];
    const ext = { 'audio/mp4': 'm4a', 'audio/ogg': 'ogg' }[base] || 'webm';
    field.blob = new File(chunks, `voice.${ext}`, { type: base });
    const url = URL.createObjectURL(field.blob);
    $('.vf-body', field).innerHTML = `<audio controls src="${url}"></audio><button type="button" class="btn ghost" data-act="voice.clear">${ico('trash', 16)} Delete</button>`;
  };
  rec.start(1000);
  const tick = () => {
    const s = Math.floor((Date.now() - recording.started) / 1000);
    const t = $('.vf-time', field); if (t) t.textContent = `${Math.floor(s / 60)}:${pad(s % 60)}`;
    if (s >= VOICE_MAX_SECONDS) stopRecording(true);
  };
  $('.vf-body', field).innerHTML = `<span class="rec-dot" aria-hidden="true"></span><b class="vf-time num">0:00</b><button type="button" class="btn primary" data-act="voice.stop">${ico('check', 16)} Stop</button><button type="button" class="btn ghost" data-act="voice.cancel">Cancel</button>`;
  recording.timer = setInterval(tick, 500);
};
onOverlayClose.add(() => stopRecording(false));   // never keep the microphone on after a form closes
Acts['voice.stop'] = () => stopRecording(true);
Acts['voice.cancel'] = () => stopRecording(false);
Acts['voice.clear'] = (d, e, el) => { const f = el.closest('[data-blob-field]'); f.blob = null; $('.vf-body', f).innerHTML = voiceIdle(); };

/* ---------------------------------------------------------------- signature */
const signField = (name = 'signature', label = 'Signature') => `<div class="field blobfield sign-field" data-blob-field="${name}" data-sign>
  <span class="lbl">${esc(label)} <small class="muted">(sign with a finger)</small></span>
  <canvas class="sign-pad" width="600" height="220" aria-label="${esc(label)}: draw here"></canvas>
  <div class="sign-foot"><span class="muted small">Sign above the line</span><button type="button" class="btn ghost" data-act="sign.clear">Clear</button></div></div>`;
const signImage = (url, label = 'Signed') => (url ? `<figure class="sign-img"><img src="${esc(url)}" alt="${esc(label)}"><figcaption class="muted small">${esc(label)}</figcaption></figure>` : '');

function padReset(c) {
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);   // white, so the saved picture is not black behind the ink
  g.strokeStyle = '#c9c2b0'; g.lineWidth = 2; g.beginPath(); g.moveTo(30, c.height - 40); g.lineTo(c.width - 30, c.height - 40); g.stroke();
  c.dataset.ink = '';
}
/* Fresh pads are drawn once they appear on screen. */
new MutationObserver(() => $$('canvas.sign-pad:not([data-ready])').forEach(c => { c.dataset.ready = '1'; padReset(c); }))
  .observe(document.documentElement, { childList: true, subtree: true });

let pen = null;
document.addEventListener('pointerdown', e => {
  const c = e.target.closest?.('canvas.sign-pad'); if (!c) return;
  e.preventDefault(); c.setPointerCapture(e.pointerId);
  const box = c.getBoundingClientRect(), at = ev => [(ev.clientX - box.left) * (c.width / box.width), (ev.clientY - box.top) * (c.height / box.height)];
  const g = c.getContext('2d'); g.strokeStyle = '#17221C'; g.lineWidth = 3.2; g.lineCap = g.lineJoin = 'round';
  const [x, y] = at(e); g.beginPath(); g.moveTo(x, y); g.lineTo(x + 0.1, y); g.stroke();
  pen = { c, g, at };
});
document.addEventListener('pointermove', e => { if (!pen) return; const [x, y] = pen.at(e); pen.g.lineTo(x, y); pen.g.stroke(); pen.c.dataset.ink = '1'; });
document.addEventListener('pointerup', () => {
  if (!pen) return;
  const { c } = pen; pen = null;
  if (!c.dataset.ink) return;
  c.toBlob(b => { const f = c.closest('[data-blob-field]'); if (b && f) f.blob = new File([b], 'signature.png', { type: 'image/png' }); }, 'image/png');
});
Acts['sign.clear'] = (d, e, el) => { const f = el.closest('[data-blob-field]'); f.blob = null; padReset($('canvas', f)); };
