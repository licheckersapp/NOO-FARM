'use strict';
/* Language. English is the full app. Luganda covers the menus, page names and the most common buttons for now.
   Every Luganda word here is a DRAFT until a Luganda speaker on the farm has checked it: change a line below,
   and words not listed simply stay in English. The choice is kept on each phone. */

const LANGS = { en: 'English', lg: 'Luganda (draft)' };
const LG = {
  // menu and page names
  'Home': 'Awaka', 'Livestock': 'Ebisolo', 'Health calendar': 'Kalenda y’obulamu', 'Production': 'Ebivaamu',
  'Money': 'Ssente', 'People': 'Abantu', 'Jobs': 'Emirimu', 'Equipment': 'Ebikozesebwa', 'Photos and documents': 'Ebifaananyi n’ebiwandiiko',
  'Farm map': 'Maapu ya faamu', 'Checklists': 'Ebyokukebera', 'Chat': 'Okwogera', 'Audit trail': 'Ebyafaayo by’ebikoleddwa',
  'Settings': 'Ensengeka', 'More': 'Ebirala', 'Menu': 'Menyu',
  // common buttons
  'Save': 'Tereka', 'Cancel': 'Sazaamu', 'Send': 'Weereza', 'Give': 'Wa', 'Yes': 'Yee', 'No': 'Nedda',
  'Send report': 'Weereza lipoota', 'Send for checking': 'Weereza bakebere', 'Make checklist': 'Kola olukalala',
  'Yes, I received it': 'Yee, nzifunye',
};
const DICTS = { lg: LG };

let lang = (() => { try { return localStorage.getItem('oon-lang') || 'en'; } catch { return 'en'; } })();
const t = s => (lang !== 'en' && DICTS[lang]?.[s]) || s;
function setLang(code) {
  lang = LANGS[code] ? code : 'en';
  try { localStorage.setItem('oon-lang', lang); } catch { /* private mode: lasts until the app closes */ }
  document.documentElement.lang = lang;
}
document.documentElement.lang = lang;
