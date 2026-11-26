import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { exportRbxlx, publishToRoblox } from './exporter.js';

const STORAGE_PROJECT = 'studio_project_v1';
const STORAGE_CLOUD = 'studio_cloud_v1';

const viewport = document.getElementById('viewport');
const explorerList = document.getElementById('explorer-list');
const scriptsList = document.getElementById('scripts-list');
const propsEmpty = document.getElementById('props-empty');
const propsForm = document.getElementById('props-form');
const toastEl = document.getElementById('toast');

const scene = new THREE.Scene();
scene.background = new THREE.Color('#0f1117');

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 1000);
camera.position.set(16, 12, 16);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
viewport.appendChild(renderer.domElement);

scene.add(new THREE.AmbientLight(0xffffff, 0.72));
const dirLight = new THREE.DirectionalLight(0xffffff, 0.9);
dirLight.position.set(25, 40, 20);
scene.add(dirLight);

const grid = new THREE.GridHelper(128, 128, 0x3b82f6, 0x232733);
grid.position.y = 0.01;
scene.add(grid);

const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true;
orbit.dampingFactor = 0.08;
orbit.target.set(0, 1, 0);

const transform = new TransformControls(camera, renderer.domElement);
transform.setSize(0.9);
scene.add(transform);

let snapEnabled = true;
function applySnap() {
  transform.setTranslationSnap(snapEnabled ? 1 : null);
  transform.setRotationSnap(snapEnabled ? THREE.MathUtils.degToRad(15) : null);
  transform.setScaleSnap(snapEnabled ? 1 : null);
}
applySnap();

transform.addEventListener('dragging-changed', (e) => {
  orbit.enabled = !e.value;
});

transform.addEventListener('objectChange', () => {
  if (!selectedPart) return;
  selectedPart.scale.x = Math.max(0.1, selectedPart.scale.x);
  selectedPart.scale.y = Math.max(0.1, selectedPart.scale.y);
  selectedPart.scale.z = Math.max(0.1, selectedPart.scale.z);
  syncPropsFromPart(selectedPart);
});

const parts = [];
let scripts = [];
let selectedPart = null;
let editingScriptId = null;
let currentMode = 'select';
let partCounter = 1;

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toastEl.classList.add('hidden'), 2200);
}

function createGeometry(shape) {
  if (shape === 'Ball') return new THREE.SphereGeometry(0.5, 24, 24);
  if (shape === 'Cylinder') {
    const g = new THREE.CylinderGeometry(0.5, 0.5, 1, 24);
    g.rotateZ(Math.PI / 2);
    return g;
  }
  return new THREE.BoxGeometry(1, 1, 1);
}

function createPart({
  shape = 'Block',
  name = null,
  position = [0, 2, 0],
  size = [4, 1, 2],
  quaternion = null,
  colorHex = '#6366f1',
  anchored = true,
  canCollide = true,
  transparency = 0
} = {}) {
  const mesh = new THREE.Mesh(
    createGeometry(shape),
    new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.45,
      metalness: 0.05,
      transparent: transparency > 0,
      opacity: 1 - transparency
    })
  );

  mesh.position.set(...position);
  mesh.scale.set(...size);
  if (quaternion) mesh.quaternion.set(...quaternion);

  mesh.userData = {
    shape,
    partName: name || `${shape}${partCounter++}`,
    colorHex,
    anchored,
    canCollide,
    transparency
  };

  scene.add(mesh);
  parts.push(mesh);
  renderExplorer();
  return mesh;
}

function saveProject(silent = false) {
  const payload = {
    parts: parts.map((m) => ({
      shape: m.userData.shape,
      name: m.userData.partName,
      position: [m.position.x, m.position.y, m.position.z],
      size: [m.scale.x, m.scale.y, m.scale.z],
      quaternion: [m.quaternion.x, m.quaternion.y, m.quaternion.z, m.quaternion.w],
      colorHex: m.userData.colorHex,
      anchored: m.userData.anchored,
      canCollide: m.userData.canCollide,
      transparency: m.userData.transparency
    })),
    scripts
  };
  localStorage.setItem(STORAGE_PROJECT, JSON.stringify(payload));
  if (!silent) showToast('تم حفظ المشروع محلياً');
}

