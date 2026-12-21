'use strict';
/* Photos and documents: farm photos, medicines, receipts, and private papers (credentials). */

/* The database only sends the documents this person may see. */
const visibleDocs = () => S.docs;

Views.library = () => {
  const cat = ui.docCat;
  const docs = visibleDocs().filter(d => (cat === 'archived' ? d.status === 'voided' : d.status !== 'voided' && (cat === 'all' || d.cat === cat))).sort((a, b) => b.ts.localeCompare(a.ts));
  const cats = [['all', 'All'], ...DOC_CATS.map(c => [c, c])];
  if (can('void_records')) cats.push(['archived', 'Archived']);
  return `${pageHead('Photos and documents', 'Farm photos, pictures of medicines, receipts and papers. Nothing here is ever deleted.', can('add_records') ? btn(`${ico('plus', 16)} Upload`, 'doc.add', {}, 'primary') : '')}
  <div class="filters">${chips(cats, cat, 'doc.cat')}${cat !== 'archived' && docs.length ? pickButton('docs') : ''}</div>
  ${docs.length ? `<div class="gallery">${docs.map(d => { const r = pickRow('docs', d.id, 'doc.open', d.status !== 'voided'); return `<button class="gcard ${r.cls}" data-act="${r.act}" data-id="${d.id}">${r.box}${d.kind === 'image' ? photo(d.data, d.title) : `<div class="photo ph file">${ico('file', 34)}<span>${esc((d.mime || 'file').split('/').pop().toUpperCase())}</span></div>`}<span class="gtitle">${d.priv ? ico('lock', 13) + ' ' : ''}${esc(d.title)}</span><span class="muted small">${esc(d.cat)} · ${esc(fmtLong(isoDay(d.ts)))}</span></button>`; }).join('')}</div>` : empty('Nothing here yet', 'Upload a photo or a document.')}
  ${pickBar('docs', docs.filter(d => d.status !== 'voided').map(d => d.id), [
    btn(`${ico('download', 16)} Download`, 'doc.downloadMany', {}, 'primary'),
    can('edit_records') ? btn('Move', 'doc.moveMany', {}, 'ghost') : '',
    can('void_records') ? btn('Archive', 'doc.archiveMany', {}, 'ghost danger-t') : ''].join(''))}`;
};
Acts['doc.cat'] = d => { ui.docCat = d.k; endPick(); render(); };

/* ---------- many files at once ---------- */
/* Several files download as one .zip, named by their titles, so they arrive together on the phone or computer. */
Acts['doc.downloadMany'] = async () => {
  const ticked = S.docs.filter(d => ui.pick?.ids.has(d.id) && d.data);
  if (!ticked.length) return;
  if (ticked.length === 1) { await saveUrl(ticked[0].data, fileNameFor(ticked[0])); return; }
  const note = toast(`Preparing ${ticked.length} files…`, '', { stay: true });
  try {
    const used = new Set(), entries = [];
    for (const [i, d] of ticked.entries()) {
      note.textContent = `Preparing ${i + 1} of ${ticked.length} files…`;
      let name = fileNameFor(d); while (used.has(name)) name = name.replace(/(\.\w+)$/, `-${i + 1}$1`);
      used.add(name);
      entries.push({ name, data: new Uint8Array(await (await fetch(d.data)).arrayBuffer()) });
    }
    saveBlob(makeZip(entries), `${NOO.fileName}-files-${today()}.zip`);
    toast(`${ticked.length} files saved as one .zip file.`, 'ok');
  } catch { toast('Some files could not be downloaded. Check your connection and try again.', 'bad'); }
  finally { note.dismiss(); }
};
const fileNameFor = d => `${d.title.replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'file'}${d.kind === 'image' ? '.jpg' : d.mime === 'application/pdf' ? '.pdf' : ''}`;
Acts['doc.moveMany'] = () => {
  const ids = pickedIds('docs');
  openModal({ title: `Move ${ids.length} ${plural(ids.length, 'file')} to…`, submit: 'Move',
    body: `${field('Group', sel('cat', DOC_CATS.filter(c => c !== 'Credentials' || can('see_credentials')), 'Farm photos'))}<p class="muted small">Credentials are always kept private.</p>`,
    onSubmit: f => actMany('move_documents', { p_ids: ids, p_category: f.cat }, 'Moved. Each file\'s history shows the change.') });
};
Acts['doc.archiveMany'] = () => {
  const ids = pickedIds('docs');
  askReason({ title: `Archive ${ids.length} ${plural(ids.length, 'file')}?`, text: 'They leave the main list but are kept, with your reason.', confirm: 'Archive',
    onDone: (_, note) => actMany('archive_documents', { p_ids: ids, p_reason: note }, 'Archived.') });
};
Acts['doc.open'] = d => openDoc(d.id);

