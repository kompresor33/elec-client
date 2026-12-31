const $ = (id) => document.getElementById(id);
let profiles = {}, look = {}, current;

const guard = (action) => async (...args) => {
  try { await action(...args); }
  catch (error) { alert(error.message.replace(/^Error invoking.*?Error: /, '')); }
};
const option = (value, text = value) => new Option(text, value);

const LOADERS = { vanilla: 'Vanilla', fabric: 'Fabric', forge: 'Forge', neoforge: 'NeoForge' };
const loaderOf = (p) => p.loader || (p.fabric ? 'fabric' : 'vanilla');
const modLoader = (p) => loaderOf(p) === 'vanilla' ? 'fabric' : loaderOf(p);

function drawList() {
  $('list').replaceChildren(...Object.entries(profiles).map(([id, p]) => {
    const card = document.createElement('div');
    card.className = id === current ? 'card on' : 'card';
    card.innerHTML = '<img class="icon" src="elec-profilowe.png" alt=""><div class="info"><span></span><small></small></div>';
    card.querySelector('span').textContent = p.name;
    card.querySelector('small').textContent = `${LOADERS[loaderOf(p)]} ${p.version || ''} · ${p.ram} GB RAM`;
    const go = document.createElement('button');
    go.className = 'go';
    go.textContent = '▶ Graj';
    go.onclick = guard(async () => { current = id; show(); await save(); await api('play', id, profiles[id]); });
    const gear = document.createElement('button');
    gear.textContent = '⚙';
    gear.setAttribute('aria-label', 'Ustawienia profilu');
    gear.onclick = () => { current = id; show(); $('editBox').showModal(); };
    card.onclick = () => { current = id; show(); };
    card.append(go, gear);
    return card;
  }));
}

function show() {
  drawList();
  refreshMods().catch(() => {});
  const p = profiles[current];
  $('profile').replaceChildren(...Object.entries(profiles).map(([id, x]) => option(id, x.name)));
  $('profile').value = current;
  if (p.version) $('version').value = p.version;
  $('loader').value = loaderOf(p);
  $('ram').value = p.ram;
  $('ramValue').textContent = p.ram;
}

function save() {
  Object.assign(profiles[current], { version: $('version').value, loader: $('loader').value, ram: Number($('ram').value) });
  $('ramValue').textContent = $('ram').value;
  drawList();
  return api('save', profiles);
}

const askName = (title, value) => new Promise((done) => {
  $('nameTitle').textContent = title;
  $('name').value = value;
  $('nameBox').returnValue = '';
  $('nameBox').showModal();
  $('nameBox').onclose = () => done($('nameBox').returnValue === 'ok' ? $('name').value.trim() : '');
});

async function showSkin() {
  const nick = look.nick || await api('player');
  $('nick').value = look.nick || '';
  $('skin').hidden = true;
  if (!nick || !/^\w{3,16}$/.test(nick)) return;
  $('skin').onload = () => { $('skin').hidden = false; };
  $('skin').src = `https://mc-heads.net/body/${nick}/right`;
  $('nameTag').textContent = nick;
}

function applyLook() {
  document.documentElement.style.setProperty('--accent', look.color || '#8b6cf0');
  $('hero').style.backgroundImage = look.image ? `url("${look.image}")` : '';
  $('bg').hidden = Boolean(look.image);  // własny obraz zastępuje film
  $('color').value = look.color || '#8b6cf0';
  $('snow').checked = look.snow !== false;
  $('lang').value = look.lang || 'pl';
  $('flakes').value = look.flakes || 60;
  $('defRam').value = look.ram || 4;
  $('discord').checked = look.discord !== false;
  $('minimize').checked = Boolean(look.minimize);
  if (look.lang === 'en') startEnglish();
  document.querySelectorAll('.flake').forEach((f) => f.remove());
  for (let i = 0; look.snow !== false && i < (look.flakes || 60); i++) {
    const flake = document.createElement('div');
    flake.className = 'flake';
    flake.style.left = `${Math.random() * 100}vw`;
    flake.style.animationDuration = `${6 + Math.random() * 8}s`;
    flake.style.animationDelay = `-${Math.random() * 10}s`;
    document.body.append(flake);
  }
}
const changeLook = (change) => { Object.assign(look, change); applyLook(); return api('saveLook', look); };

let have = [], offset = 0;
const el = (tag, className, text = '') => Object.assign(document.createElement(tag), { className, textContent: text });