function loadProject() {
  try {
    const raw = localStorage.getItem(STORAGE_PROJECT);
    if (raw) {
      const data = JSON.parse(raw);
      (data.parts || []).forEach((p) => createPart(p));
      scripts = data.scripts || [];
      partCounter = parts.length + 1;
      renderScripts();
      if (parts.length > 0) return;
    }
  } catch (e) {
    console.warn('Load failed:', e);
  }

  createPart({
    shape: 'Block',
    name: 'Baseplate',
    position: [0, -0.5, 0],
    size: [64, 1, 64],
    colorHex: '#252932'
  });
  const starter = createPart({
    shape: 'Block',
    name: 'Part1',
    position: [0, 1, 0],
    size: [4, 2, 4],
    colorHex: '#3b82f6'
  });
  scripts = [
    {
      id: 'scr_1',
      name: 'MainScript',
      source: 'print("Hello from Mobile Roblox Studio!")\n'
    }
  ];
  partCounter = 2;
  renderScripts();
  selectPart(starter);
}

function selectPart(mesh) {
  selectedPart = mesh;
  if (mesh && currentMode !== 'select') transform.attach(mesh);
  else transform.detach();
  renderExplorer();
  syncPropsFromPart(mesh);
}

function setMode(mode) {
  currentMode = mode;
  document.querySelectorAll('.bottombar .tool-btn').forEach((b) => {
    if (b.id.startsWith('btn-mode-')) b.classList.remove('active');
  });
  document.getElementById(`btn-mode-${mode}`).classList.add('active');

  if (mode === 'select') transform.detach();
  else {
    transform.setMode(mode);
    if (selectedPart) transform.attach(selectedPart);
  }
}

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let downX = 0;
let downY = 0;

renderer.domElement.addEventListener('pointerdown', (e) => {
  downX = e.clientX;
  downY = e.clientY;
});

renderer.domElement.addEventListener('pointerup', (e) => {
  if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6 || transform.dragging) return;
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(parts, false);
  selectPart(hits.length ? hits[0].object : null);
});

function renderExplorer() {
  explorerList.innerHTML = '';
  parts.forEach((mesh) => {
    const li = document.createElement('li');
    li.className = 'explorer-item' + (mesh === selectedPart ? ' selected' : '');
    li.innerHTML = `<span>${mesh.userData.partName}</span><small>${mesh.userData.shape}</small>`;
    li.addEventListener('click', () => selectPart(mesh));
    explorerList.appendChild(li);
  });
}

function renderScripts() {
  scriptsList.innerHTML = '';
  scripts.forEach((scr) => {
    const li = document.createElement('li');
    li.className = 'explorer-item';
    li.innerHTML = `<span>${scr.name}</span><small>Luau</small>`;
    li.addEventListener('click', () => openScriptEditor(scr.id));
    scriptsList.appendChild(li);
  });
}

const inputs = {
  name: document.getElementById('prop-name'),
  color: document.getElementById('prop-color'),
  px: document.getElementById('prop-px'),
  py: document.getElementById('prop-py'),
  pz: document.getElementById('prop-pz'),
  sx: document.getElementById('prop-sx'),
  sy: document.getElementById('prop-sy'),
  sz: document.getElementById('prop-sz'),
  transparency: document.getElementById('prop-transparency'),
  transVal: document.getElementById('prop-trans-val'),
  anchored: document.getElementById('prop-anchored'),
  canCollide: document.getElementById('prop-cancollide')
};

function syncPropsFromPart(mesh) {
  if (!mesh) {
    propsEmpty.classList.remove('hidden');
    propsForm.classList.add('hidden');
    return;
  }
  propsEmpty.classList.add('hidden');
  propsForm.classList.remove('hidden');

  inputs.name.value = mesh.userData.partName;
  inputs.color.value = mesh.userData.colorHex;
  inputs.px.value = Number(mesh.position.x.toFixed(2));
  inputs.py.value = Number(mesh.position.y.toFixed(2));
  inputs.pz.value = Number(mesh.position.z.toFixed(2));
  inputs.sx.value = Number(mesh.scale.x.toFixed(2));
  inputs.sy.value = Number(mesh.scale.y.toFixed(2));
  inputs.sz.value = Number(mesh.scale.z.toFixed(2));
  inputs.transparency.value = mesh.userData.transparency;
  inputs.transVal.textContent = mesh.userData.transparency;
  inputs.anchored.checked = mesh.userData.anchored;
  inputs.canCollide.checked = mesh.userData.canCollide;
}

