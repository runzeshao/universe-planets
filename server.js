require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const cors = require('cors');
const fs = require('fs');
const multer = require('multer');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

const PORT = process.env.PORT || 4000;
const JWT_SECRET = process.env.JWT_SECRET || 'change_this_secret_in_production';
const GROK_API_KEY = process.env.GROK_API_KEY || '';
const DB_FILE = path.join(__dirname, 'db.json');
const OPENAI_KEY = process.env.OPENAI_API_KEY || '';
const HF_VALID = OPENAI_KEY.startsWith('sk-');
const IMAGES_DIR = path.join(__dirname, 'images');
const FILES_DIR = path.join(__dirname, 'files');

if (!fs.existsSync(IMAGES_DIR)) fs.mkdirSync(IMAGES_DIR);
if (!fs.existsSync(FILES_DIR)) fs.mkdirSync(FILES_DIR);

if (HF_VALID) console.log('✅ OpenAI GPT Image enabled');
else console.log('⚠️  OpenAI key not configured');

// ── Storage limits ────────────────────────────────────────────────────────────
const FREE_STORAGE = 500 * 1024 * 1024;   // 500MB
const MAX_FILE_SIZE = 100 * 1024 * 1024;  // 100MB per file

// ── Multer: planet image upload ───────────────────────────────────────────────
const imageUpload = multer({
  storage: multer.diskStorage({
    destination: IMAGES_DIR,
    filename: (req, file, cb) => cb(null, `upload_${Date.now()}${path.extname(file.originalname)}`)
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('Only images allowed'));
  }
});

// ── Multer: user file upload ──────────────────────────────────────────────────
const fileUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = path.join(FILES_DIR, String(req.user.id));
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname);
      cb(null, `f_${Date.now()}_${Math.random().toString(36).slice(2)}${ext}`);
    }
  }),
  limits: { fileSize: MAX_FILE_SIZE },
});

// ── JSON persistence ──────────────────────────────────────────────────────────
function loadDB() {
  let db = { users: [], planets: [], files: [], visits: [], stars: [], notifications: [],
    nextUserId: 1, nextPlanetId: 1, nextFileId: 1, nextVisitId: 1, nextStarId: 1, nextNotifId: 1 };
  if (fs.existsSync(DB_FILE)) {
    try {
      const saved = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      db = { ...db, ...saved };
    } catch {}
  }
  // Ensure all collections exist (backward compat)
  if (!db.files) db.files = [];
  if (!db.visits) db.visits = [];
  if (!db.stars) db.stars = [];
  if (!db.notifications) db.notifications = [];
  if (!db.nextFileId) db.nextFileId = 1;
  if (!db.nextVisitId) db.nextVisitId = 1;
  if (!db.nextStarId) db.nextStarId = 1;
  if (!db.nextNotifId) db.nextNotifId = 1;
  return db;
}
function saveDB(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}
let db = loadDB();

// ── Migration: fill missing fields on existing records ────────────────────────
let migrated = false;
db.users.forEach(u => {
  if (!u.bio) { u.bio = ''; migrated = true; }
  if (!u.avatar_color) { u.avatar_color = '#' + Math.floor(Math.random()*0xffffff).toString(16).padStart(6,'0'); migrated = true; }
  if (u.storage_used === undefined) { u.storage_used = 0; migrated = true; }
  if (!u.storage_limit) { u.storage_limit = FREE_STORAGE; migrated = true; }
});
if (migrated) { saveDB(db); console.log('✅ DB migrated'); }

app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));
// Serve user files
app.use('/files', express.static(FILES_DIR));

// ── Auth middleware ───────────────────────────────────────────────────────────
function authMiddleware(req, res, next) {
  const token = req.headers['authorization']?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'No token' });
  try { req.user = jwt.verify(token, JWT_SECRET); next(); }
  catch { res.status(401).json({ error: 'Invalid token' }); }
}

// ── Helper: push notification ─────────────────────────────────────────────────
function pushNotif(userId, type, data) {
  const notif = { id: db.nextNotifId++, user_id: userId, type, data, read: false, created_at: Date.now() };
  db.notifications.push(notif);
  saveDB(db);
  io.emit('notification:new', { userId, notif });
}

