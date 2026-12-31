const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { autoUpdater } = require('electron-updater');
const { spawn } = require('child_process');

const MC = path.join(app.getPath('appData'), '.minecraft');
const STORE = path.join(MC, 'block_launcher.json');       // profile
const LOOK = path.join(MC, 'block_settings.json');        // wygląd
const API = 'https://api.modrinth.com/v2';

const read = (file, fallback) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
};
const write = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
};
const getJson = async (url) => {
  const res = await fetch(url, { headers: { 'User-Agent': 'BlockLauncher' } });
  if (!res.ok) throw new Error(`Błąd serwera: ${res.status}`);
  return res.json();
};
const gameDir = (id) => path.join(MC, 'block_profiles', path.basename(id));
const modsDir = (id) => {
  const dir = path.join(gameDir(id), 'mods');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};

ipcMain.handle('load', () => ({ profiles: read(STORE, {}), look: read(LOOK, {}) }));
// Nick zalogowanego gracza z oficjalnego launchera (czytamy tylko nazwę)
ipcMain.handle('player', () => {
  for (const name of ['launcher_accounts_microsoft_store.json', 'launcher_accounts.json']) {
    const data = read(path.join(MC, name), {});
    const all = data.accounts || {};
    const account = all[data.activeAccountLocalId] || Object.values(all)[0];
    if (account?.minecraftProfile?.name) return account.minecraftProfile.name;
  }
  return null;
});
ipcMain.handle('save', (_, profiles) => write(STORE, profiles));
ipcMain.handle('saveLook', (_, look) => { write(LOOK, look); updateStatus(); });
ipcMain.handle('versions', async () => {
  const data = await getJson('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
  return data.versions.filter((v) => v.type === 'release').map((v) => v.id);
});
ipcMain.handle('background', async () => {
  const result = await dialog.showOpenDialog({ filters: [{ name: 'Obrazy', extensions: ['png', 'jpg', 'jpeg'] }] });
  if (result.canceled) return null;
  const file = result.filePaths[0];
  const type = file.toLowerCase().endsWith('.png') ? 'png' : 'jpeg';
  return `data:image/${type};base64,${fs.readFileSync(file).toString('base64')}`;
});
ipcMain.handle('modsFolder', (_, id) => shell.openPath(modsDir(id)));
ipcMain.handle('search', async (_, phrase, game, offset, loader) => {
  const facets = JSON.stringify([['project_type:mod'], [`categories:${loader}`], [`versions:${game}`]]);
  const params = new URLSearchParams({ query: phrase, facets, limit: '20', offset: String(offset),
    index: phrase ? 'relevance' : 'downloads' });
  return getJson(`${API}/search?${params}`);
});

// Pliki modów w profilu i ich projekty na Modrinth (po sumie SHA-1, więc działa też dla przeciągniętych)
async function installed(id) {
  const folder = modsDir(id);
  const files = fs.readdirSync(folder).filter((f) => f.endsWith('.jar'));
  const hashes = files.map((f) => crypto.createHash('sha1').update(fs.readFileSync(path.join(folder, f))).digest('hex'));
  let known = {};
  if (files.length) {
    try {
      const res = await fetch(`${API}/version_files`, { method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'BlockLauncher' },
        body: JSON.stringify({ hashes, algorithm: 'sha1' }) });
      if (res.ok) known = await res.json();
    } catch { /* brak sieci: sama lista plików */ }
  }
  return files.map((file, i) => ({ file, project: known[hashes[i]]?.project_id || null }));
}
ipcMain.handle('installed', (_, id) => installed(id));
ipcMain.handle('addFiles', (_, id, files) => {
  const jars = files.filter((f) => f.toLowerCase().endsWith('.jar'));
  for (const file of jars) fs.copyFileSync(file, path.join(modsDir(id), path.basename(file)));
  return jars.length;
});
ipcMain.handle('removeMod', (_, id, file) => shell.trashItem(path.join(modsDir(id), path.basename(file))));