inputs.name.addEventListener('input', () => {
  if (!selectedPart) return;
  selectedPart.userData.partName = inputs.name.value || 'Part';
  renderExplorer();
});
inputs.color.addEventListener('input', () => {
  if (!selectedPart) return;
  selectedPart.userData.colorHex = inputs.color.value;
  selectedPart.material.color.set(inputs.color.value);
});
['px', 'py', 'pz'].forEach((k, i) => {
  inputs[k].addEventListener('change', () => {
    if (selectedPart) selectedPart.position.setComponent(i, parseFloat(inputs[k].value) || 0);
  });
});
['sx', 'sy', 'sz'].forEach((k, i) => {
  inputs[k].addEventListener('change', () => {
    if (selectedPart) selectedPart.scale.setComponent(i, Math.max(0.1, parseFloat(inputs[k].value) || 1));
  });
});
inputs.transparency.addEventListener('input', () => {
  if (!selectedPart) return;
  const v = parseFloat(inputs.transparency.value);
  selectedPart.userData.transparency = v;
  selectedPart.material.transparent = v > 0;
  selectedPart.material.opacity = 1 - v;
  inputs.transVal.textContent = v;
});
inputs.anchored.addEventListener('change', () => {
  if (selectedPart) selectedPart.userData.anchored = inputs.anchored.checked;
});
inputs.canCollide.addEventListener('change', () => {
  if (selectedPart) selectedPart.userData.canCollide = inputs.canCollide.checked;
});

const modalScript = document.getElementById('modal-script');
const scriptNameInput = document.getElementById('script-name-input');
const scriptCodeInput = document.getElementById('script-code-input');

function openScriptEditor(id) {
  const scr = scripts.find((s) => s.id === id);
  if (!scr) return;
  editingScriptId = id;
  scriptNameInput.value = scr.name;
  scriptCodeInput.value = scr.source;
  modalScript.classList.remove('hidden');
}

document.getElementById('btn-add-script').addEventListener('click', () => {
  const id = 'scr_' + Date.now();
  const scr = { id, name: `Script${scripts.length + 1}`, source: '-- Luau Script\n' };
  scripts.push(scr);
  renderScripts();
  openScriptEditor(id);
});

document.getElementById('btn-save-script').addEventListener('click', () => {
  const scr = scripts.find((s) => s.id === editingScriptId);
  if (scr) {
    scr.name = scriptNameInput.value.trim() || 'Script';
    scr.source = scriptCodeInput.value;
    renderScripts();
    saveProject(true);
    showToast('تم حفظ السكربت');
  }
  modalScript.classList.add('hidden');
});

document.getElementById('btn-delete-script').addEventListener('click', () => {
  scripts = scripts.filter((s) => s.id !== editingScriptId);
  renderScripts();
  saveProject(true);
  modalScript.classList.add('hidden');
  showToast('تم حذف السكربت');
});

document.querySelectorAll('.quick-keys button').forEach((btn) => {
  btn.addEventListener('click', () => {
    const text = btn.dataset.insert;
    const start = scriptCodeInput.selectionStart;
    const end = scriptCodeInput.selectionEnd;
    scriptCodeInput.value =
      scriptCodeInput.value.slice(0, start) + text + scriptCodeInput.value.slice(end);
    scriptCodeInput.selectionStart = scriptCodeInput.selectionEnd = start + text.length;
    scriptCodeInput.focus();
  });
});

const modalCloud = document.getElementById('modal-cloud');
const cloudUniverse = document.getElementById('cloud-universe');
const cloudPlace = document.getElementById('cloud-place');
const cloudApiKey = document.getElementById('cloud-apikey');
const cloudStatus = document.getElementById('cloud-status');