// ── OpenAI image generation ───────────────────────────────────────────────────
async function generatePlanetImage(prompt) {
  if (!HF_VALID) return null;
  try {
    const res = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${OPENAI_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'gpt-image-1', prompt, n: 1, size: '1024x1024', quality: 'medium' })
    });
    if (!res.ok) { console.error('OpenAI error:', res.status); return null; }
    const data = await res.json();
    const item = data.data?.[0];
    if (!item) return null;
    if (item.url) return item.url;
    if (item.b64_json) {
      const filename = `planet_${Date.now()}.png`;
      fs.writeFileSync(path.join(IMAGES_DIR, filename), Buffer.from(item.b64_json, 'base64'));
      return `/images/${filename}`;
    }
    return null;
  } catch (err) { console.error('OpenAI exception:', err.message); return null; }
}

function buildPlanetImagePrompt(description, params) {
  const surfaceDescriptions = {
    gas: 'swirling gas bands, massive storms', lava: 'molten lava flows, volcanic craters',
    ice: 'frozen tundra, ice crystals', ocean: 'deep ocean surface, waves',
    rocky: 'rocky terrain, craters', desert: 'vast sand dunes',
    jungle: 'dense alien vegetation', crystal: 'crystalline formations'
  };
  const s = surfaceDescriptions[params.surface_type] || 'planetary surface';
  const atm = params.atmosphere_density > 0.3 ? `glowing ${params.atmosphere_color} atmosphere,` : '';
  const rings = params.has_rings ? 'surrounded by planetary rings,' : '';
  return `Photorealistic alien planet texture, ${description}, ${s}, ${atm} ${rings} cinematic, ultra-detailed, 4K, no text`.replace(/\s+/g, ' ').trim();
}

// ═══════════════════════════════════════════════════════════════════════════════
// AUTH ROUTES
// ═══════════════════════════════════════════════════════════════════════════════

app.get('/api/check-username/:username', (req, res) => {
  const { username } = req.params;
  if (!username || username.length < 2) return res.json({ available: false, reason: 'too_short' });
  if (username.length > 24) return res.json({ available: false, reason: 'too_long' });
  if (!/^[a-zA-Z0-9_一-鿿]+$/.test(username)) return res.json({ available: false, reason: 'invalid_chars' });
  res.json({ available: !db.users.some(u => u.username.toLowerCase() === username.toLowerCase()) });
});

app.post('/api/register', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Missing fields' });
  if (username.length < 2 || username.length > 24) return res.status(400).json({ error: 'Username 2-24 chars' });
  if (password.length < 6) return res.status(400).json({ error: 'Password min 6 chars' });
  if (db.users.some(u => u.username.toLowerCase() === username.toLowerCase()))
    return res.status(409).json({ error: 'Username taken' });
  const hash = await bcrypt.hash(password, 10);
  const id = db.nextUserId++;
  db.users.push({
    id, username, password: hash,
    bio: '', avatar_color: '#' + Math.floor(Math.random()*0xffffff).toString(16).padStart(6,'0'),
    storage_used: 0, storage_limit: FREE_STORAGE, created_at: Date.now()
  });
  saveDB(db);
  const token = jwt.sign({ id, username }, JWT_SECRET, { expiresIn: '30d' });
  res.json({ token, username });
});

app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;
  const user = db.users.find(u => u.username.toLowerCase() === username?.toLowerCase());
  if (!user) return res.status(401).json({ error: 'User not found' });
  if (!await bcrypt.compare(password, user.password)) return res.status(401).json({ error: 'Wrong password' });
  const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: '30d' });
  res.json({ token, username: user.username });
});

