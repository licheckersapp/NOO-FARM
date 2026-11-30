'use strict';
/* Photos and documents: farm photos, medicines, receipts, and private papers (credentials). */

const visibleDocs = () => S.docs.filter(d => !d.priv || can('see_credentials'));

Views.library = () => {
  const cat = ui.docCat;
  const docs = visibleDocs().filter(d => (cat === 'archived' ? d.status === 'voided' : d.status !== 'voided' && (cat === 'all' || d.cat === cat))).sort((a, b) => b.ts.localeCompare(a.ts));
  const hidden = S.docs.length - visibleDocs().length;
  const cats = [['all', 'All'], ...DOC_CATS.map(c => [c, c])];
  if (can('void_records')) cats.push(['archived', 'Archived']);
  return `${pageHead('Photos and documents', 'Farm photos, pictures of medicines, receipts and papers. Nothing here is ever deleted.', can('add_records') ? btn(`${ico('plus', 16)} Upload`, 'doc.add', {}, 'primary') : '')}
  ${chips(cats, cat, 'doc.cat')}${hidden ? lockNote(`${hidden} private ${plural(hidden, 'document is', 'documents are')} hidden. They are only shown to people allowed to see credentials.`) : ''}
  ${docs.length ? `<div class="gallery">${docs.map(d => `<button class="gcard" data-act="doc.open" data-id="${d.id}">${d.kind === 'image' ? photo(d.data, d.title) : `<div class="photo ph file">${ico('file', 34)}<span>${esc((d.mime || 'file').split('/').pop().toUpperCase())}</span></div>`}<span class="gtitle">${d.priv ? ico('lock', 13) + ' ' : ''}${esc(d.title)}</span><span class="muted small">${esc(d.cat)} · ${esc(fmtLong(isoDay(d.ts)))}</span></button>`).join('')}</div>` : empty('Nothing here yet', 'Upload a photo or a document.')}`;
};
Acts['doc.cat'] = d => { ui.docCat = d.k; render(); };
Acts['doc.open'] = d => openDoc(d.id);

function openDoc(id) {
  const d = S.docs.find(x => x.id === id); if (!d || (d.priv && !can('see_credentials'))) return;
  const acts = [];
  if (d.status !== 'voided' && can('edit_records')) acts.push(btn(`${ico('edit', 14)} Edit details`, 'doc.edit', { id }, 'ghost'));
  if (d.status !== 'voided' && can('void_records')) acts.push(btn('Archive with a reason', 'doc.void', { id }, 'ghost danger-t'));
  openDrawer(d.title, `${d.kind === 'image' ? photo(d.data, d.title, 'large') : `<div class="photo ph file large">${ico('file', 44)}<span>${d.data ? 'Document attached' : 'Sample placeholder'}</span></div>`}
  <p>${badge(esc(d.cat), 'mute')} ${d.priv ? badge(`${ico('lock', 12)} Private`, 'info') : ''} ${d.status === 'voided' ? badge('Archived', 'bad') : ''} ${editedBadge(d)}</p>
  <dl class="facts"><dt>Added by</dt><dd>${person(d.by)}</dd><dt>When</dt><dd>${esc(fmtStamp(d.ts))}</dd>${d.note ? `<dt>Note</dt><dd>${esc(d.note)}</dd>` : ''}${d.voidReason ? `<dt>Archived because</dt><dd>${esc(d.voidReason)}</dd>` : ''}</dl>${historyHtml(d)}<div class="drawer-actions">${acts.join('')}</div>`);
}
Acts['doc.add'] = () => openModal({
  title: 'Upload a photo or document',
  body: `${fileIn('file', 'Choose a file', { accept: 'image/*,application/pdf', hint: 'Photo or PDF.' })}${field('Title', inp('title', { required: true, ph: 'Penicillin on the shelf' }))}${row2(field('Group', sel('cat', DOC_CATS, 'Farm photos')), can('see_credentials') ? field('Privacy', check('priv', 'Private: only people allowed to see credentials', false)) : '<span></span>')}${field('Note (optional)', area('note', '', { rows: 2 }))}`,
  onSubmit: async (d, files) => {
    const f = files.file?.[0]; if (!f) { toast('Please choose a file.', 'bad'); return false; }
    const isImg = f.type.startsWith('image/');
    if (!isImg && f.size > 1.5e6) { toast('This prototype keeps files under 1.5 MB. The full app has no such limit.', 'bad'); return false; }
    const data = isImg ? await shrinkImage(f) : await readAsDataUrl(f);
    S.docs.push({ id: uid('d'), title: d.title.trim(), cat: d.cat, kind: isImg ? 'image' : 'file', data, mime: f.type, by: S.meId, ts: nowIso(), note: d.note.trim(), priv: !!d.priv || d.cat === 'Credentials', edits: [] });
    log('created', 'Document', `Uploaded “${d.title.trim()}” (${d.cat}).`); save(); toast('Uploaded.');
  },
});
Acts['doc.edit'] = d => {
  const x = S.docs.find(y => y.id === d.id);
  openModal({ title: 'Edit details', body: `${field('Title', inp('title', { value: x.title, required: true }))}${field('Group', sel('cat', DOC_CATS, x.cat))}${field('Note', area('note', x.note, { rows: 2 }))}`, onSubmit: f => { applyEdit(x, { title: f.title.trim(), cat: f.cat, note: f.note.trim() }, 'Document', `Edited “${x.title}”`, { title: 'Title', cat: 'Group', note: 'Note' }); save(); toast('Saved. The change is recorded.'); } });
};
Acts['doc.void'] = d => { const x = S.docs.find(y => y.id === d.id); askReason({ title: 'Archive this file?', text: 'It leaves the main list but is kept, with your reason.', confirm: 'Archive', onDone: (_, note) => { x.status = 'voided'; x.voidReason = note; log('voided', 'Document', `Archived “${x.title}”. Reason: ${note}`); save(); toast('Archived.'); } }); };
