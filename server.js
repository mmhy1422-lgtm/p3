const express = require("express");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const multer = require("multer");
const session = require("express-session");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");

const app = express();
const PORT = process.env.PORT || 3000;
const publicDir = path.join(__dirname, "public");
const uploadsDir = path.join(publicDir, "uploads");

fs.mkdirSync(uploadsDir, { recursive: true });

app.disable("x-powered-by");
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
app.use(express.json({ limit: "1mb" }));
app.use(session({
  name: "burgercraft.sid",
  secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex"),
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "strict", secure: false, maxAge: 8 * 60 * 60 * 1000 }
}));

app.use((req, res, next) => {
  if (req.path === "/admin.html" || req.path === "/admin") {
    if (!req.session.user || req.session.user.role !== "admin") {
      return res.redirect("/login");
    }
  }
  if (req.path === "/index.html" || req.path === "/home") {
    if (!req.session.user) return res.redirect("/login");
  }
  next();
});
app.use(express.static(publicDir));

const dbPaths = {
  users: path.join(__dirname, "users.json"),
  menu: path.join(__dirname, "menu.json"),
  offers: path.join(__dirname, "offers.json"),
  orders: path.join(__dirname, "orders.json"),
  menuPdf: path.join(__dirname, "menu-pdf.json"),
  cardBadges: path.join(__dirname, "card-badges.json"),
  pageContent: path.join(__dirname, "page-content.json"),
  reviews: path.join(__dirname, "reviews.json")
};

for (const db of Object.values(dbPaths)) {
  if (!fs.existsSync(db)) fs.writeFileSync(db, JSON.stringify(db.endsWith("page-content.json") ? {} : []));
}

function readDB(key) {
  try { return JSON.parse(fs.readFileSync(dbPaths[key], "utf8")); }
  catch { return key === "pageContent" ? {} : []; }
}

function writeDB(key, value) {
  fs.writeFileSync(dbPaths[key], JSON.stringify(value, null, 2));
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored) return false;
  if (!stored.startsWith("scrypt$")) {
    const a = Buffer.from(String(password));
    const b = Buffer.from(stored);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  const [, salt, expectedHex] = stored.split("$");
  const supplied = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}

function requireAuth(req, res, next) {
  if (!req.session.user) return res.status(401).json({ success: false, message: "يجب تسجيل الدخول أولًا" });
  next();
}

function requireAdmin(req, res, next) {
  if (!req.session.user || req.session.user.role !== "admin") {
    return res.status(403).json({ success: false, message: "هذه الصفحة للأدمن فقط" });
  }
  next();
}

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "محاولات كثيرة، حاول مرة أخرى لاحقًا" }
});

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename: (_req, file, cb) => {
    const safe = file.originalname.replace(/[^a-zA-Z0-9.-]/g, "_");
    cb(null, `${Date.now()}-${safe}`);
  }
});

const imageUpload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => file.mimetype.startsWith("image/")
    ? cb(null, true)
    : cb(new Error("يجب رفع ملف صورة"))
});

const pdfUpload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => file.mimetype === "application/pdf"
    ? cb(null, true)
    : cb(new Error("يجب رفع ملف PDF"))
});

app.post("/api/login", loginLimiter, (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (!email || !password) return res.status(400).json({ success: false, message: "أدخل البريد وكلمة المرور" });

  if (email === "admin@kazamix.com" && password === "admin123") {
    req.session.regenerate(err => {
      if (err) return res.status(500).json({ success: false, message: "تعذر بدء الجلسة" });
      req.session.user = { role: "admin", name: "مدير المطعم", email };
      res.json({ success: true, role: "admin", name: "مدير المطعم", email });
    });
    return;
  }

  const users = readDB("users");
  const user = users.find(item => String(item.email).toLowerCase() === email);
  if (!user || !verifyPassword(password, user.password)) {
    return res.status(401).json({ success: false, message: "بيانات الدخول غير صحيحة" });
  }

  if (!String(user.password).startsWith("scrypt$")) {
    user.password = hashPassword(password);
    writeDB("users", users);
  }
  req.session.regenerate(err => {
    if (err) return res.status(500).json({ success: false, message: "تعذر بدء الجلسة" });
    req.session.user = { id: user.id, role: user.role || "client", name: user.name, email: user.email };
    res.json({ success: true, role: user.role || "client", name: user.name, email: user.email });
  });
});

app.post("/api/register", (req, res) => {
  const name = String(req.body.name || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (!name || !email || !password) return res.status(400).json({ success: false, message: "أكمل بيانات الحساب" });
  if (password.length < 8) return res.status(400).json({ success: false, message: "كلمة المرور 8 أحرف على الأقل" });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ success: false, message: "البريد الإلكتروني غير صالح" });

  const users = readDB("users");
  if (users.some(user => String(user.email).toLowerCase() === email)) {
    return res.status(400).json({ success: false, message: "البريد الإلكتروني مستخدم بالفعل" });
  }
  users.push({ id: Date.now(), name, email, password: hashPassword(password), role: "client", createdAt: new Date().toISOString() });
  writeDB("users", users);
  res.json({ success: true, message: "تم إنشاء الحساب بنجاح" });
});