async function refreshMods() {
  const id = current;
  const list = await api('installed', id);
  if (id !== current) return;
  have = list;
  $('myTitle').textContent = `Mody w profilu ${profiles[id].name} (${list.length})`;
  $('myMods').replaceChildren(...list.map(({ file }) => {
    const row = el('div', 'row mod');
    const remove = el('button', '', 'Usuń');
    remove.onclick = guard(async () => {
      if (!confirm(`Przenieść ${file} do kosza?`)) return;
      await api('removeMod', id, file);
      await refreshMods();
    });
    row.append(el('span', 'grow', file), remove);
    return row;
  }));
}

async function enableFabric() {
  profiles[current].loader = modLoader(profiles[current]);
  $('loader').value = profiles[current].loader;
  await save();
}

function modRow(hit, game, id) {
  const row = el('div', 'row mod');
  const icon = el('img', 'modIcon');
  icon.src = hit.icon_url || 'elec-profilowe.png';
  const info = el('div', 'grow');
  info.append(el('b', '', hit.title), el('small', '', hit.description),
    el('small', '', `⬇ ${hit.downloads.toLocaleString('pl-PL')}`));
  const done = have.some((x) => x.project === hit.project_id);
  const button = el('button', done ? '' : 'go', done ? '✓ Zainstalowano' : '+ Dodaj');
  button.disabled = done;
  button.onclick = guard(async () => {
    button.disabled = true;
    button.textContent = 'Pobieram…';
    try {
      await api('install', hit.project_id, game, id, modLoader(profiles[id]));
      button.textContent = '✓ Zainstalowano';
      await enableFabric();
      await refreshMods();
    } catch (error) { button.disabled = false; button.textContent = '+ Dodaj'; throw error; }
  });
  row.append(icon, info, button);
  return row;
}

const find = guard(async (more) => {
  if (more !== true) { offset = 0; $('results').replaceChildren(); }
  const game = $('version').value, id = current;
  await refreshMods();
  const data = await api('search', $('query').value, game, offset, modLoader(profiles[id]));
  $('results').append(...data.hits.map((hit) => modRow(hit, game, id)));
  offset += data.hits.length;
  $('more').hidden = offset >= data.total_hits;
  if (!offset) $('results').textContent = 'Brak modów dla tej wersji.';
});

