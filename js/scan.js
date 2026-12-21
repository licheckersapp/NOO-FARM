'use strict';
/* Reading an ear tag with the camera: the farm's own QR tags, and the barcodes on bought tags.
   Phones whose browser can read codes itself (Chrome on Android) use that; others load a small QR reader (jsQR) the
   first time it is needed. If the camera cannot be used, the number can always be typed.
   Scanner.scan() gives back the tag text, or null if the person closed it. */

/* Load a script once, only when it is needed (the code readers are large and most visits never scan). */
const loadScript = (() => {
  const done = {};
  return src => (done[src] ||= new Promise((res, rej) => {
    const s = Object.assign(document.createElement('script'), { src, onload: res, onerror: () => { delete done[src]; rej(new Error(`Could not load ${src}`)); } });
    document.head.appendChild(s);
  }));
})();

/* A tag as the farm stores it: no spaces, capital letters. A scanned farm QR code holds a link to the animal; take its tag. */
const normTag = t => String(t || '').replace(/\s+/g, '').toUpperCase();
function tagFromCode(text) {
  const m = String(text || '').match(/#animal\/([^/?#\s]+)/);
  return normTag(m ? decodeURIComponent(m[1]) : text);
}
const animalLink = tag => `${location.origin}${location.pathname}#animal/${encodeURIComponent(tag)}`;

const Scanner = (() => {
  const FORMATS = ['qr_code', 'code_128', 'code_39', 'ean_13', 'ean_8', 'upc_a', 'itf', 'data_matrix'];
  let el = null, stream = null, timer = null, finish = null, detector = null, canvas = null;

  function build() {
    el = document.createElement('div');
    el.className = 'scanner'; el.hidden = true;
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Scan an ear tag');
    el.innerHTML = `<div class="viewer-bar"><span class="viewer-cap">Point the camera at the tag's QR code or barcode</span>
        <button type="button" class="icon-btn" data-s="torch" aria-label="Torch" hidden>${ico('sun', 22)}</button>
        <button type="button" class="icon-btn" data-s="close" aria-label="Close">${ico('x', 24)}</button></div>
      <div class="scan-stage"><video playsinline muted></video><div class="scan-frame" aria-hidden="true"></div><p class="scan-msg" role="status"></p></div>
      <div class="scan-foot"><button type="button" class="btn" data-s="type">Type the number instead</button></div>`;
    document.body.appendChild(el);
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-s]'); if (!b) return;
      if (b.dataset.s === 'close') close();
      if (b.dataset.s === 'type') typeIt();
      if (b.dataset.s === 'torch') torch();
    });
  }

  const say = t => { $('.scan-msg', el).textContent = t; };

  async function reader() {
    if ('BarcodeDetector' in window) {
      try {
        const have = await BarcodeDetector.getSupportedFormats();
        const use = FORMATS.filter(f => have.includes(f));
        if (use.length) { detector = new BarcodeDetector({ formats: use }); return frame => detector.detect(frame).then(r => r[0]?.rawValue || null); }
      } catch { /* fall back to the QR reader below */ }
    }
    await loadScript('js/vendor/jsqr-1.4.0.js');
    canvas ||= document.createElement('canvas');
    return async video => {
      const w = video.videoWidth, h = video.videoHeight; if (!w) return null;
      const scale = Math.min(1, 640 / w); canvas.width = w * scale; canvas.height = h * scale;
      const ctx = canvas.getContext('2d', { willReadFrequently: true }); ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      return jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: 'attemptBoth' })?.data || null;
    };
  }

  function scan() {
    if (!el) build();
    return new Promise(async resolve => {
      finish = resolve;
      el.hidden = false; document.body.classList.add('noscroll'); say('Starting the camera…');
      AppHistory.pushFullScreen();
      if (!navigator.mediaDevices?.getUserMedia) { say('This browser cannot use the camera. Type the number instead.'); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      } catch (err) {
        say(err?.name === 'NotAllowedError' ? 'The camera was not allowed. Allow it in the browser settings, or type the number instead.' : 'The camera could not start. Type the number instead.');
        return;
      }
      if (!isOpen()) { stopStream(); return; }
      const video = $('video', el); video.srcObject = stream; await video.play().catch(() => {});
      $('[data-s="torch"]', el).hidden = !stream.getVideoTracks()[0]?.getCapabilities?.().torch;
      let read;
      try { read = await reader(); } catch { say('The code reader could not load. Type the number instead.'); return; }
      say('');
      const tick = async () => {
        if (!isOpen()) return;
        try {
          const text = await read(video);
          if (text) { navigator.vibrate?.(60); done(tagFromCode(text)); return; }
        } catch { /* a frame that could not be read: try the next one */ }
        timer = setTimeout(tick, 180);
      };
      tick();
    });
  }

  function typeIt() {
    const t = prompt('Type the ear tag number');
    if (t && normTag(t)) done(normTag(t));
  }

  let torchOn = false;
  async function torch() {
    const track = stream?.getVideoTracks()[0]; if (!track) return;
    torchOn = !torchOn;
    try { await track.applyConstraints({ advanced: [{ torch: torchOn }] }); } catch { torchOn = false; }
  }

  function stopStream() { clearTimeout(timer); stream?.getTracks().forEach(t => t.stop()); stream = null; torchOn = false; }

  function done(value) {
    const f = finish; finish = null;
    close(false, true);
    f?.(value);
  }

  /* fromBack: the phone's back button already removed the history step */
  function close(fromBack = false, keepPromise = false) {
    if (!isOpen()) return;
    stopStream(); el.hidden = true; $('video', el).srcObject = null;
    if (!$('#overlay').innerHTML && !Viewer.isOpen()) document.body.classList.remove('noscroll');
    if (!fromBack) AppHistory.popFullScreen();
    if (!keepPromise && finish) { const f = finish; finish = null; f(null); }
  }

  const isOpen = () => !!el && !el.hidden;
  document.addEventListener('keydown', e => { if (isOpen() && e.key === 'Escape') { e.stopImmediatePropagation(); close(); } }, true);
  return { scan, close, isOpen };
})();
