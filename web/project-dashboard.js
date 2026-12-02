const DB_NAME = 'kartu-musik-local';
const DB_VERSION = 1;
const STORE = 'projects';
const $ = (id) => document.getElementById(id);
let activeId = null;
let saveTimer = 0;
let ready = false;

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function transaction(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const store = tx.objectStore(STORE);
    let result;
    try { result = fn(store); } catch (e) { reject(e); db.close(); return; }
    tx.oncomplete = () => { db.close(); resolve(result?.result); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
  });
}
const allProjects = () => new Promise(async (resolve, reject) => {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => resolve(req.result.sort((a,b) => b.updatedAt-a.updatedAt));
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  } catch (e) { reject(e); }
});
const getProject = (id) => new Promise(async (resolve, reject) => {
  try {
    const db = await openDb(); const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).get(id);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  } catch (e) { reject(e); }
});
const putProject = (project) => transaction('readwrite', store => store.put(project));
const removeProject = (id) => transaction('readwrite', store => store.delete(id));

function fileFromInput(id) {
  const el = $(id);
  return el?.files?.[0] || null;
}
function snapshot(project) {
  const values = {};
  document.querySelectorAll('#viewDash input:not([type=file]), #viewDash select').forEach(el => {
    if (el.id) values[el.id] = el.value;
  });
  const selectedTemplate = document.querySelector('#catalog [data-tpl][aria-pressed="true"]')?.dataset.tpl || 'ios';
  const orientation = document.querySelector('#orSeg [aria-pressed="true"]')?.dataset.orient || 'portrait';
  const bgMode = document.querySelector('#bgSeg [aria-pressed="true"]')?.dataset.mode || 'album';
  return {
    ...project, values: { ...(project.values || {}), ...values }, template: selectedTemplate, orientation, bgMode,
    artFile: project.artFile || null, bgFile: project.bgFile || null, audioFile: project.audioFile || null,
    name: (values['f-title'] || project.name || 'Project tanpa judul').trim() || 'Project tanpa judul',
    updatedAt: Date.now()
  };
}
async function saveActive() {
  if (!activeId) return;
  try {
    const existing = await getProject(activeId);
    if (!existing) return;
    const p = snapshot(existing);
    p.artFile = existing.artFile || null;
    p.bgFile = existing.bgFile || null;
    p.audioFile = existing.audioFile || null;
    await putProject(p);
    await renderList();
  } catch (e) { console.error('Project save failed', e); }
}
function scheduleSave() {
  if (!activeId) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveActive, 450);
}
function safeText(s) { return String(s || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
async function renderList() {
  const host = $('projectList'); host.replaceChildren();
  const projects = await allProjects();
  $('projectEmpty').hidden = projects.length > 0;
  for (const p of projects) {
    const card = document.createElement('article'); card.className = 'project-card';
    const img = document.createElement('img'); img.className = 'project-cover'; img.alt = '';
    if (p.artFile) { const url = URL.createObjectURL(p.artFile); img.onload = () => URL.revokeObjectURL(url); img.src = url; }
    const title = document.createElement('h3'); title.textContent = p.name || 'Project tanpa judul';
    const date = document.createElement('p'); date.textContent = 'Diperbarui ' + new Date(p.updatedAt).toLocaleString('id-ID');
    const actions = document.createElement('div'); actions.className = 'project-card-actions';
    const open = document.createElement('button'); open.className = 'btn primary'; open.type = 'button'; open.textContent = 'Buka';
    open.addEventListener('click', () => navigateProject(p.id));
    const del = document.createElement('button'); del.className = 'btn'; del.type = 'button'; del.textContent = 'Hapus';
    del.addEventListener('click', async () => {
      if (!confirm('Hapus project ini dari penyimpanan perangkat?')) return;
      await removeProject(p.id); if (activeId === p.id) activeId = null; await renderList();
    });
    actions.append(open, del); card.append(img, title, date, actions); host.append(card);
  }
}
function setProjectPage(active) {
  document.documentElement.dataset.projectActive = active ? 'true' : 'false';
  $('projectHome').hidden = active;
  $('viewDash').hidden = !active;
  $('viewPlayer').hidden = true;
  $('st1').setAttribute('aria-current', 'step'); $('st2').removeAttribute('aria-current');
  window.scrollTo(0, 0);
}
function navigateProject(id) {
  location.href = location.pathname + '?project=' + encodeURIComponent(id);
}
async function newProject() {
  const p = { id: crypto.randomUUID(), name: 'Project baru', createdAt: Date.now(), updatedAt: Date.now(),
    values: {}, template: 'ios', orientation: 'portrait', bgMode: 'album',
    artFile: null, bgFile: null, audioFile: null };
  await putProject(p);
  navigateProject(p.id);
}
async function restoreFile(id, file) {
  if (!file) return;
  const input = $(id);
  const transfer = new DataTransfer(); transfer.items.add(file); input.files = transfer.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
}
async function openProject(id) {
  const p = await getProject(id); if (!p) return;
  activeId = id;
  setProjectPage(true);
  await new Promise(resolve => {
    if (ready) resolve(); else window.addEventListener('kartu-musik-ready', resolve, { once: true });
  });
  const tpl = document.querySelector('#catalog [data-tpl="' + CSS.escape(p.template || 'ios') + '"]');
  if (tpl) tpl.click();
  const orient = document.querySelector('#orSeg [data-orient="' + (p.orientation || 'portrait') + '"]');
  if (orient) orient.click();
  const bg = document.querySelector('#bgSeg [data-mode="' + (p.bgMode || 'album') + '"]');
  if (bg) bg.click();
  await restoreFile('artFile', p.artFile);
  await restoreFile('bgFile', p.bgFile);
  await restoreFile('audFile', p.audioFile);
  // Audio loading may infer a title from its filename; restore the user's
  // saved text and settings after all asset handlers have run.
  for (const [id, value] of Object.entries(p.values || {})) {
    const el = $(id); if (el && el.type !== 'file') {
      el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }
  setProjectPage(true);
}
document.addEventListener('input', e => { if (e.target.closest('#viewDash')) scheduleSave(); });
document.addEventListener('click', e => { if (e.target.closest('#viewDash, #catalog')) scheduleSave(); });
document.addEventListener('change', e => {
  const el = e.target;
  if (el.id === 'bgFile') {
    const file = el.files?.[0];
    if (file && (file.type === 'image/gif' || file.name.toLowerCase().endsWith('.gif'))) {
      el.value = ''; alert('GIF hanya bisa digunakan sebagai foto album. Latar belakang harus gambar diam.'); return;
    }
    if (activeId && file) getProject(activeId).then(p => putProject({...p, bgFile:file, updatedAt:Date.now()}));
  }
  if (el.id === 'artFile' || el.id === 'audFile') {
    const file = el.files?.[0];
    if (activeId && file) getProject(activeId).then(p => putProject({...p, [el.id === 'artFile' ? 'artFile' : 'audioFile']:file, updatedAt:Date.now()}));
  }
  if (el.closest('#viewDash')) scheduleSave();
}, true);
$('newProject').addEventListener('click', newProject);
$('backToProjects').addEventListener('click', async () => {
  setProjectPage(false);
  await saveActive();
  activeId = null;
  history.replaceState(null, '', location.pathname);
  await renderList();
});
window.addEventListener('kartu-musik-ready', () => {
  ready = true;
  const projectId = new URLSearchParams(location.search).get('project');
  if (projectId) openProject(projectId).catch(console.error);
});
document.documentElement.dataset.projectActive = 'false';
$('projectHome').hidden = false;
$('viewDash').hidden = true;
renderList().catch(console.error);