$('profile').onchange = () => { current = $('profile').value; show(); };
for (const id of ['version', 'loader', 'ram']) $(id).onchange = guard(save);
$('add').onclick = () => {
  $('newName').value = '';
  $('newVersion').value = $('version').options[0].value;
  $('newBox').returnValue = '';
  $('newBox').showModal();
};
$('newBox').onclose = guard(async () => {
  const name = $('newName').value.trim();
  if ($('newBox').returnValue !== 'ok' || !name) return;
  current = Date.now().toString(36);
  profiles[current] = { name, version: $('newVersion').value, fabric: true, ram: look.ram || 4 };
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
$('manage').onclick = () => $('editBox').showModal();
$('mods').onclick = () => { $('modBox').showModal(); find(); };
$('more').onclick = () => find(true);
$('find').onclick = () => find();
$('query').onkeydown = (e) => { if (e.key === 'Enter') find(); };
$('folder').onclick = () => api('modsFolder', current);
window.addEventListener('focus', guard(() => current && refreshMods()));  // po wrzuceniu plików do folderu
window.ondragover = (e) => e.preventDefault();
window.ondrop = guard(async (e) => {
  e.preventDefault();
  const paths = [...e.dataTransfer.files].map((f) => filePath(f));
  if (!await api('addFiles', current, paths)) return alert('Przeciągnij pliki modów .jar');
  await enableFabric();
  await refreshMods();
});
$('settings').onclick = () => $('lookBox').showModal();
$('color').oninput = () => changeLook({ color: $('color').value });
$('snow').onchange = () => changeLook({ snow: $('snow').checked });
$('pick').onclick = guard(async () => { const image = await api('background'); if (image) await changeLook({ image }); });
$('nick').onchange = guard(async () => { await changeLook({ nick: $('nick').value.trim() }); await showSkin(); });
$('clear').onclick = () => changeLook({ image: null });

guard(async () => {
  ({ profiles, look } = await api('load'));
  applyLook();
  showSkin();
  let versions = ['1.21.4'];
  try { versions = await api('versions'); } catch { alert('Brak sieci: nie pobrano listy wersji.'); }
  $('version').replaceChildren(...versions.map((v) => option(v)));
  $('newVersion').replaceChildren(...versions.map((v) => option(v)));
  if (!Object.keys(profiles).length) profiles.main = { name: 'Elec-Client', version: versions[0], fabric: false, ram: 4 };
  current = Object.keys(profiles)[0];
  show();
})();

// Serwery
const SERVERS = ['hypixel.net', 'anarchia.gg', 'minestar.gg', 'mcpvp.club', 'minemen.club', 'craftcube.pl', 'craftmc.pl'];
const joinServer = guard(async (address) => {
  if (!address) return;
  await api('addServer', current, address);
  await save();
  await api('play', current, profiles[current]);
  alert(`Dodano ${address}. W grze wejdź w Tryb wieloosobowy.`);
});
$('serverList').replaceChildren(...SERVERS.map((address) => {
  const row = el('div', 'row mod');
  const icon = el('img', '');
  icon.src = `https://api.mcstatus.io/v2/icon/${address}`;
  const info = el('div', 'grow');
  const status = el('small', '', 'Sprawdzam…');
  info.append(el('b', '', address), status);
  fetch(`https://api.mcstatus.io/v2/status/java/${address}`).then((res) => res.json())
    .then((data) => { status.textContent = data.online ? `🟢 ${data.players.online.toLocaleString('pl-PL')} graczy` : '🔴 offline'; })
    .catch(() => { status.textContent = 'Brak danych'; });
  const button = el('button', 'go', 'Dołącz');
  button.onclick = () => joinServer(address);
  row.append(icon, info, button);
  return row;
}));
$('servers').onclick = () => $('serverBox').showModal();
$('join').onclick = () => joinServer($('address').value.trim().toLowerCase());

// Sponsorowane serwery: dopisuj je do listy poniżej
const SPONSORS = [
  // { name: 'Nazwa serwera', address: 'adres.serwera.pl', text: 'Krótki opis' },
];
$('sponsorList').replaceChildren(...SPONSORS.map(({ name, address, text }) => {
  const row = el('div', 'row mod');
  const icon = el('img', '');
  icon.src = `https://api.mcstatus.io/v2/icon/${address}`;
  const info = el('div', 'grow');
  info.append(el('b', '', name), el('small', '', text), el('small', '', address));
  const copy = el('button', '', 'Kopiuj IP');
  copy.onclick = guard(async () => {
    await navigator.clipboard.writeText(address);
    copy.textContent = 'Skopiowano';
    setTimeout(() => { copy.textContent = 'Kopiuj IP'; }, 1500);
  });
  const play = el('button', 'go', 'Graj');
  play.onclick = () => joinServer(address);
  row.append(icon, info, copy, play);
  return row;
}));
if (!SPONSORS.length) $('sponsorList').textContent = 'Na razie nie ma sponsorowanych serwerów.';
$('sponsorOpen').onclick = () => $('sponsorBox').showModal();

// FPS
const fpsText = () => { $('fpsValue').textContent = $('fps').value === '260' ? 'Bez limitu' : `${$('fps').value} FPS`; };
$('fps').oninput = fpsText;
document.querySelectorAll('[data-fps]').forEach((chip) => {
  chip.onclick = () => { $('fps').value = chip.dataset.fps; fpsText(); };
});
$('fpsOpen').onclick = () => { $('fps').value = profiles[current].fps || 260; fpsText(); $('fpsBox').showModal(); };
$('fpsSave').onclick = guard(async () => {
  profiles[current].fps = Number($('fps').value);
  await save();
  alert('Zapisano. Limit zadziała po uruchomieniu gry przez Elec-Client.');
});
$('boost').onclick = guard(async () => {
  const id = current, game = profiles[id].version, failed = [];
  $('boost').textContent = 'Pobieram…';
  for (const mod of ['AANobbMI', 'gvQqBUqZ', 'uXXizFIs']) {  // Sodium, Lithium, FerriteCore
    try { await api('install', mod, game, id, modLoader(profiles[id])); }
    catch (error) { if (!error.message.includes('już zainstalowany')) failed.push(mod); }
  }
  $('boost').textContent = 'Dodaj mody przyspieszające';
  await enableFabric();
  await refreshMods();
  alert(failed.length ? 'Części modów nie udało się dodać do tej wersji.' : 'Mody przyspieszające są w profilu.');
});

// Konto: logowanie odbywa się w oficjalnym Minecraft Launcherze
const showAccount = guard(async () => {
  const name = await api('player');
  $('account').textContent = name ? `✔ ${name} · Minecraft Java` : '+ Dodaj konto';
  $('head').src = name ? `https://mc-heads.net/avatar/${name}/96` : 'elec-profilowe.png';
  $('accountInfo').textContent = name ? `Zalogowano: ${name}` : 'Nie wykryto konta z Minecraft Java.';
});
$('account').onclick = () => $('accountBox').showModal();
$('msLogin').onclick = guard(() => api('openLauncher'));
window.addEventListener('focus', () => { showAccount(); showSkin(); });
showAccount();

// Ustawienia
$('lang').onchange = guard(async () => { await changeLook({ lang: $('lang').value }); location.reload(); });
$('flakes').onchange = () => changeLook({ flakes: Number($('flakes').value) });
$('defRam').onchange = () => changeLook({ ram: Number($('defRam').value) });
$('discord').onchange = () => changeLook({ discord: $('discord').checked });
$('minimize').onchange = () => changeLook({ minimize: $('minimize').checked });
$('presets').append(...['#8b6cf0', '#3b82f6', '#10b981', '#ef4444', '#f59e0b', '#ec4899'].map((color) => {
  const dot = el('button', '');
  dot.style.cssText = `background:${color};width:24px;height:24px;padding:0;margin:2px;border-radius:50%`;
  dot.setAttribute('aria-label', color);
  dot.onclick = (e) => { e.preventDefault(); changeLook({ color }); };
  return dot;
}));
$('reset').onclick = guard(async () => {
  if (!confirm('Przywrócić domyślne ustawienia?')) return;
  look = { nick: look.nick };
  await api('saveLook', look);
  location.reload();
});

// Angielski: podmienia polskie teksty, także te dodawane później
const EN = Object.fromEntries(`Ustawienia=Settings|Serwery=Servers|Sponsorowane=Sponsored|Sponsorowane serwery=Sponsored servers|Na razie nie ma sponsorowanych serwerów.=No sponsored servers yet.|Twoje profile=Your profiles|Nowy profil=New profile|Zarządzaj profilem=Manage profile|Mody=Mods|Otwórz folder=Open folder|Przeciągnij tutaj pliki .jar=Drop .jar files here|Usuń=Remove|Graj=Play|Dołącz=Join|Zapisz=Save|Gotowe=Done|Anuluj=Cancel|Zamknij=Close|Szukaj=Search|Szukaj moda…=Search for a mod…|Pokaż więcej=Show more|Dodaj=Add|Zainstalowano=Installed|Pobieram…=Downloading…|Ustawienia profilu=Profile settings|Wersja=Version|Silnik=Loader|Zmień nazwę=Rename|Usuń profil=Delete profile|Dodaj profil=Add profile|Nazwa=Name|Stwórz=Create|Gotowe kolory=Color presets|Nick do skina=Skin nickname|automatycznie=automatic|Kolor przewodni=Accent color|Padający śnieg=Falling snow|Ilość śniegu=Snow amount|Mało=Low|Normalnie=Normal|Dużo=High|Domyślny RAM nowych profili=Default RAM for new profiles|Status na Discordzie=Discord status|Minimalizuj po kliknięciu Graj=Minimize after clicking Play|Przywróć domyślne=Restore defaults|Przywrócić domyślne ustawienia?=Restore default settings?|Wybierz tło=Choose background|Domyślne tło=Default background|Konto=Account|Dodaj konto=Add account|Dodaj konto Microsoft=Add Microsoft account|Dodaj mody przyspieszające=Add performance mods|Bez limitu=Unlimited|Adres własnego serwera=Your server address|Kopiuj IP=Copy IP`.split('|').map((pair) => pair.split('=')));
const toEnglish = (text) => {
  const core = text.replace(/^[^\p{L}]+/u, '').trim();
  if (EN[core]) return text.replace(core, EN[core]);
  return text.replace('Mody w profilu', 'Mods in profile').replace('Zalogowano:', 'Signed in:');
};
let english = false;
function startEnglish() {
  if (english) return;
  english = true;
  const walk = (node) => {
    if (node.nodeType === 3) {
      const next = toEnglish(node.data);
      if (next !== node.data) node.data = next;
    } else if (!['SCRIPT', 'STYLE'].includes(node.nodeName)) {
      if (node.placeholder) node.placeholder = toEnglish(node.placeholder);
      node.childNodes.forEach(walk);
    }
  };
  walk(document.body);
  new MutationObserver((list) => list.forEach((m) => { walk(m.target); }))
    .observe(document.body, { childList: true, characterData: true, subtree: true });
  const ask = window.confirm.bind(window);
  window.confirm = (text) => ask(toEnglish(text));
}