app.get('/api/me', authMiddleware, (req, res) => {
  const user = db.users.find(u => u.id === req.user.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  const { password: _, ...safe } = user;
  res.json(safe);
});

app.patch('/api/me', authMiddleware, (req, res) => {
  const user = db.users.find(u => u.id === req.user.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (req.body.bio !== undefined) user.bio = String(req.body.bio).slice(0, 120);
  if (req.body.avatar_color !== undefined && /^#[0-9a-fA-F]{6}$/.test(req.body.avatar_color))
    user.avatar_color = req.body.avatar_color;
  saveDB(db);
  const { password: _, ...safe } = user;
  res.json(safe);
});

// ═══════════════════════════════════════════════════════════════════════════════
// PLANET ROUTES
// ═══════════════════════════════════════════════════════════════════════════════

app.get('/api/planets', (req, res) => {
  const result = [...db.planets].reverse().map(p => ({
    ...p,
    star_count: db.stars.filter(s => s.planet_id === p.id).length,
    visit_count: db.visits.filter(v => v.planet_id === p.id).length
  }));
  res.json(result);
});

app.get('/api/planets/:id/detail', (req, res) => {
  const id = parseInt(req.params.id);
  const planet = db.planets.find(p => p.id === id);
  if (!planet) return res.status(404).json({ error: 'Planet not found' });
  const owner = db.users.find(u => u.id === planet.owner_id);
  const publicFiles = db.files.filter(f => f.owner_id === planet.owner_id && f.public);
  const starCount = db.stars.filter(s => s.planet_id === id).length;
  const allVisits = db.visits.filter(v => v.planet_id === id);
  const visitCount = allVisits.length;
  const recentVisits = allVisits.slice(-20).reverse();
  res.json({
    ...planet, star_count: starCount, visit_count: visitCount,
    owner_bio: owner?.bio || '',
    owner_avatar_color: owner?.avatar_color || '#7040e0',
    recent_visits: recentVisits,
    public_files: publicFiles.map(f => ({
      id: f.id, original_name: f.original_name,
      size: f.size, mimetype: f.mimetype, downloads: f.downloads
    }))
  });
});

app.post('/api/planets', authMiddleware, (req, res) => {
  if (db.planets.some(p => p.owner_id === req.user.id))
    return res.status(409).json({ error: 'You already have a planet. Delete it first.' });
  const d = req.body;
  const required = ['name', 'x', 'y', 'z', 'radius', 'color1', 'color2', 'color3'];
  for (const f of required) {
    if (d[f] === undefined || d[f] === null) return res.status(400).json({ error: `Missing ${f}` });
  }
  const owner = db.users.find(u => u.id === req.user.id);
  const id = db.nextPlanetId++;
  const planet = {
    id, owner_id: req.user.id, owner_name: req.user.username,
    name: d.name, description: d.description || '',
    x: d.x, y: d.y, z: d.z, radius: d.radius,
    image_url: d.image_url || null,
    color1: d.color1, color2: d.color2, color3: d.color3,
    atmosphere_color: d.atmosphere_color || null, atmosphere_density: d.atmosphere_density || 0,
    has_rings: d.has_rings ? 1 : 0,
    ring_color: d.ring_color || null, ring_inner: d.ring_inner || 1.4, ring_outer: d.ring_outer || 2.2,
    surface_type: d.surface_type || 'rocky', roughness: d.roughness ?? 0.5,
    emissive_color: d.emissive_color || '#000000',
    cloud_color: d.cloud_color || null, cloud_density: d.cloud_density || 0,
    num_moons: d.num_moons || 0, special_effect: d.special_effect || 'none',
    created_at: Date.now()
  };
  db.planets.push(planet);
  saveDB(db);
  io.emit('planet:new', { ...planet, star_count: 0, visit_count: 0,
    owner_bio: owner?.bio || '', owner_avatar_color: owner?.avatar_color || '#7040e0' });
  res.json(planet);
});

app.delete('/api/planets/:id', authMiddleware, (req, res) => {
  const id = parseInt(req.params.id);
  const idx = db.planets.findIndex(p => p.id === id);
  if (idx === -1) return res.status(404).json({ error: 'Planet not found' });
  if (db.planets[idx].owner_id !== req.user.id) return res.status(403).json({ error: 'Not your planet' });
  db.planets.splice(idx, 1);
  saveDB(db);
  io.emit('planet:delete', { id });
  res.json({ ok: true });
});

app.post('/api/generate-planet', authMiddleware, async (req, res) => {
  const { description } = req.body;
  if (!description) return res.status(400).json({ error: 'No description' });
  const grokPrompt = `You are a sci-fi planet designer. Based on this description, generate planet visual parameters as JSON.
Description: "${description}"
Return ONLY a valid JSON object with these fields:
{"color1":"#rrggbb","color2":"#rrggbb","color3":"#rrggbb","atmosphere_color":"#rrggbb","atmosphere_density":0.0-1.0,"has_rings":true/false,"ring_color":"#rrggbb","ring_inner":1.3-1.6,"ring_outer":1.8-2.6,"surface_type":"rocky|gas|ice|lava|ocean|desert|jungle|crystal","roughness":0.0-1.0,"emissive_color":"#rrggbb","cloud_color":"#rrggbb or null","cloud_density":0.0-1.0,"num_moons":0-3,"special_effect":"none|lava_glow|aurora|storm|crystal_shimmer","radius":0.6-2.5}`;
  let params = null;
  try {
    const grokRes = await fetch('https://api.x.ai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${GROK_API_KEY}` },
      body: JSON.stringify({ model: 'grok-3-mini', messages: [{ role: 'user', content: grokPrompt }], temperature: 0.9, max_tokens: 500 })
    });
    const grokData = await grokRes.json();
    const text = grokData.choices?.[0]?.message?.content || '{}';
    const match = text.match(/\{[\s\S]*?\}/);
    if (match) params = JSON.parse(match[0]);
  } catch (e) { console.error('Grok error:', e.message); }
  if (!params) params = {
    color1: '#3a5a8a', color2: '#1a2a4a', color3: '#6a8aaa',
    atmosphere_color: '#4060c0', atmosphere_density: 0.5,
    has_rings: false, ring_color: '#c8a060', ring_inner: 1.4, ring_outer: 2.1,
    surface_type: 'rocky', roughness: 0.6, emissive_color: '#000000',
    cloud_color: null, cloud_density: 0, num_moons: 0, special_effect: 'none', radius: 1.0
  };
  if (!params.radius) params.radius = 0.8 + Math.random() * 1.2;
  let imageUrl = null;
  if (HF_VALID) imageUrl = await generatePlanetImage(buildPlanetImagePrompt(description, params));
  res.json({ params, imageUrl, imageEnabled: HF_VALID });
});

app.post('/api/upload-image', authMiddleware, imageUpload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  res.json({ imageUrl: `/images/${req.file.filename}` });
});

// ═══════════════════════════════════════════════════════════════════════════════
// FILE ROUTES
// ═══════════════════════════════════════════════════════════════════════════════

app.post('/api/files', authMiddleware, (req, res, next) => {
  // Check storage before accepting upload
  const user = db.users.find(u => u.id === req.user.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  fileUpload.single('file')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: 'No file' });
    if ((user.storage_used || 0) + req.file.size > user.storage_limit) {
      fs.unlinkSync(req.file.path);
      return res.status(413).json({ error: '存储空间不足' });
    }
    const fileRecord = {
      id: db.nextFileId++,
      owner_id: req.user.id,
      original_name: req.file.originalname,
      stored_name: req.file.filename,
      mimetype: req.file.mimetype,
      size: req.file.size,
      public: req.body.public === 'true',
      downloads: 0,
      created_at: Date.now()
    };
    db.files.push(fileRecord);
    user.storage_used = (user.storage_used || 0) + req.file.size;
    saveDB(db);
    res.json(fileRecord);
  });
});

