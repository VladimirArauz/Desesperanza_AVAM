require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');
const mysql = require('mysql2/promise');
const session = require('express-session');
const MySQLStore = require('express-mysql-session')(session);
const bcrypt = require('bcryptjs');
const multer = require('multer');
const cookieParser = require('cookie-parser');
const { v4: uuidv4 } = require('uuid');

const app = express();

const PORT = process.env.PORT || 3000;
const DB_HOST = process.env.DB_HOST || 'localhost';
const DB_PORT = process.env.DB_PORT || 3306;
const DB_USER = process.env.DB_USER || 'root';
const DB_PASSWORD = process.env.DB_PASSWORD || 'n0m3l0';
const DB_NAME = process.env.DB_NAME || 'panaderia';
const SESSION_SECRET = process.env.SESSION_SECRET || 'change_this_secret';

// Ensure uploads folder exists
const uploadDir = path.join(__dirname, 'public', 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });

// MySQL pool
const pool = mysql.createPool({
  host: DB_HOST,
  port: DB_PORT,
  user: DB_USER,
  password: DB_PASSWORD,
  database: DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

// Use the promise-based pool (created above) for the session store so the store
// uses a client that supports modern authentication (mysql2 promise wrapper).
const sessionStore = new MySQLStore({}, pool);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(session({
  key: 'sid',
  secret: SESSION_SECRET,
  store: sessionStore,
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 1000 * 60 * 60 * 24 } // 1 day
}));

app.use(express.static(path.join(__dirname, 'public')));

// Multer setup
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    const name = `${Date.now()}-${file.originalname.replace(/\s+/g,'_')}`;
    cb(null, name);
  }
});
const upload = multer({ storage });

// Helpers
async function query(sql, params) {
  const [rows] = await pool.execute(sql, params);
  return rows;
}

function requireAuth(req, res, next) {
  if (req.session && req.session.user) return next();
  return res.status(401).json({ error: 'Not authenticated' });
}

function requireAdmin(req, res, next) {
  if (req.session && req.session.user && req.session.user.is_admin) return next();
  return res.status(403).json({ error: 'Admin required' });
}

// Auth routes
app.post('/api/auth/register', async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password) return res.status(400).json({ error: 'Missing fields' });
    const existing = await query('SELECT id FROM users WHERE email = ?', [email]);
    if (existing.length) return res.status(400).json({ error: 'Email already registered' });
    const hash = await bcrypt.hash(password, 10);
    const result = await query('INSERT INTO users (name,email,password_hash) VALUES (?,?,?)', [name, email, hash]);
    const userId = result.insertId;
    req.session.user = { id: userId, name, email, is_admin: 0 };
    res.json({ ok: true, user: { id: userId, name, email } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: 'Missing fields' });
    const rows = await query('SELECT id, name, email, password_hash, is_admin FROM users WHERE email = ?', [email]);
    if (!rows.length) return res.status(400).json({ error: 'Invalid credentials' });
    const user = rows[0];
    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) return res.status(400).json({ error: 'Invalid credentials' });
    req.session.user = { id: user.id, name: user.name, email: user.email, is_admin: user.is_admin };
    res.json({ ok: true, user: req.session.user });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/auth/logout', (req, res) => {
  req.session.destroy(err => {
    if (err) return res.status(500).json({ error: 'Logout failed' });
    res.clearCookie('sid');
    res.json({ ok: true });
  });
});