function loadCloudSettings() {
  try {
    const c = JSON.parse(localStorage.getItem(STORAGE_CLOUD) || '{}');
    cloudUniverse.value = c.universeId || '';
    cloudPlace.value = c.placeId || '';
    cloudApiKey.value = c.apiKey || '';
  } catch {}
}

function saveCloudSettings() {
  localStorage.setItem(
    STORAGE_CLOUD,
    JSON.stringify({
      universeId: cloudUniverse.value.trim(),
      placeId: cloudPlace.value.trim(),
      apiKey: cloudApiKey.value.trim()
    })
  );
}

document.getElementById('btn-open-cloud').addEventListener('click', () => {
  loadCloudSettings();
  cloudStatus.textContent = '';
  modalCloud.classList.remove('hidden');
});

document.getElementById('btn-publish-roblox').addEventListener('click', async () => {
  saveCloudSettings();
  const universeId = cloudUniverse.value.trim();
  const placeId = cloudPlace.value.trim();
  const apiKey = cloudApiKey.value.trim();

  if (!universeId || !placeId || !apiKey) {
    cloudStatus.textContent = 'أكمل جميع الحقول أولاً';
    return;
  }

  cloudStatus.textContent = 'جاري الرفع والنشر على روبلوكس...';
  try {
    const res = await publishToRoblox({ universeId, placeId, apiKey, parts, scripts });
    saveProject(true);
    cloudStatus.textContent = `تم النشر بنجاح (النسخة رقم ${res.versionNumber || 'الجديدة'})`;
  } catch (err) {
    cloudStatus.textContent = `خطأ: ${err.message}`;
  }
});

document.getElementById('btn-play-roblox').addEventListener('click', () => {
  saveCloudSettings();
  const placeId = cloudPlace.value.trim();
  if (!placeId) {
    cloudStatus.textContent = 'أدخل Place ID أولاً';
    return;
  }
  window.location.href = `roblox://experiences/start?placeId=${encodeURIComponent(placeId)}`;
});

document.getElementById('btn-add-block').addEventListener('click', () => {
  selectPart(createPart({ shape: 'Block', position: [0, 3, 0], size: [4, 2, 4] }));
  setMode('translate');
});
document.getElementById('btn-add-sphere').addEventListener('click', () => {
  selectPart(createPart({ shape: 'Ball', position: [0, 3, 0], size: [3, 3, 3], colorHex: '#10b981' }));
  setMode('translate');
});
document.getElementById('btn-add-cylinder').addEventListener('click', () => {
  selectPart(createPart({ shape: 'Cylinder', position: [0, 3, 0], size: [3, 3, 3], colorHex: '#f59e0b' }));
  setMode('translate');
});

document.getElementById('btn-mode-select').addEventListener('click', () => setMode('select'));
document.getElementById('btn-mode-translate').addEventListener('click', () => setMode('translate'));
document.getElementById('btn-mode-rotate').addEventListener('click', () => setMode('rotate'));
document.getElementById('btn-mode-scale').addEventListener('click', () => setMode('scale'));

document.getElementById('btn-snap').addEventListener('click', (e) => {
  snapEnabled = !snapEnabled;
  applySnap();
  e.target.classList.toggle('active', snapEnabled);
  e.target.textContent = snapEnabled ? 'Snap: 1' : 'Snap: Off';
});

document.getElementById('btn-duplicate').addEventListener('click', () => {
  if (!selectedPart) return showToast('اختر مجسماً أولاً');
  const d = selectedPart.userData;
  const clone = createPart({
    shape: d.shape,
    name: `${d.partName}_Copy`,
    position: [selectedPart.position.x + 2, selectedPart.position.y, selectedPart.position.z],
    size: [selectedPart.scale.x, selectedPart.scale.y, selectedPart.scale.z],
    quaternion: [selectedPart.quaternion.x, selectedPart.quaternion.y, selectedPart.quaternion.z, selectedPart.quaternion.w],
    colorHex: d.colorHex,
    anchored: d.anchored,
    canCollide: d.canCollide,
    transparency: d.transparency
  });
  selectPart(clone);
  showToast('تم النسخ');
});

document.getElementById('btn-save').addEventListener('click', () => saveProject(false));

