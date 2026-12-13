const BACKEND_URL = (window.EOMUSIC_BACKEND_URL || window.location.origin).replace(/\/$/, '');

const DEFAULT_CONFIG = {
  brandName: 'eomusic',
  lobbyTitle: 'dengerin bareng sirkel ♡',
  lobbySubtitle: 'bikin room khusus pakai PIN, tempel link playlist atau lagu YT Music, tetap muter walau layar HP dikunci.',
  joinBtnText: 'masuk room ehehe. ♡',
  nowPlayingTag: 'now playing ♪',
  addBtnText: 'tambah',
  pasteHelper: 'support link lagu & playlist langsung',
  pastePlaceholder: 'tempel link playlist / lagu YT Music...',
  queueTitle: 'antrean berikutnya',
  tutorTitle: 'sefruit tutoriaal',
  tutorStep1: 'bikin room khusus & set PIN kalau cuma mau buat sirkel kamu aja.',
  tutorStep2: 'klik gabung & nyalain audio biar lagu tetap muter pas layar HP dikunci.',
  tutorStep3: 'tempel link lagu atau link playlist YT Music langsung ke kolom hijau.',
  tutorStep4: "and you're ready! tinggal dengerin bareng deh ehehe. ♡",
  bgTop: '#cbe6ff',
  butter: '#ffea85',
  pink: '#ff8ab5'
};

let activeConfig = { ...DEFAULT_CONFIG };
try {
  const published = localStorage.getItem('eomusic_dev_published');
  if (published) activeConfig = { ...DEFAULT_CONFIG, ...JSON.parse(published) };
} catch {}

function applyConfig(cfg) {
  document.querySelectorAll('[data-wording]').forEach((el) => {
    const key = el.getAttribute('data-wording');
    if (cfg[key] !== undefined) el.textContent = cfg[key];
  });
  document.getElementById('ytUrlInput').placeholder = cfg.pastePlaceholder;
  document.documentElement.style.setProperty('--bg-top', cfg.bgTop);
  document.documentElement.style.setProperty('--accent-butter', cfg.butter);
  document.documentElement.style.setProperty('--accent-pink', cfg.pink);
}

// Elements
const lobbyView = document.getElementById('lobbyView');
const roomView = document.getElementById('roomView');
const joinForm = document.getElementById('joinForm');
const nameInput = document.getElementById('nameInput');
const roomInput = document.getElementById('roomInput');
const pinInput = document.getElementById('pinInput');
const randomRoomBtn = document.getElementById('randomRoomBtn');
const modeAllBtn = document.getElementById('modeAllBtn');
const modeHostBtn = document.getElementById('modeHostBtn');

const roomCodeDisplay = document.getElementById('roomCodeDisplay');
const copyLinkBtn = document.getElementById('copyLinkBtn');
const listenersBtn = document.getElementById('listenersBtn');
const listenerCount = document.getElementById('listenerCount');
const listenersPanel = document.getElementById('listenersPanel');
const listenersList = document.getElementById('listenersList');
const audioUnlockOverlay = document.getElementById('audioUnlockOverlay');
const unlockAudioBtn = document.getElementById('unlockAudioBtn');

const coverImg = document.getElementById('coverImg');
const trackTitle = document.getElementById('trackTitle');
const trackArtist = document.getElementById('trackArtist');
const trackAddedBy = document.getElementById('trackAddedBy');
const seekSlider = document.getElementById('seekSlider');
const currentTimeLabel = document.getElementById('currentTimeLabel');
const durationLabel = document.getElementById('durationLabel');
const playPauseBtn = document.getElementById('playPauseBtn');
const nextBtn = document.getElementById('nextBtn');
const syncBtn = document.getElementById('syncBtn');

const addTrackForm = document.getElementById('addTrackForm');
const ytUrlInput = document.getElementById('ytUrlInput');
const addTrackBtn = document.getElementById('addTrackBtn');
const queueList = document.getElementById('queueList');
const queueCountBadge = document.getElementById('queueCountBadge');
const audioPlayer = document.getElementById('audioPlayer');
const toastEl = document.getElementById('toast');

const tutorModal = document.getElementById('tutorModal');
const openTutorBtn = document.getElementById('openTutorBtn');
const openTutorLobbyBtn = document.getElementById('openTutorLobbyBtn');
const closeTutorBtn = document.getElementById('closeTutorBtn');
const okTutorBtn = document.getElementById('okTutorBtn');

