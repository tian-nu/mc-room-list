const roomsEl = document.querySelector('#rooms');
const emptyEl = document.querySelector('#empty');
const statusEl = document.querySelector('#status');
const countEl = document.querySelector('#count');
const qEl = document.querySelector('#q');
const versionEl = document.querySelector('#version');
const refreshEl = document.querySelector('#refresh');

function text(tag, value, className) {
  const el = document.createElement(tag);
  el.textContent = value;
  if (className) el.className = className;
  return el;
}

function relativeTime(timestamp) {
  const seconds = Math.max(0, Math.round((Date.now() - timestamp) / 1000));
  if (seconds < 5) return '刚刚更新';
  if (seconds < 60) return `${seconds} 秒前更新`;
  return `${Math.floor(seconds / 60)} 分钟前更新`;
}

function copyButton(value) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = '复制';
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(value);
      button.textContent = '已复制';
      setTimeout(() => { button.textContent = '复制'; }, 1200);
    } catch {
      button.textContent = '复制失败';
    }
  });
  return button;
}

function renderRoom(room) {
  const card = document.createElement('article');
  card.className = 'card';

  card.append(text('h2', room.name));
  card.append(text(
    'div',
    `${room.host} · ${room.version}${room.modpack ? ` · ${room.modpack}` : ''}`,
    'meta',
  ));
  card.append(text('div', room.description || '没有简介', 'desc'));

  const row = document.createElement('div');
  row.className = 'row';
  row.append(text('span', `${room.players}/${room.maxPlayers} 人`, 'tag'));
  for (const tag of room.tags || []) row.append(text('span', `#${tag}`, 'tag'));
  card.append(row);

  const value = room.address || room.joinCode;
  if (value) {
    const address = document.createElement('div');
    address.className = 'address';
    address.append(text('span', value));
    address.append(copyButton(value));
    card.append(address);
  }

  card.append(text('div', relativeTime(room.updatedAt), 'meta'));
  return card;
}

async function load() {
  statusEl.textContent = '刷新中…';
  statusEl.className = 'pill';
  try {
    const params = new URLSearchParams();
    if (qEl.value.trim()) params.set('q', qEl.value.trim());
    if (versionEl.value.trim()) params.set('version', versionEl.value.trim());
    const response = await fetch(`/api/rooms?${params}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();

    roomsEl.replaceChildren(...data.items.map(renderRoom));
    emptyEl.hidden = data.items.length > 0;
    countEl.textContent = `共 ${data.total} 个公开房间`;
    statusEl.textContent = '已连接';
    statusEl.className = 'pill ok';
  } catch (error) {
    statusEl.textContent = '连接失败';
    statusEl.className = 'pill bad';
    countEl.textContent = error.message;
  }
}

let debounce;
function debouncedLoad() {
  clearTimeout(debounce);
  debounce = setTimeout(load, 250);
}

qEl.addEventListener('input', debouncedLoad);
versionEl.addEventListener('input', debouncedLoad);
refreshEl.addEventListener('click', load);
load();
setInterval(load, 5000);