app.get('/api/files/mine', authMiddleware, (req, res) => {
  const myFiles = db.files.filter(f => f.owner_id === req.user.id);
  res.json(myFiles);
});

app.get('/api/files/planet/:userId', (req, res) => {
  const userId = parseInt(req.params.userId);
  const publicFiles = db.files
    .filter(f => f.owner_id === userId && f.public)
    .map(f => ({ id: f.id, original_name: f.original_name, size: f.size, mimetype: f.mimetype, downloads: f.downloads }));
  res.json(publicFiles);
});

app.patch('/api/files/:id/visibility', authMiddleware, (req, res) => {
  const id = parseInt(req.params.id);
  const file = db.files.find(f => f.id === id);
  if (!file) return res.status(404).json({ error: 'File not found' });
  if (file.owner_id !== req.user.id) return res.status(403).json({ error: 'Not your file' });
  file.public = !file.public;
  saveDB(db);
  res.json({ id: file.id, public: file.public });
});

app.delete('/api/files/:id', authMiddleware, (req, res) => {
  const id = parseInt(req.params.id);
  const idx = db.files.findIndex(f => f.id === id);
  if (idx === -1) return res.status(404).json({ error: 'File not found' });
  if (db.files[idx].owner_id !== req.user.id) return res.status(403).json({ error: 'Not your file' });
  const file = db.files[idx];
  const filePath = path.join(FILES_DIR, String(req.user.id), file.stored_name);
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  const user = db.users.find(u => u.id === req.user.id);
  if (user) user.storage_used = Math.max(0, (user.storage_used || 0) - file.size);
  db.files.splice(idx, 1);
  saveDB(db);
  res.json({ ok: true });
});