const devModal = document.getElementById('devModal');
const openDevModeBtn = document.getElementById('openDevModeBtn');
const closeDevBtn = document.getElementById('closeDevBtn');

const svgPlay = '<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
const svgPause = '<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>';

let socket = null;
let currentRoomId = '';
let currentUserName = '';
let selectedControlMode = 'all';
let roomState = null;
let clockOffset = 0;
let activeVideoId = null;
let isUserSeeking = false;
let toastTimer = null;

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2800);
}

function formatTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function getExpectedPosition(state) {
  if (!state || !state.currentTrack) return 0;
  if (!state.isPlaying) return state.anchorTime || 0;
  const elapsed = Math.max(0, (Date.now() + clockOffset - state.anchorTimestamp) / 1000);
  const pos = (state.anchorTime || 0) + elapsed;
  return state.currentTrack.duration > 0 ? Math.min(pos, state.currentTrack.duration) : pos;
}

const urlParams = new URLSearchParams(window.location.search);
const roomFromUrl = urlParams.get('room');
roomInput.value = roomFromUrl ? roomFromUrl.toUpperCase().slice(0, 24) : generateRoomCode();

try {
  const savedName = localStorage.getItem('eomusic_name');
  if (savedName) nameInput.value = savedName;
} catch {}

randomRoomBtn.addEventListener('click', () => {
  roomInput.value = generateRoomCode();
});

modeAllBtn.addEventListener('click', () => {
  selectedControlMode = 'all';
  modeAllBtn.className = 'mode-pill gloss-lime';
  modeHostBtn.className = 'mode-pill gloss-white';
});

modeHostBtn.addEventListener('click', () => {
  selectedControlMode = 'host';
  modeHostBtn.className = 'mode-pill gloss-lime';
  modeAllBtn.className = 'mode-pill gloss-white';
});

async function unlockAudio() {
  audioUnlockOverlay.classList.add('hidden');
  try {
    if (audioPlayer.src) {
      await syncAudioWithRoom(true);
    } else {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') await ctx.resume();
      }
    }
  } catch {}
}

unlockAudioBtn.addEventListener('click', unlockAudio);

joinForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = nameInput.value.trim();
  const room = roomInput.value.trim().toUpperCase();
  const pin = pinInput.value.trim();
  if (!name || !room) return;

  currentUserName = name;
  currentRoomId = room;
  try { localStorage.setItem('eomusic_name', name); } catch {}

  await unlockAudio();
  connectSocket(pin);
});

function connectSocket(pin) {
  if (socket) socket.disconnect();
  socket = io(BACKEND_URL, { transports: ['websocket', 'polling'] });

  socket.on('connect', () => {
    socket.emit('join_room', {
      roomId: currentRoomId,
      userName: currentUserName,
      pin,
      controlMode: selectedControlMode
    });
  });

  socket.on('join_error', ({ message }) => {
    showToast(message || 'Gagal masuk room.');
    socket.disconnect();
  });

  socket.on('join_success', ({ roomId }) => {
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set('room', roomId);
    window.history.replaceState({}, '', nextUrl.toString());

    roomCodeDisplay.textContent = roomId;
    lobbyView.classList.remove('active');
    roomView.classList.add('active');
  });

  socket.on('room_state', (state) => {
    if (state.serverNow) clockOffset = state.serverNow - Date.now();
    roomState = state;
    renderRoomState();
    syncAudioWithRoom(false);
  });

  socket.on('connect_error', () => {
    showToast('koneksi terputus, mencoba ulang...');
  });
}

function updateMediaSession(track) {
  if (!('mediaSession' in navigator) || !track) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: track.title,
    artist: track.artist,
    album: `eomusic • ${currentRoomId}`,
    artwork: [{ src: track.thumbnail, sizes: '512x512', type: 'image/jpeg' }]
  });

  navigator.mediaSession.setActionHandler('play', () => {
    if (roomState?.currentTrack) socket?.emit('play_pause', { roomId: currentRoomId, isPlaying: true });
  });
  navigator.mediaSession.setActionHandler('pause', () => {
    if (roomState?.currentTrack) socket?.emit('play_pause', { roomId: currentRoomId, isPlaying: false });
  });
  navigator.mediaSession.setActionHandler('nexttrack', () => {
    socket?.emit('next_track', { roomId: currentRoomId });
  });
  navigator.mediaSession.setActionHandler('seekto', (details) => {
    if (typeof details.seekTime === 'number') socket?.emit('seek', { roomId: currentRoomId, time: details.seekTime });
  });
}