// Password reset request
app.post('/api/auth/reset-request', async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: 'Missing email' });
    const rows = await query('SELECT id FROM users WHERE email = ?', [email]);
    if (!rows.length) return res.json({ ok: true, message: 'If user exists, reset token created' });
    const userId = rows[0].id;
    const token = uuidv4();
    const expiresAt = new Date(Date.now() + 1000 * 60 * 60); // 1 hour
    await query('INSERT INTO password_resets (user_id, token, expires_at) VALUES (?,?,?)', [userId, token, expiresAt]);
    // For demo, return token. In production send by email.
    res.json({ ok: true, token });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/auth/reset', async (req, res) => {
  try {
    const { token, newPassword } = req.body;
    if (!token || !newPassword) return res.status(400).json({ error: 'Missing fields' });
    const rows = await query('SELECT id, user_id, expires_at, used FROM password_resets WHERE token = ?', [token]);
    if (!rows.length) return res.status(400).json({ error: 'Invalid token' });
    const rec = rows[0];
    if (rec.used) return res.status(400).json({ error: 'Token already used' });
    if (new Date(rec.expires_at) < new Date()) return res.status(400).json({ error: 'Token expired' });
    const hash = await bcrypt.hash(newPassword, 10);
    await query('UPDATE users SET password_hash = ? WHERE id = ?', [hash, rec.user_id]);
    await query('UPDATE password_resets SET used = 1 WHERE id = ?', [rec.id]);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Breads CRUD
app.get('/api/breads', async (req, res) => {
  try {
    const rows = await query('SELECT * FROM breads ORDER BY id DESC');
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.get('/api/breads/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const rows = await query('SELECT * FROM breads WHERE id = ?', [id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    res.json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/breads', requireAdmin, upload.single('image'), async (req, res) => {
  try {
    const { name, description, stock, price, seasonal, theme } = req.body;
    const image_path = req.file ? path.join('uploads', path.basename(req.file.path)).replace(/\\/g, '/') : null;
    const result = await query(
      'INSERT INTO breads (name, description, image_path, stock, price, seasonal, theme) VALUES (?,?,?,?,?,?,?)',
      [name, description, image_path, parseInt(stock || 0), parseFloat(price || 0), seasonal ? 1 : 0, theme || null]
    );
    res.json({ ok: true, id: result.insertId });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.put('/api/breads/:id', requireAdmin, upload.single('image'), async (req, res) => {
  try {
    const id = req.params.id;
    const { name, description, stock, price, seasonal, theme } = req.body;
    const rows = await query('SELECT image_path FROM breads WHERE id = ?', [id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    let image_path = rows[0].image_path;
    if (req.file) {
      // remove old
      if (image_path) {
        const old = path.join(__dirname, 'public', image_path);
        try { fs.unlinkSync(old); } catch (e) { /* ignore */ }
      }
      image_path = path.join('uploads', path.basename(req.file.path)).replace(/\\/g, '/');
    }
    await query(
      'UPDATE breads SET name=?, description=?, image_path=?, stock=?, price=?, seasonal=?, theme=?, updated_at=NOW() WHERE id=?',
      [name, description, image_path, parseInt(stock || 0), parseFloat(price || 0), seasonal ? 1 : 0, theme || null, id]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.delete('/api/breads/:id', requireAdmin, async (req, res) => {
  try {
    const id = req.params.id;
    const rows = await query('SELECT image_path FROM breads WHERE id = ?', [id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    const image_path = rows[0].image_path;
    if (image_path) {
      const p = path.join(__dirname, 'public', image_path);
      try { fs.unlinkSync(p); } catch (e) { /* ignore */ }
    }
    await query('DELETE FROM breads WHERE id = ?', [id]);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Cart in session
function getSessionCart(req) {
  if (!req.session.cart) req.session.cart = { items: {} };
  return req.session.cart;
}

app.get('/api/cart', async (req, res) => {
  const cart = getSessionCart(req);
  // enrich items
  const itemIds = Object.keys(cart.items).map(id => parseInt(id));
  if (!itemIds.length) return res.json({ items: [] });
  const rows = await query(`SELECT id, name, price, image_path, stock FROM breads WHERE id IN (${itemIds.map(()=>'?').join(',')})`, itemIds);
  const items = rows.map(r => ({
    breadId: r.id,
    name: r.name,
    price: parseFloat(r.price),
    image_path: r.image_path,
    stock: r.stock,
    quantity: cart.items[r.id].quantity
  }));
  res.json({ items });
});

app.post('/api/cart/add', async (req, res) => {
  try {
    const { breadId, quantity } = req.body;
    const q = Math.max(1, parseInt(quantity || 1));
    const rows = await query('SELECT id, stock, price FROM breads WHERE id = ?', [breadId]);
    if (!rows.length) return res.status(404).json({ error: 'Bread not found' });
    const bread = rows[0];
    if (q > bread.stock) return res.status(400).json({ error: 'Not enough stock' });
    const cart = getSessionCart(req);
    if (!cart.items[breadId]) cart.items[breadId] = { quantity: 0 };
    cart.items[breadId].quantity = Math.min(bread.stock, cart.items[breadId].quantity + q);
    res.json({ ok: true, cart: cart.items });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/cart/update', async (req, res) => {
  try {
    const { breadId, quantity } = req.body;
    const q = Math.max(0, parseInt(quantity || 0));
    const rows = await query('SELECT id, stock FROM breads WHERE id = ?', [breadId]);
    if (!rows.length) return res.status(404).json({ error: 'Bread not found' });
    const bread = rows[0];
    const cart = getSessionCart(req);
    if (q === 0) { delete cart.items[breadId]; }
    else cart.items[breadId] = { quantity: Math.min(q, bread.stock) };
    res.json({ ok: true, cart: cart.items });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/cart/remove', (req, res) => {
  const { breadId } = req.body;
  const cart = getSessionCart(req);
  delete cart.items[breadId];
  res.json({ ok: true, cart: cart.items });
});

// Simple health
app.get('/api/me', (req, res) => {
  res.json({ user: req.session.user || null });
});

app.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
});
