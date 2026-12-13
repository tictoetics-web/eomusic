```javascript
require('dotenv').config();

const express = require('express');
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const cors = require('cors');
const { Server } = require('socket.io');

const PORT = process.env.PORT || 3001;
const YTDLP_BIN = process.env.YTDLP_BIN || 'yt-dlp';
const COOKIES_PATH = path.resolve(__dirname, process.env.YTDLP_COOKIES_PATH || './cookies.txt');

const corsOrigins = process.env.CORS_ORIGIN && process.env.CORS_ORIGIN !== '*'
  ? process.env.CORS_ORIGIN.split(',').map((s) => s.trim())
  : '*';

const app = express();
app.use(cors({ origin: corsOrigins }));
app.use(express.json());

app.use(express.static(__dirname));
app.use('/assets', express.static(__dirname));
app.use('/icons', express.static(__dirname));

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: corsOrigins, methods: ['GET', 'POST'] }
});

const metadataCache = new Map();
const streamCache = new Map();
const METADATA_TTL_MS = 60 * 60 * 1000;
const STREAM_TTL_MS = 90 * 60 * 1000;

function parseYouTubeUrl(input) {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return { type: 'track', videoId: trimmed, listId: null };
  }

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^www\./, '');
    const listId = parsed.searchParams.get('list');

    if (host === 'youtu.be') {
      const id = parsed.pathname.slice(1).split('/')[0];
      if (/^[a-zA-Z0-9_-]{11}$/.test(id)) {
        return { type: listId ? 'playlist' : 'track', videoId: id, listId };
      }
    }

    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const vParam = parsed.searchParams.get('v');
      if (parsed.pathname === '/playlist' && listId) {
        return { type: 'playlist', videoId: null, listId };
      }
      if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) {
        return { type: listId ? 'playlist' : 'track', videoId: vParam, listId };
      }
      const parts = parsed.pathname.split('/').filter(Boolean);
      if ((parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') && parts[1]) {
        if (/^[a-zA-Z0-9_-]{11}$/.test(parts[1])) {
          return { type: 'track', videoId: parts[1], listId: null };
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

function getBaseYtDlpArgs() {
  const args = ['--no-warnings'];
  if (fs.existsSync(COOKIES_PATH)) {
    args.push('--cookies', COOKIES_PATH);
  }
  return args;
}

function runYtDlp(args) {
  return new Promise((resolve, reject) => {
    execFile(YTDLP_BIN, args, { maxBuffer: 20 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        return reject(new Error(stderr || error.message || 'yt-dlp failed'));
      }
      resolve(stdout.trim());
    });
  });
}

async function resolveTrack(videoId) {
  const cached = metadataCache.get(videoId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const url = 'https://www.youtube.com/watch?v=' + videoId;
  const args = [...getBaseYtDlpArgs(), '--no-playlist', '--dump-single-json', '--skip-download', url];
  const info = JSON.parse(await runYtDlp(args));

  const data = {
    videoId,
    title: info.track || info.title || 'Unknown Title',
    artist: info.artist || info.uploader || info.channel || 'Unknown Artist',
    thumbnail: info.thumbnail || 'https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg',
    duration: Number(info.duration) || 0
  };

  metadataCache.set(videoId, { data, expiresAt: Date.now() + METADATA_TTL_MS });
  return data;
}

async function resolvePlaylist(listId) {
  const url = 'https://www.youtube.com/playlist?list=' + encodeURIComponent(listId);
  const args = [
    ...getBaseYtDlpArgs(),
    '--flat-playlist',
    '--playlist-end',
    '50',
    '--dump-single-json',
    url
  ];
  const info = JSON.parse(await runYtDlp(args));
  const entries = Array.isArray(info.entries) ? info.entries : [];

  return entries
    .filter((e) => e && e.id && /^[a-zA-Z0-9_-]{11}$/.test(e.id))
    .map((e) => ({
      videoId: e.id,
      title: e.title || 'Unknown Title',
      artist: e.uploader || e.channel || info.uploader || 'YouTube Music',
      thumbnail: (e.thumbnails && e.thumbnails[0] && e.thumbnails[0].url) || 'https://i.ytimg.com/vi/' + e.id + '/hqdefault.jpg',
      duration: Number(e.duration) || 0
    }));
}

async function getAudioStreamUrl(videoId, forceRefresh = false) {
  if (!forceRefresh) {
    const cached = streamCache.get(videoId);
    if (cached && cached.expiresAt > Date.now()) return cached.url;
  }

  const url = 'https://www.youtube.com/watch?v=' + videoId;
  const args = [
    ...getBaseYtDlpArgs(),
    '--no-playlist',
    '-f',
    'bestaudio[ext=m4a]/bestaudio/best',
    '-g',
    url
  ];
  const output = await runYtDlp(args);
  const directUrl = output.split('\n')[0].trim();
  if (!directUrl.startsWith('http')) {
    throw new Error('Failed to resolve audio stream URL');
  }

  streamCache.set(videoId, { url: directUrl, expiresAt: Date.now() + STREAM_TTL_MS });
  return directUrl;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, cookiesEnabled: fs.existsSync(COOKIES_PATH) });
});

app.get('/api/resolve', async (req, res) => {
  const parsed = parseYouTubeUrl(req.query.url);
  if (!parsed) {
    return res.status(400).json({ error: 'Link YouTube / YT Music tidak valid.' });
  }

  try {
    if (parsed.type === 'playlist' && parsed.listId) {
      const tracks = await resolvePlaylist(parsed.listId);
      if (tracks.length === 0) {
        return res.status(404).json({ error: 'Playlist kosong atau bersifat private.' });
      }
      return res.json({ type: 'playlist', tracks });
    }

    const track = await resolveTrack(parsed.videoId);
    return res.json({ type: 'track', tracks: [track] });
  } catch (err) {
    console.error('[resolve error]', err.message);
    res.status(500).json({ error: 'Gagal mengambil lagu/playlist dari YouTube.' });
  }
});

app.get('/api/stream/:videoId', async (req, res) => {
  const { videoId } = req.params;
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return res.status(400).json({ error: 'Video ID tidak valid.' });
  }

  const proxyAudio = async (retry = false) => {
    const streamUrl = await getAudioStreamUrl(videoId, retry);
    const parsedUrl = new URL(streamUrl);
    const client = parsedUrl.protocol === 'https:' ? https : http;

    const headers = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
    };
    if (req.headers.range) headers.Range = req.headers.range;

    const upstreamReq = client.get(streamUrl, { headers }, (upstreamRes) => {
      if ((upstreamRes.statusCode === 403 || upstreamRes.statusCode === 410) && !retry) {
        upstreamRes.resume();
        return proxyAudio(true).catch((e) => {
          console.error('[stream retry error]', e.message);
          if (!res.headersSent) res.status(502).end();
        });
      }

      const responseHeaders = {
        'Content-Type': upstreamRes.headers['content-type'] || 'audio/mp4',
        'Accept-Ranges': upstreamRes.headers['accept-ranges'] || 'bytes',
        'Cache-Control': 'no-store'
      };
      if (upstreamRes.headers['content-length']) {
        responseHeaders['Content-Length'] = upstreamRes.headers['content-length'];
      }
      if (upstreamRes.headers['content-range']) {
        responseHeaders['Content-Range'] = upstreamRes.headers['content-range'];
      }

      res.writeHead(upstreamRes.statusCode || 200, responseHeaders);
      upstreamRes.pipe(res);
    });

    upstreamReq.on('error', (err) => {
      console.error('[upstream stream error]', err.message);
      if (!res.headersSent) res.status(502).end();
    });

    req.on('close', () => upstreamReq.destroy());
  };

  try {
    await proxyAudio(false);
  } catch (err) {
    console.error('[stream error]', err.message);
    if (!res.headersSent) res.status(500).json({ error: 'Gagal memutar stream audio.' });
  }
});

// --- Room & Sync Engine ---
const rooms = new Map();
const roomCleanupTimers = new Map();

function getCurrentTrackPosition(room) {
  if (!room.currentTrack) return 0;
  if (!room.isPlaying) return room.anchorTime;
  const elapsed = (Date.now() - room.anchorTimestamp) / 1000;
  const pos = room.anchorTime + Math.max(0, elapsed);
  return room.currentTrack.duration > 0 ? Math.min(pos, room.currentTrack.duration) : pos;
}

function serializeRoom(room) {
  return {
    id: room.id,
    hasPin: Boolean(room.pin),
    controlMode: room.controlMode,
    hostId: room.hostId,
    currentTrack: room.currentTrack,
    queue: room.queue,
    isPlaying: room.isPlaying,
    anchorTime: room.anchorTime,
    anchorTimestamp: room.anchorTimestamp,
    serverNow: Date.now(),
    listeners: Array.from(room.listeners.values())
  };
}

function broadcastRoom(roomId) {
  const room = rooms.get(roomId);
  if (!room) return;
  io.to(roomId).emit('room_state', serializeRoom(room));
}

function canControl(room, socketId) {
  if (room.controlMode === 'host') {
    return room.hostId === socketId;
  }
  return true;
}

io.on('connection', (socket) => {
  let activeRoomId = null;

  socket.on('join_room', ({ roomId, userName, pin, controlMode }) => {
    const cleanRoomId = String(roomId || '').trim().toUpperCase().slice(0, 24);
    if (!cleanRoomId) return;

    if (roomCleanupTimers.has(cleanRoomId)) {
      clearTimeout(roomCleanupTimers.get(cleanRoomId));
      roomCleanupTimers.delete(cleanRoomId);
    }

    let room = rooms.get(cleanRoomId);
    if (!room) {
      room = {
        id: cleanRoomId,
        pin: String(pin || '').trim().slice(0, 12),
        controlMode: controlMode === 'host' ? 'host' : 'all',
        hostId: socket.id,
        currentTrack: null,
        queue: [],
        isPlaying: false,
        anchorTime: 0,
        anchorTimestamp: Date.now(),
        listeners: new Map()
      };
      rooms.set(cleanRoomId, room);
    } else if (room.pin && room.pin !== String(pin || '').trim()) {
      socket.emit('join_error', { message: 'PIN room salah atau wajib diisi!' });
      return;
    }

    if (activeRoomId && activeRoomId !== cleanRoomId) {
      const prevRoom = rooms.get(activeRoomId);
      if (prevRoom) {
        prevRoom.listeners.delete(socket.id);
        broadcastRoom(activeRoomId);
      }
      socket.leave(activeRoomId);
    }

    activeRoomId = cleanRoomId;
    socket.join(cleanRoomId);
    if (!room.hostId) room.hostId = socket.id;

    room.listeners.set(socket.id, {
      id: socket.id,
      name: String(userName || 'teman sirkel').trim().slice(0, 24) || 'teman sirkel',
      isHost: room.hostId === socket.id
    });

    socket.emit('join_success', { roomId: cleanRoomId });
    broadcastRoom(cleanRoomId);
  });

  socket.on('add_tracks', ({ roomId, tracks }) => {
    const room = rooms.get(roomId);
    if (!room || !Array.isArray(tracks) || tracks.length === 0) return;
    if (!canControl(room, socket.id)) return;

    const valid = tracks.filter((t) => t && t.videoId);
    if (valid.length === 0) return;

    if (!room.currentTrack) {
      room.currentTrack = valid[0];
      room.isPlaying = true;
      room.anchorTime = 0;
      room.anchorTimestamp = Date.now();
      room.queue.push(...valid.slice(1));
    } else {
      room.queue.push(...valid);
    }
    broadcastRoom(roomId);
  });

  socket.on('play_pause', ({ roomId, isPlaying }) => {
    const room = rooms.get(roomId);
    if (!room || !room.currentTrack || !canControl(room, socket.id)) return;

    room.anchorTime = getCurrentTrackPosition(room);
    room.anchorTimestamp = Date.now();
    room.isPlaying = Boolean(isPlaying);
    broadcastRoom(roomId);
  });

  socket.on('seek', ({ roomId, time }) => {
    const room = rooms.get(roomId);
    if (!room || !room.currentTrack || !canControl(room, socket.id)) return;

    const target = Math.max(0, Number(time) || 0);
    room.anchorTime = room.currentTrack.duration > 0 ? Math.min(target, room.currentTrack.duration) : target;
    room.anchorTimestamp = Date.now();
    broadcastRoom(roomId);
  });

  socket.on('next_track', ({ roomId }) => {
    const room = rooms.get(roomId);
    if (!room || !canControl(room, socket.id)) return;

    if (room.queue.length > 0) {
      room.currentTrack = room.queue.shift();
      room.isPlaying = true;
      room.anchorTime = 0;
      room.anchorTimestamp = Date.now();
    } else {
      room.currentTrack = null;
      room.isPlaying = false;
      room.anchorTime = 0;
      room.anchorTimestamp = Date.now();
    }
    broadcastRoom(roomId);
  });

  socket.on('remove_from_queue', ({ roomId, index }) => {
    const room = rooms.get(roomId);
    if (!room || !canControl(room, socket.id)) return;
    if (index >= 0 && index < room.queue.length) {
      room.queue.splice(index, 1);
      broadcastRoom(roomId);
    }
  });

  socket.on('track_ended', ({ roomId, videoId }) => {
    const room = rooms.get(roomId);
    if (!room || !room.currentTrack || room.currentTrack.videoId !== videoId) return;

    if (room.queue.length > 0) {
      room.currentTrack = room.queue.shift();
      room.isPlaying = true;
      room.anchorTime = 0;
      room.anchorTimestamp = Date.now();
    } else {
      room.currentTrack = null;
      room.isPlaying = false;
      room.anchorTime = 0;
      room.anchorTimestamp = Date.now();
    }
    broadcastRoom(roomId);
  });

  socket.on('disconnect', () => {
    if (!activeRoomId) return;
    const room = rooms.get(activeRoomId);
    if (!room) return;

    room.listeners.delete(socket.id);
    if (room.hostId === socket.id) {
      const nextHost = room.listeners.keys().next().value || null;
      room.hostId = nextHost;
      if (nextHost && room.listeners.has(nextHost)) {
        room.listeners.get(nextHost).isHost = true;
      }
    }
    broadcastRoom(activeRoomId);

    if (room.listeners.size === 0) {
      const timer = setTimeout(() => {
        const check = rooms.get(activeRoomId);
        if (check && check.listeners.size === 0) rooms.delete(activeRoomId);
        roomCleanupTimers.delete(activeRoomId);
      }, 15 * 60 * 1000);
      roomCleanupTimers.set(activeRoomId, timer);
    }
  });
});

server.listen(PORT, () => {
  console.log('eomusic server running on http://localhost:' + PORT);
});
```