function updateMediaSessionPosition() {
  if (!('mediaSession' in navigator) || !roomState?.currentTrack) return;
  try {
    const duration = audioPlayer.duration || roomState.currentTrack.duration || 0;
    if (duration > 0 && Number.isFinite(duration)) {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: 1,
        position: Math.min(audioPlayer.currentTime || 0, duration)
      });
    }
    navigator.mediaSession.playbackState = roomState.isPlaying ? 'playing' : 'paused';
  } catch {}
}

async function syncAudioWithRoom(forceSeek) {
  if (!roomState) return;
  const track = roomState.currentTrack;

  if (!track) {
    activeVideoId = null;
    audioPlayer.pause();
    audioPlayer.removeAttribute('src');
    audioPlayer.load();
    return;
  }

  if (activeVideoId !== track.videoId) {
    activeVideoId = track.videoId;
    audioPlayer.src = `${BACKEND_URL}/api/stream/${track.videoId}`;
    audioPlayer.load();
    updateMediaSession(track);
  }

  const expectedPos = getExpectedPosition(roomState);
  const drift = Math.abs((audioPlayer.currentTime || 0) - expectedPos);

  if (forceSeek || drift > 1.8) {
    if (audioPlayer.readyState >= 1) {
      audioPlayer.currentTime = expectedPos;
    } else {
      const onLoaded = () => {
        audioPlayer.currentTime = getExpectedPosition(roomState);
        audioPlayer.removeEventListener('loadedmetadata', onLoaded);
      };
      audioPlayer.addEventListener('loadedmetadata', onLoaded);
    }
  }

  if (roomState.isPlaying) {
    if (audioPlayer.paused) {
      try {
        await audioPlayer.play();
      } catch (err) {
        if (err.name === 'NotAllowedError') audioUnlockOverlay.classList.remove('hidden');
      }
    }
  } else if (!audioPlayer.paused) {
    audioPlayer.pause();
  }

  updateMediaSessionPosition();
}

setInterval(() => {
  if (!roomState || !roomState.currentTrack) return;
  if (!isUserSeeking && roomState.isPlaying && !audioPlayer.paused && audioPlayer.readyState >= 2) {
    const expectedPos = getExpectedPosition(roomState);
    if (Math.abs(audioPlayer.currentTime - expectedPos) > 1.8) {
      audioPlayer.currentTime = expectedPos;
    }
  }
  if (!isUserSeeking) {
    const current = audioPlayer.currentTime || getExpectedPosition(roomState);
    const total = audioPlayer.duration || roomState.currentTrack.duration || 0;
    currentTimeLabel.textContent = formatTime(current);
    durationLabel.textContent = formatTime(total);
    if (total > 0) {
      seekSlider.max = Math.floor(total);
      seekSlider.value = Math.floor(current);
    }
  }
  updateMediaSessionPosition();
}, 1000);

audioPlayer.addEventListener('ended', () => {
  if (roomState?.currentTrack) {
    socket?.emit('track_ended', { roomId: currentRoomId, videoId: roomState.currentTrack.videoId });
  }
});