function openDoc(id) {
  const d = S.docs.find(x => x.id === id); if (!d) return;
  const acts = [];
  if (d.status !== 'voided' && can('edit_records')) acts.push(btn(`${ico('edit', 14)} Edit details`, 'doc.edit', { id }, 'ghost'));
  if (d.status !== 'voided' && can('void_records')) acts.push(btn('Archive with a reason', 'doc.void', { id }, 'ghost danger-t'));
  openDrawer(d.title, `${d.kind === 'image' ? zoomable(d.data, d.title, 'large') : `<div class="photo ph file large">${ico('file', 44)}<span>${esc((d.mime || 'file').split('/').pop().toUpperCase())}</span></div>${d.data ? `<p><a class="btn primary" href="${esc(d.data)}" target="_blank" rel="noopener">Open the document</a></p>` : ''}`}
  <p>${badge(esc(d.cat), 'mute')} ${d.priv ? badge(`${ico('lock', 12)} Private`, 'info') : ''} ${d.status === 'voided' ? badge('Archived', 'bad') : ''} ${editedBadge(d)}</p>
  <dl class="facts"><dt>Added by</dt><dd>${person(d.by)}</dd><dt>When</dt><dd>${esc(fmtStamp(d.ts))}</dd>${d.note ? `<dt>Note</dt><dd>${esc(d.note)}</dd>` : ''}${d.voidReason ? `<dt>Archived because</dt><dd>${esc(d.voidReason)}</dd>` : ''}</dl>${historyHtml(d)}<div class="drawer-actions">${acts.join('')}</div>`);
}
Acts['doc.add'] = () => openModal({
  title: 'Upload photos or documents',
  body: `${fileIn('file', 'Choose files', { accept: 'image/*,application/pdf', hint: `Photos or PDFs, up to ${MAX_FILES} at once, each up to 10 MB.` })}${field('Title', inp('title', { required: true, ph: 'Penicillin on the shelf' }), 'With several files, each gets this title and a number: "Fence repair (2 of 3)".')}${row2(field('Group', sel('cat', DOC_CATS, 'Farm photos')), can('see_credentials') ? field('Privacy', check('priv', 'Private: only people allowed to see credentials', false)) : '<span></span>')}${field('Note (optional)', area('note', '', { rows: 2 }))}`,
  onSubmit: async (d, files) => {
    const list = files.file || []; if (!list.length) { toast('Please choose a file.', 'bad'); return false; }
    const big = list.find(f => f.size > 10e6); if (big) { toast(`"${big.name}" is bigger than 10 MB. Please choose a smaller one.`, 'bad'); return false; }
    if (d.cat === 'Credentials' && !can('see_credentials')) { toast('Only people allowed to see private documents can add credentials.', 'bad'); return false; }
    return addDocuments(list, { title: d.title, cat: d.cat, section: null, priv: !!d.priv || d.cat === 'Credentials', note: d.note });
  },
});
/* One document per file. With several files the titles are numbered so each stays easy to find. */
async function addDocuments(list, { title, cat, section, priv, note }) {
  let saved = 0, queued = 0;
  for (const [i, f] of list.entries()) {
    const name = list.length > 1 ? `${title.trim()} (${i + 1} of ${list.length})` : title;
    const r = await record('add_document', { p_title: name, p_category: cat, p_mime: f.type.startsWith('image/') ? 'image/jpeg' : f.type, p_section: section, p_private: priv, p_note: note },
      { files: { p_path: { area: 'docs', list: [f], one: true } }, label: `File: ${name}`, quiet: true });
    if (!r.ok) { if (saved + queued) { await reload(); toast(`${saved + queued} of ${list.length} kept; the rest were not.`, 'bad'); } return false; }
    r.queued ? queued++ : saved++;
  }
  await reload();
  if (queued) toast(`No signal. ${queued} ${plural(queued, 'file is', 'files are')} kept on this phone and will upload when you are back online.`, 'ok');
  else toast(saved > 1 ? `${saved} files uploaded.` : 'Uploaded.', 'ok');
  return true;
}
Acts['doc.edit'] = d => {
  const x = S.docs.find(y => y.id === d.id);
  openModal({ title: 'Edit details', body: `${field('Title', inp('title', { value: x.title, required: true }))}${field('Group', sel('cat', DOC_CATS, x.cat))}${can('see_credentials') ? check('priv', 'Private: only people allowed to see credentials', x.priv) : ''}${field('Note', area('note', x.note, { rows: 2 }))}`,
    onSubmit: async f => (await act('edit_document', { p_id: x.id, p_title: f.title, p_category: f.cat, p_section: x.sec, p_private: can('see_credentials') ? !!f.priv : x.priv, p_note: f.note }, 'Saved. The change is recorded.')).ok || false });
};
Acts['doc.void'] = d => askReason({ title: 'Archive this file?', text: 'It leaves the main list but is kept, with your reason.', confirm: 'Archive',
  onDone: async (_, note) => (await act('archive_document', { p_id: d.id, p_reason: note }, 'Archived.')).ok || false });