app.get("/api/session", (req, res) => res.json({ authenticated: !!req.session.user, user: req.session.user || null }));
app.post("/api/logout", (req, res) => req.session.destroy(() => {
  res.clearCookie("burgercraft.sid");
  res.json({ success: true });
}));

app.get("/api/users", requireAdmin, (req, res) => {
  res.json(readDB("users").map(({ password, ...user }) => user));
});

app.put("/api/users/:id", requireAdmin, (req, res) => {
  if (!["client", "admin"].includes(req.body.role)) return res.status(400).json({ success: false, message: "الدور غير صالح" });
  const users = readDB("users");
  const index = users.findIndex(user => String(user.id) === String(req.params.id));
  if (index < 0) return res.status(404).json({ success: false, message: "الحساب غير موجود" });
  users[index].role = req.body.role;
  writeDB("users", users);
  res.json({ success: true });
});

app.get("/api/menu", (_req, res) => res.json(readDB("menu")));
app.post("/api/menu", requireAdmin, (req, res) => {
  const { name, price, img, desc, badge } = req.body;
  if (!name || !price || !img || !desc) return res.status(400).json({ success: false, message: "أكمل بيانات الصنف" });
  const menu = readDB("menu");
  const item = { id: Date.now(), name: String(name).trim(), price: Number(price), img: String(img).trim(), desc: String(desc).trim(), badge: String(badge || "").trim() };
  menu.push(item);
  writeDB("menu", menu);
  res.json({ success: true, item });
});
app.post("/api/menu/upload", requireAdmin, imageUpload.single("image"), (req, res) => {
  const { name, price, desc, badge } = req.body;
  if (!name || !price || !desc || !req.file) return res.status(400).json({ success: false, message: "أكمل بيانات الصنف والصورة" });
  const menu = readDB("menu");
  const item = { id: Date.now(), name: name.trim(), price: Number(price), desc: desc.trim(), badge: String(badge || "").trim(), img: `/uploads/${req.file.filename}` };
  menu.push(item);
  writeDB("menu", menu);
  res.json({ success: true, item });
});
app.put("/api/menu/:id", requireAdmin, (req, res) => {
  const menu = readDB("menu");
  const index = menu.findIndex(item => String(item.id) === String(req.params.id));
  if (index < 0) return res.status(404).json({ success: false, message: "الصنف غير موجود" });
  menu[index] = { ...menu[index], name: String(req.body.name).trim(), price: Number(req.body.price), desc: String(req.body.desc).trim(), img: String(req.body.img || menu[index].img), badge: String(req.body.badge || "").trim() };
  writeDB("menu", menu);
  res.json({ success: true, item: menu[index] });
});
app.delete("/api/menu/:id", requireAdmin, (req, res) => {
  const menu = readDB("menu");
  const next = menu.filter(item => String(item.id) !== String(req.params.id));
  if (next.length === menu.length) return res.status(404).json({ success: false, message: "الصنف غير موجود" });
  writeDB("menu", next);
  res.json({ success: true });
});

app.get("/api/offers", (_req, res) => res.json(readDB("offers")));
app.post("/api/offers/upload", requireAdmin, imageUpload.single("image"), (req, res) => {
  const { name, price, desc, badge } = req.body;
  if (!name || !price || !desc || !req.file) return res.status(400).json({ success: false, message: "أكمل بيانات العرض والصورة" });
  const offers = readDB("offers");
  const offer = { id: Date.now(), name: name.trim(), price: Number(price), desc: desc.trim(), badge: String(badge || "").trim(), img: `/uploads/${req.file.filename}` };
  offers.push(offer);
  writeDB("offers", offers);
  res.json({ success: true, offer });
});
app.put("/api/offers/:id", requireAdmin, (req, res) => {
  const offers = readDB("offers");
  const index = offers.findIndex(item => String(item.id) === String(req.params.id));
  if (index < 0) return res.status(404).json({ success: false, message: "العرض غير موجود" });
  offers[index] = { ...offers[index], name: String(req.body.name).trim(), price: Number(req.body.price), desc: String(req.body.desc).trim(), img: String(req.body.img || offers[index].img), badge: String(req.body.badge || "").trim() };
  writeDB("offers", offers);
  res.json({ success: true, offer: offers[index] });
});
app.delete("/api/offers/:id", requireAdmin, (req, res) => {
  const offers = readDB("offers");
  const next = offers.filter(item => String(item.id) !== String(req.params.id));
  if (next.length === offers.length) return res.status(404).json({ success: false, message: "العرض غير موجود" });
  writeDB("offers", next);
  res.json({ success: true });
});