async function download(project, game, folder, done, loader) {
  if (done.has(project)) return;
  done.add(project);
  const params = new URLSearchParams({ loaders: JSON.stringify([loader]), game_versions: JSON.stringify([game]) });
  const [version] = await getJson(`${API}/project/${project}/version?${params}`);
  if (!version) throw new Error(`Brak moda lub dodatku dla wersji ${game}.`);
  const file = version.files.find((f) => f.primary) || version.files[0];
  const target = path.join(folder, path.basename(file.filename));
  if (!fs.existsSync(target)) {
    const data = Buffer.from(await (await fetch(file.url)).arrayBuffer());
    if (crypto.createHash('sha1').update(data).digest('hex') !== file.hashes.sha1) {
      throw new Error('Plik pobrał się uszkodzony.');
    }
    fs.writeFileSync(target, data);
  }
  for (const need of version.dependencies) {
    if (need.dependency_type === 'required' && need.project_id) {
      await download(need.project_id, game, folder, done, loader);
    }
  }
}
ipcMain.handle('install', async (_, project, game, id, loader) => {
  const have = (await installed(id)).map((x) => x.project).filter(Boolean);
  if (have.includes(project)) throw new Error('Ten mod jest już zainstalowany.');
  await download(project, game, modsDir(id), new Set(have), loader);
});

// Java dostarczana z Minecraft Launcherem, a jak jej nie ma, to z systemu
function findJava() {
  const roots = [path.join(MC, 'runtime'),
    path.join(process.env.LOCALAPPDATA || '', 'Packages', 'Microsoft.4297127D64EC6_8wekyb3d8bbwe', 'LocalCache', 'Local', 'runtime'),
    path.join(process.env['ProgramFiles(x86)'] || '', 'Minecraft Launcher', 'runtime')];
  const found = [];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    for (const name of fs.readdirSync(root, { recursive: true })) {
      if (path.basename(name).toLowerCase() === 'java.exe') found.push(path.join(root, name));
    }
  }
  // Najnowsze środowiska Mojang: epsilon (25), delta (21), gamma (17)
  const rank = (file) => ['epsilon', 'delta', 'gamma'].findIndex((n) => file.includes(n)) >>> 0;
  return found.sort((a, b) => rank(a) - rank(b))[0] || 'java';
}

async function installLoader(loader, game) {
  let id, url;
  if (loader === 'forge') {
    const { promos } = await getJson('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json');
    const build = promos[`${game}-recommended`] || promos[`${game}-latest`];
    if (!build) throw new Error(`Forge nie obsługuje wersji ${game}.`);
    id = `${game}-forge-${build}`;
    url = `https://maven.minecraftforge.net/net/minecraftforge/forge/${game}-${build}/forge-${game}-${build}-installer.jar`;
  } else {
    const [a, b, c = '0'] = game.split('.');
    const prefix = a === '1' ? `${b}.${c}.` : `${a}.${b}.${c}.`;
    const { versions } = await getJson('https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge');
    const all = versions.filter((v) => v.startsWith(prefix));
    const build = all.filter((v) => !v.includes('-')).pop() || all.pop();
    if (!build) throw new Error(`NeoForge nie obsługuje wersji ${game}.`);
    id = `neoforge-${build}`;
    url = `https://maven.neoforged.net/releases/net/neoforged/neoforge/${build}/neoforge-${build}-installer.jar`;
  }
  const json = path.join(MC, 'versions', id, `${id}.json`);
  if (fs.existsSync(json)) return id;

  const res = await fetch(url);
  if (!res.ok) throw new Error(`Nie udało się pobrać instalatora (${res.status}).`);
  const jar = path.join(app.getPath('temp'), `${id}-installer.jar`);
  fs.writeFileSync(jar, Buffer.from(await res.arrayBuffer()));
  const profilesFile = path.join(MC, 'launcher_profiles.json');
  if (!fs.existsSync(profilesFile)) write(profilesFile, { profiles: {} });
  await new Promise((done, fail) => {
    const child = spawn(findJava(), ['-jar', jar, '--installClient', MC], { cwd: app.getPath('temp'), stdio: 'ignore' });
    child.on('error', () => fail(new Error('Nie znaleziono Javy. Zainstaluj Javę 21 lub nowszą.')));
    child.on('close', (code) => code === 0 ? done() : fail(new Error('Instalator zakończył się błędem.')));
  });
  if (!fs.existsSync(json)) throw new Error('Ta wersja nie jest jeszcze obsługiwana przez client.');
  return id;
}

