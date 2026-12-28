const $ = (id) => document.getElementById(id);
let profiles = {}, look = {}, current;

const guard = (action) => async (...args) => {
  try { await action(...args); }
  catch (error) { alert(error.message.replace(/^Error invoking.*?Error: /, '')); }
};
const option = (value, text = value) => new Option(text, value);

function show() {
  const p = profiles[current];
  $('profile').replaceChildren(...Object.entries(profiles).map(([id, x]) => option(id, x.name)));
  $('profile').value = current;
  if (p.version) $('version').value = p.version;
  $('fabric').checked = p.fabric;
  $('ram').value = p.ram;
  $('ramValue').textContent = p.ram;
}

function save() {
  Object.assign(profiles[current], { version: $('version').value, fabric: $('fabric').checked, ram: Number($('ram').value) });
  $('ramValue').textContent = $('ram').value;
  return api('save', profiles);
}

const askName = (title, value) => new Promise((done) => {
  $('nameTitle').textContent = title;
  $('name').value = value;
  $('nameBox').returnValue = '';
  $('nameBox').showModal();
  $('nameBox').onclose = () => done($('nameBox').returnValue === 'ok' ? $('name').value.trim() : '');
});

function applyLook() {
  document.documentElement.style.setProperty('--accent', look.color || '#8b6cf0');
  document.body.style.backgroundImage = look.image ? `url("${look.image}")` : '';
  $('bg').hidden = Boolean(look.image);  // własny obraz zastępuje film
  $('color').value = look.color || '#8b6cf0';
  $('snow').checked = look.snow !== false;
  document.querySelectorAll('.flake').forEach((f) => f.remove());
  for (let i = 0; look.snow !== false && i < 60; i++) {
    const flake = document.createElement('div');
    flake.className = 'flake';
    flake.style.left = `${Math.random() * 100}vw`;
    flake.style.animationDuration = `${6 + Math.random() * 8}s`;
    flake.style.animationDelay = `-${Math.random() * 10}s`;
    document.body.append(flake);
  }
}
const changeLook = (change) => { Object.assign(look, change); applyLook(); return api('saveLook', look); };

const find = guard(async () => {
  $('results').textContent = 'Szukam…';
  const game = $('version').value;
  const hits = await api('search', $('query').value, game);
  $('results').replaceChildren(...hits.map((hit) => {
    const row = document.createElement('div');
    row.className = 'row';
    const title = document.createElement('span');
    title.textContent = hit.title;
    const button = document.createElement('button');
    button.textContent = 'Pobierz';
    button.onclick = guard(async () => {
      button.textContent = 'Pobieram…';
      try {
        await api('install', hit.project_id, game, current);
        button.textContent = 'Gotowe ✓';
        $('fabric').checked = true;
        await save();
      } catch (error) { button.textContent = 'Pobierz'; throw error; }
    });
    row.append(title, button);
    return row;
  }));
  if (!hits.length) $('results').textContent = 'Brak modów dla tej wersji.';
});

$('profile').onchange = () => { current = $('profile').value; show(); };
for (const id of ['version', 'fabric', 'ram']) $(id).onchange = guard(save);
$('add').onclick = guard(async () => {
  const name = await askName('Nazwa nowego profilu', '');
  if (!name) return;
  const id = Date.now().toString(36);
  profiles[id] = { ...profiles[current], name };
  current = id;
  show();
  await save();
});
$('rename').onclick = guard(async () => {
  const name = await askName('Nowa nazwa profilu', profiles[current].name);
  if (!name) return;
  profiles[current].name = name;
  show();
  await save();
});
$('remove').onclick = guard(async () => {
  if (Object.keys(profiles).length === 1) return alert('Musi zostać jeden profil.');
  if (!confirm('Usunąć profil z listy? Światy i mody zostaną na dysku.')) return;
  delete profiles[current];
  current = Object.keys(profiles)[0];
  show();
  await save();
});
$('play').onclick = guard(async () => { await save(); await api('play', current, profiles[current]); });
$('mods').onclick = () => { $('modBox').showModal(); find(); };
$('find').onclick = find;
$('query').onkeydown = (e) => { if (e.key === 'Enter') find(); };
$('folder').onclick = () => api('modsFolder', current);
$('settings').onclick = () => $('lookBox').showModal();
$('color').oninput = () => changeLook({ color: $('color').value });
$('snow').onchange = () => changeLook({ snow: $('snow').checked });
$('pick').onclick = guard(async () => { const image = await api('background'); if (image) await changeLook({ image }); });
$('clear').onclick = () => changeLook({ image: null });

guard(async () => {
  ({ profiles, look } = await api('load'));
  applyLook();
  let versions = ['1.21.4'];
  try { versions = await api('versions'); } catch { alert('Brak sieci: nie pobrano listy wersji.'); }
  $('version').replaceChildren(...versions.map((v) => option(v)));
  if (!Object.keys(profiles).length) profiles.main = { name: 'Elec-Client', version: versions[0], fabric: false, ram: 4 };
  current = Object.keys(profiles)[0];
  show();
})();