function renderRoomState() {
  if (!roomState) return;
  const listeners = roomState.listeners || [];
  listenerCount.textContent = listeners.length;
  listenersList.innerHTML = '';
  listeners.forEach((l) => {
    const li = document.createElement('li');
    li.textContent = l.isHost ? `${l.name} (host)` : l.name;
    listenersList.appendChild(li);
  });

  const isAllowed = roomState.controlMode !== 'host' || roomState.hostId === socket?.id;
  const track = roomState.currentTrack;

  if (track) {
    coverImg.src = track.thumbnail;
    trackTitle.textContent = track.title;
    trackArtist.textContent = track.artist;
    if (track.addedBy) {
      trackAddedBy.textContent = `ditambahin ${track.addedBy}`;
      trackAddedBy.classList.remove('hidden');
    } else {
      trackAddedBy.classList.add('hidden');
    }
    playPauseBtn.disabled = !isAllowed;
    playPauseBtn.innerHTML = roomState.isPlaying ? svgPause : svgPlay;
    nextBtn.disabled = !isAllowed;
    seekSlider.disabled = !isAllowed;
    const total = track.duration || 0;
    seekSlider.max = Math.max(1, Math.floor(total));
    durationLabel.textContent = formatTime(total);
  } else {
    coverImg.src = '/icons/icon-512.png';
    trackTitle.textContent = 'pilih lagu dulu';
    trackArtist.textContent = 'tempel link playlist / lagu di bawah';
    trackAddedBy.classList.add('hidden');
    playPauseBtn.disabled = true;
    playPauseBtn.innerHTML = svgPlay;
    nextBtn.disabled = true;
    seekSlider.disabled = true;
    seekSlider.value = 0;
    currentTimeLabel.textContent = '0:00';
    durationLabel.textContent = '0:00';
  }

  const queue = roomState.queue || [];
  queueCountBadge.textContent = queue.length;
  queueList.innerHTML = '';
  if (queue.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'queue-empty';
    empty.textContent = 'antrean masih kosong nih ♡';
    queueList.appendChild(empty);
  } else {
    queue.forEach((item, idx) => {
      const li = document.createElement('li');
      li.className = `queue-item q-tone-${idx % 4}`;
      li.innerHTML = `
        <div class="queue-num">${idx + 1}</div>
        <div class="queue-item-info">
          <div class="queue-item-title"></div>
          <div class="queue-item-sub"></div>
        </div>
        <button class="btn-remove" type="button" title="Hapus">✕</button>
      `;
      li.querySelector('.queue-item-title').textContent = item.title;
      li.querySelector('.queue-item-sub').textContent = `${item.artist} • ${item.addedBy || 'sirkel'}`;
      const removeBtn = li.querySelector('.btn-remove');
      if (!isAllowed) {
        removeBtn.classList.add('hidden');
      } else {
        removeBtn.addEventListener('click', () => {
          socket?.emit('remove_from_queue', { roomId: currentRoomId, index: idx });
        });
      }
      queueList.appendChild(li);
    });
  }
}

copyLinkBtn.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(window.location.href);
    showToast('link room disalin! share ke sirkel ♡');
  } catch {
    showToast(`kode room: ${currentRoomId}`);
  }
});

listenersBtn.addEventListener('click', () => listenersPanel.classList.toggle('hidden'));

playPauseBtn.addEventListener('click', () => {
  if (roomState?.currentTrack) {
    socket?.emit('play_pause', { roomId: currentRoomId, isPlaying: !roomState.isPlaying });
  }
});

nextBtn.addEventListener('click', () => socket?.emit('next_track', { roomId: currentRoomId }));
syncBtn.addEventListener('click', () => {
  syncAudioWithRoom(true);
  showToast('audio udah sinkron sama room');
});

seekSlider.addEventListener('input', () => {
  isUserSeeking = true;
  currentTimeLabel.textContent = formatTime(seekSlider.value);
});

seekSlider.addEventListener('change', () => {
  const target = Number(seekSlider.value) || 0;
  isUserSeeking = false;
  socket?.emit('seek', { roomId: currentRoomId, time: target });
});

addTrackForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const url = ytUrlInput.value.trim();
  if (!url) return;

  addTrackBtn.disabled = true;
  addTrackBtn.textContent = 'memuat...';

  try {
    const res = await fetch(`${BACKEND_URL}/api/resolve?url=${encodeURIComponent(url)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal membaca link.');

    const tracks = (data.tracks || []).map((t) => ({ ...t, addedBy: currentUserName }));
    socket?.emit('add_tracks', { roomId: currentRoomId, tracks });
    ytUrlInput.value = '';
    showToast(
      data.type === 'playlist'
        ? `${tracks.length} lagu dari playlist masuk antrean!`
        : `ditambahkan: ${tracks[0].title}`
    );
  } catch (err) {
    showToast(err.message || 'link tidak valid');
  } finally {
    addTrackBtn.disabled = false;
    addTrackBtn.textContent = activeConfig.addBtnText;
  }
});

// Tutorial Modal
openTutorBtn.addEventListener('click', () => tutorModal.classList.remove('hidden'));
openTutorLobbyBtn.addEventListener('click', () => tutorModal.classList.remove('hidden'));
closeTutorBtn.addEventListener('click', () => tutorModal.classList.add('hidden'));
okTutorBtn.addEventListener('click', () => tutorModal.classList.add('hidden'));

// Developer Mode
function fillDevInputs(cfg) {
  document.getElementById('devBrandName').value = cfg.brandName;
  document.getElementById('devLobbyTitle').value = cfg.lobbyTitle;
  document.getElementById('devLobbySubtitle').value = cfg.lobbySubtitle;
  document.getElementById('devJoinBtn').value = cfg.joinBtnText;
  document.getElementById('devPlaceholder').value = cfg.pastePlaceholder;
  document.getElementById('devQueueTitle').value = cfg.queueTitle;
  document.getElementById('devTutorTitle').value = cfg.tutorTitle;
  document.getElementById('devTutor1').value = cfg.tutorStep1;
  document.getElementById('devTutor2').value = cfg.tutorStep2;
  document.getElementById('devTutor3').value = cfg.tutorStep3;
  document.getElementById('devTutor4').value = cfg.tutorStep4;
  document.getElementById('devBgTop').value = cfg.bgTop;
  document.getElementById('devButter').value = cfg.butter;
  document.getElementById('devPink').value = cfg.pink;
}

function readDevInputs() {
  return {
    ...activeConfig,
    brandName: document.getElementById('devBrandName').value.trim() || DEFAULT_CONFIG.brandName,
    lobbyTitle: document.getElementById('devLobbyTitle').value.trim() || DEFAULT_CONFIG.lobbyTitle,
    lobbySubtitle: document.getElementById('devLobbySubtitle').value.trim() || DEFAULT_CONFIG.lobbySubtitle,
    joinBtnText: document.getElementById('devJoinBtn').value.trim() || DEFAULT_CONFIG.joinBtnText,
    pastePlaceholder: document.getElementById('devPlaceholder').value.trim() || DEFAULT_CONFIG.pastePlaceholder,
    queueTitle: document.getElementById('devQueueTitle').value.trim() || DEFAULT_CONFIG.queueTitle,
    tutorTitle: document.getElementById('devTutorTitle').value.trim() || DEFAULT_CONFIG.tutorTitle,
    tutorStep1: document.getElementById('devTutor1').value.trim() || DEFAULT_CONFIG.tutorStep1,
    tutorStep2: document.getElementById('devTutor2').value.trim() || DEFAULT_CONFIG.tutorStep2,
    tutorStep3: document.getElementById('devTutor3').value.trim() || DEFAULT_CONFIG.tutorStep3,
    tutorStep4: document.getElementById('devTutor4').value.trim() || DEFAULT_CONFIG.tutorStep4,
    bgTop: document.getElementById('devBgTop').value,
    butter: document.getElementById('devButter').value,
    pink: document.getElementById('devPink').value
  };
}

openDevModeBtn.addEventListener('click', () => {
  let draft = activeConfig;
  try {
    const savedDraft = localStorage.getItem('eomusic_dev_draft');
    if (savedDraft) draft = { ...activeConfig, ...JSON.parse(savedDraft) };
  } catch {}
  fillDevInputs(draft);
  devModal.classList.remove('hidden');
});

closeDevBtn.addEventListener('click', () => devModal.classList.add('hidden'));

document.getElementById('devSaveDraftBtn').addEventListener('click', () => {
  const next = readDevInputs();
  try { localStorage.setItem('eomusic_dev_draft', JSON.stringify(next)); } catch {}
  showToast('draft disimpan di browser');
});

document.getElementById('devPreviewBtn').addEventListener('click', () => {
  applyConfig(readDevInputs());
  devModal.classList.add('hidden');
  showToast('live preview aktif (belum di-publish)');
});

document.getElementById('devPublishBtn').addEventListener('click', () => {
  activeConfig = readDevInputs();
  applyConfig(activeConfig);
  try {
    localStorage.setItem('eomusic_dev_published', JSON.stringify(activeConfig));
    localStorage.removeItem('eomusic_dev_draft');
  } catch {}
  devModal.classList.add('hidden');
  showToast('perubahan di-publish!');
});

document.getElementById('devResetBtn').addEventListener('click', () => {
  activeConfig = { ...DEFAULT_CONFIG };
  applyConfig(activeConfig);
  fillDevInputs(activeConfig);
  try {
    localStorage.removeItem('eomusic_dev_published');
    localStorage.removeItem('eomusic_dev_draft');
  } catch {}
  showToast('dikembalikan ke tampilan default');
});

applyConfig(activeConfig);