ipcMain.handle('play', async (_, id, profile) => {
  const files = ['launcher_profiles.json', 'launcher_profiles_microsoft_store.json']
    .map((name) => path.join(MC, name)).filter((file) => fs.existsSync(file));
  if (!files.length) throw new Error('Uruchom raz Minecraft Launcher, zaloguj się i zamknij go.');

  let versionId = profile.version;
  const loader = profile.loader || (profile.fabric ? 'fabric' : 'vanilla');
  if (loader === 'forge' || loader === 'neoforge') versionId = await installLoader(loader, profile.version);
  if (loader === 'fabric') {
    const base = `https://meta.fabricmc.net/v2/versions/loader/${profile.version}`;
    const loaders = await getJson(base);
    if (!loaders.length) throw new Error('Fabric nie obsługuje tej wersji.');
    const best = loaders.find((x) => x.loader.stable) || loaders[0];
    const json = await getJson(`${base}/${best.loader.version}/profile/json`);
    versionId = json.id;
    write(path.join(MC, 'versions', json.id, `${json.id}.json`), json);
  }
  fs.mkdirSync(gameDir(id), { recursive: true });
  const options = path.join(gameDir(id), 'options.txt');
  if (!fs.existsSync(options)) fs.writeFileSync(options, 'lang:pl_pl\n');

  const now = new Date().toISOString();
  for (const file of files) {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.copyFileSync(file, `${file}.bak`);
    data.profiles = data.profiles || {};
    data.profiles[`block-${id}`] = {
      name: profile.name, type: 'custom', icon: 'Grass', gameDir: gameDir(id),
      lastVersionId: versionId, javaArgs: `-Xmx${profile.ram}G`, created: now, lastUsed: now,
    };
    write(file, data);
  }
  const exe = path.join(process.env['ProgramFiles(x86)'] || '', 'Minecraft Launcher', 'MinecraftLauncher.exe');
  if (fs.existsSync(exe)) spawn(exe, [], { detached: true });
  else spawn('explorer.exe', ['shell:AppsFolder\\Microsoft.4297127D64EC6_8wekyb3d8bbwe!Minecraft']);
  if (read(LOOK, {}).minimize) BrowserWindow.getAllWindows()[0]?.minimize();
});

app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 1100, height: 700, minWidth: 900, minHeight: 600,
    backgroundColor: '#0b0b10', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  win.loadFile('index.html');
  // Aktualizacje: pobiera nowe wydanie z GitHuba i instaluje po zamknięciu programu
  if (app.isPackaged) autoUpdater.checkForUpdatesAndNotify().catch(() => {});
});
app.on('window-all-closed', () => app.quit());

// Discord Rich Presence (bez dodatkowych bibliotek)
const DISCORD_ID = '1588036849635565710';
const started = Math.floor(Date.now() / 1000);
let updateStatus = () => {};

function discordStatus(n = 0) {
  const retry = () => setTimeout(discordStatus, 15000);
  if (n > 9) return retry(); // Discord nie jest włączony
  const socket = require('net').createConnection(`\\\\?\\pipe\\discord-ipc-${n}`);
  let connected = false;
  const send = (op, data) => {
    const body = Buffer.from(JSON.stringify(data));
    const head = Buffer.alloc(8);
    head.writeInt32LE(op, 0);
    head.writeInt32LE(body.length, 4);
    socket.write(Buffer.concat([head, body]));
  };
  socket.on('connect', () => { connected = true; send(0, { v: 1, client_id: DISCORD_ID }); });
  const activity = () => read(LOOK, {}).discord === false ? undefined
    : { details: read(LOOK, {}).lang === 'en' ? 'Playing on Elec-Client' : 'Gra na Elec-Client', timestamps: { start: started } };
  socket.on('data', (chunk) => {
    if (!chunk.includes('"evt":"READY"')) return;
    updateStatus = () => send(1, { cmd: 'SET_ACTIVITY', nonce: crypto.randomUUID(), args: { pid: process.pid, activity: activity() } });
    updateStatus();
  });
  socket.on('error', () => {});
  socket.on('close', () => (updateStatus = () => {}, connected) ? retry() : discordStatus(n + 1));
}
app.whenReady().then(() => discordStatus());