app.get('/api/files/:id/download', (req, res) => {
  const id = parseInt(req.params.id);
  const file = db.files.find(f => f.id === id);
  if (!file) return res.status(404).json({ error: 'File not found' });
  if (!file.public) {
    // Allow owner to download private files
    const token = req.headers['authorization']?.split(' ')[1];
    if (!token) return res.status(403).json({ error: 'Private file' });
    try {
      const user = jwt.verify(token, JWT_SECRET);
      if (user.id !== file.owner_id) return res.status(403).json({ error: 'Private file' });
    } catch { return res.status(403).json({ error: 'Private file' }); }
  }
  file.downloads++;
  saveDB(db);
  const filePath = path.join(FILES_DIR, String(file.owner_id), file.stored_name);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'File missing on disk' });
  res.download(filePath, file.original_name);
});

// ═══════════════════════════════════════════════════════════════════════════════
// SOCIAL ROUTES
// ═══════════════════════════════════════════════════════════════════════════════

app.post('/api/visit/:planetId', authMiddleware, (req, res) => {
  const planetId = parseInt(req.params.planetId);
  const planet = db.planets.find(p => p.id === planetId);
  if (!planet) return res.status(404).json({ error: 'Planet not found' });
  if (planet.owner_id === req.user.id) return res.json({ ok: true, self: true });
  // Dedup: same visitor, same planet, within 1 hour
  const oneHourAgo = Date.now() - 3600000;
  const recent = db.visits.find(v =>
    v.planet_id === planetId && v.visitor_name === req.user.username && v.created_at > oneHourAgo
  );
  if (recent) return res.json({ ok: true, dedup: true });
  db.visits.push({ id: db.nextVisitId++, planet_id: planetId, visitor_name: req.user.username, created_at: Date.now() });
  pushNotif(planet.owner_id, 'visit', { visitor: req.user.username, planet_name: planet.name });
  saveDB(db);
  res.json({ ok: true });
});

app.post('/api/stars/:planetId', authMiddleware, (req, res) => {
  const planetId = parseInt(req.params.planetId);
  const planet = db.planets.find(p => p.id === planetId);
  if (!planet) return res.status(404).json({ error: 'Planet not found' });
  const existing = db.stars.find(s => s.planet_id === planetId && s.user_id === req.user.id);
  if (existing) {
    db.stars = db.stars.filter(s => s.id !== existing.id);
    saveDB(db);
    return res.json({ starred: false, star_count: db.stars.filter(s => s.planet_id === planetId).length });
  }
  db.stars.push({ id: db.nextStarId++, planet_id: planetId, user_id: req.user.id, created_at: Date.now() });
  pushNotif(planet.owner_id, 'star', { from: req.user.username, planet_name: planet.name });
  saveDB(db);
  res.json({ starred: true, star_count: db.stars.filter(s => s.planet_id === planetId).length });
});

app.get('/api/stars/mine', authMiddleware, (req, res) => {
  const starredIds = db.stars.filter(s => s.user_id === req.user.id).map(s => s.planet_id);
  res.json(starredIds);
});

// ═══════════════════════════════════════════════════════════════════════════════
// NOTIFICATION ROUTES
// ═══════════════════════════════════════════════════════════════════════════════

app.get('/api/notifications', authMiddleware, (req, res) => {
  const notifs = db.notifications
    .filter(n => n.user_id === req.user.id)
    .slice(-30).reverse();
  res.json(notifs);
});

app.post('/api/notifications/read', authMiddleware, (req, res) => {
  db.notifications.filter(n => n.user_id === req.user.id).forEach(n => { n.read = true; });
  saveDB(db);
  res.json({ ok: true });
});

// ═══════════════════════════════════════════════════════════════════════════════
// SOCKET.IO
// ═══════════════════════════════════════════════════════════════════════════════

io.on('connection', socket => {
  console.log('Client connected:', socket.id);
  socket.on('disconnect', () => console.log('Client disconnected:', socket.id));
});

server.listen(PORT, () => {
  console.log(`🌌 Universe server at http://localhost:${PORT}`);
  console.log(`   Users: ${db.users.length} | Planets: ${db.planets.length} | Files: ${db.files.length}`);
});