document.getElementById('btn-delete').addEventListener('click', () => {
  if (!selectedPart) return showToast('اختر مجسماً أولاً');
  const idx = parts.indexOf(selectedPart);
  if (idx !== -1) parts.splice(idx, 1);
  transform.detach();
  scene.remove(selectedPart);
  selectedPart.geometry.dispose();
  selectedPart.material.dispose();
  selectPart(null);
  showToast('تم الحذف');
});

document.getElementById('btn-export').addEventListener('click', async () => {
  try {
    await exportRbxlx(parts, scripts);
    showToast('تم تصدير .rbxlx');
  } catch (e) {
    showToast('تم إلغاء التصدير');
  }
});

document.getElementById('btn-toggle-explorer').addEventListener('click', () => {
  document.getElementById('panel-explorer').classList.toggle('hidden');
});
document.getElementById('btn-toggle-props').addEventListener('click', () => {
  document.getElementById('panel-props').classList.toggle('hidden');
});
document.querySelectorAll('.close-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.getElementById(btn.dataset.close).classList.add('hidden');
  });
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

loadProject();

function animate() {
  requestAnimationFrame(animate);
  orbit.update();
  renderer.render(scene, camera);
}
animate();
// ربط حساب روبلوكس وجلب ألعاب الحساب تلقائياً
const cloudUsername = document.getElementById('cloud-username');
const accountBadge = document.getElementById('account-badge');
const gamesWrap = document.getElementById('games-picker-wrap');
const gamesSelect = document.getElementById('cloud-games-select');
let linkedGames = [];

try {
  const savedCloud = JSON.parse(localStorage.getItem('studio_cloud_v1') || '{}');
  if (savedCloud.username && cloudUsername) cloudUsername.value = savedCloud.username;
} catch {}

document.getElementById('btn-link-account')?.addEventListener('click', async () => {
  const uname = cloudUsername.value.trim();
  if (!uname) {
    cloudStatus.textContent = 'اكتب اسم حسابك في روبلوكس أولاً';
    return;
  }
  cloudStatus.textContent = 'جاري ربط الحساب وجلب ألعابك...';
  try {
    const uRes = await fetch('https://users.roblox.com/v1/usernames/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usernames: [uname], excludeBannedUsers: false })
    });
    const uData = await uRes.json();
    const user = uData.data && uData.data[0];
    if (!user) throw new Error('لم يتم العثور على هذا الحساب');

    accountBadge.textContent = `تم الربط بالحساب: ${user.displayName} (@${user.name}) — ID: ${user.id}`;
    accountBadge.classList.remove('hidden');

    const prev = JSON.parse(localStorage.getItem('studio_cloud_v1') || '{}');
    localStorage.setItem('studio_cloud_v1', JSON.stringify({ ...prev, username: user.name }));

    const gRes = await fetch(`https://games.roblox.com/v2/users/${user.id}/games?limit=50`);
    const gData = await gRes.json();
    linkedGames = gData.data || [];

    gamesSelect.innerHTML = '';
    if (linkedGames.length > 0) {
      linkedGames.forEach((g, idx) => {
        const opt = document.createElement('option');
        opt.value = idx;
        opt.textContent = `${g.name} (Place: ${g.rootPlace?.id || ''})`;
        gamesSelect.appendChild(opt);
      });
      gamesWrap.classList.remove('hidden');
      cloudUniverse.value = linkedGames[0].id || '';
      cloudPlace.value = linkedGames[0].rootPlace?.id || '';
      cloudStatus.textContent = `تم جلب ${linkedGames.length} لعبة بنجاح، أضف API Key واضغط حفظ ونشر`;
    } else {
      gamesWrap.classList.add('hidden');
      cloudStatus.textContent = 'تم ربط الحساب، لكن لا توجد ألعاب عامة. أدخل Universe ID وPlace ID يدوياً';
    }
  } catch (err) {
    cloudStatus.textContent = `تعذّر الربط: ${err.message}`;
  }
});

gamesSelect?.addEventListener('change', () => {
  const g = linkedGames[Number(gamesSelect.value)];
  if (!g) return;
  cloudUniverse.value = g.id || '';
  cloudPlace.value = g.rootPlace?.id || '';
});