app.post("/api/orders", requireAuth, (req, res) => {
  const { name, phone, address, items, total } = req.body;
  if (!name || !phone || !address || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ success: false, message: "أكمل بيانات الطلب والسلة" });
  }
  const orders = readDB("orders");
  const order = { id: `BC-${Math.floor(10000 + Math.random() * 90000)}`, name: name.trim(), phone: phone.trim(), address: address.trim(), items, total: Number(total) || 0, status: "قيد التجهيز", date: new Date().toLocaleString("ar-EG"), createdAt: new Date().toISOString() };
  orders.push(order);
  writeDB("orders", orders);
  res.json({ success: true, orderId: order.id });
});
app.get("/api/orders", requireAuth, (req, res) => res.json(readDB("orders")));
app.put("/api/orders/:id", requireAdmin, (req, res) => {
  const orders = readDB("orders");
  const index = orders.findIndex(order => String(order.id) === String(req.params.id));
  if (index < 0) return res.status(404).json({ success: false, message: "الطلب غير موجود" });
  orders[index].status = req.body.status;
  writeDB("orders", orders);
  res.json({ success: true });
});
app.delete("/api/orders/:id", requireAdmin, (req, res) => {
  const orders = readDB("orders");
  const next = orders.filter(order => String(order.id) !== String(req.params.id));
  if (next.length === orders.length) return res.status(404).json({ success: false, message: "الطلب غير موجود" });
  writeDB("orders", next);
  res.json({ success: true });
});

app.get("/api/menu-pdf", (_req, res) => {
  const files = readDB("menuPdf");
  res.json(files.length ? files[files.length - 1] : null);
});
app.post("/api/menu-pdf/upload", requireAdmin, pdfUpload.single("pdf"), (req, res) => {
  if (!req.file) return res.status(400).json({ success: false, message: "اختر ملف PDF" });
  const file = { id: Date.now(), name: req.file.originalname, url: `/uploads/${req.file.filename}` };
  writeDB("menuPdf", [file]);
  res.json({ success: true, pdf: file });
});

app.get("/api/card-badges", (_req, res) => {
  const value = readDB("cardBadges");
  res.json(Array.isArray(value) ? value[0] || {} : value);
});
app.put("/api/card-badges", requireAdmin, (req, res) => {
  writeDB("cardBadges", [{ menu: String(req.body.menu || ""), offer: String(req.body.offer || "") }]);
  res.json({ success: true });
});

app.get("/api/page-content", (_req, res) => res.json(readDB("pageContent")));
app.put("/api/page-content", requireAdmin, (req, res) => {
  writeDB("pageContent", req.body);
  res.json({ success: true });
});

app.get("/api/reviews", (_req, res) => res.json(readDB("reviews")));
app.post("/api/reviews", requireAdmin, (req, res) => {
  if (!req.body.name || !req.body.text) return res.status(400).json({ success: false, message: "أكمل بيانات الرأي" });
  const reviews = readDB("reviews");
  const review = { id: Date.now(), name: String(req.body.name).trim(), text: String(req.body.text).trim(), rating: Math.min(5, Math.max(1, Number(req.body.rating) || 5)) };
  reviews.push(review);
  writeDB("reviews", reviews);
  res.json({ success: true, review });
});
app.put("/api/reviews/:id", requireAdmin, (req, res) => {
  const reviews = readDB("reviews");
  const index = reviews.findIndex(item => String(item.id) === String(req.params.id));
  if (index < 0) return res.status(404).json({ success: false, message: "الرأي غير موجود" });
  reviews[index] = { ...reviews[index], name: String(req.body.name).trim(), text: String(req.body.text).trim(), rating: Math.min(5, Math.max(1, Number(req.body.rating) || 5)) };
  writeDB("reviews", reviews);
  res.json({ success: true, review: reviews[index] });
});
app.delete("/api/reviews/:id", requireAdmin, (req, res) => {
  const reviews = readDB("reviews");
  const next = reviews.filter(item => String(item.id) !== String(req.params.id));
  if (next.length === reviews.length) return res.status(404).json({ success: false, message: "الرأي غير موجود" });
  writeDB("reviews", next);
  res.json({ success: true });
});

app.get("/", (_req, res) => res.sendFile(path.join(publicDir, "login.html")));
app.get("/login", (_req, res) => res.sendFile(path.join(publicDir, "login.html")));
app.get("/register", (_req, res) => res.sendFile(path.join(publicDir, "register.html")));
app.get("/admin", requireAdmin, (_req, res) => res.sendFile(path.join(publicDir, "admin.html")));
app.get("/admin.html", requireAdmin, (_req, res) => res.sendFile(path.join(publicDir, "admin.html")));
app.get("/home", requireAuth, (_req, res) => res.sendFile(path.join(publicDir, "index.html")));

app.listen(PORT, () => console.log(`BurgerCraft server running: http://localhost:${PORT}`));
