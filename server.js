const express = require("express");
const path = require("path");
const fs = require("fs");
const multer = require("multer");
const session = require("express-session");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;

app.disable("x-powered-by");
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false
}));
app.use(express.json({ limit: "1mb"}));
app.use(session({
  name: "burgercraft.sid",
  secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex"),
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "strict",
    secure: false,
    maxAge: 8 * 60 * 60 * 1000
  }
}));

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "محاولات كثيرة، حاول مرة أخرى لاحقًا" }
});

function requireAuth(req, res, next) {
  if (!req.session || !req.session.user) {
    return res.status(401).json({ success: false, message: "يجب تسجيل الدخول أولًا" });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.session || !req.session.user || req.session.user.role !== "admin") {
    return res.status(403).json({ success: false, message: "هذه الصفحة للأدمن فقط" });
  }
  next();
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || typeof stored !== "string") return false;
  if (!stored.startsWith("scrypt$")) {
    const supplied = Buffer.from(password);
    const expected = Buffer.from(stored);
    if (supplied.length !== expected.length) return false;
    return crypto.timingSafeEqual(supplied, expected);
  }
  const parts = stored.split("$");
  if (parts.length !== 3) return false;
  const supplied = crypto.scryptSync(password, parts[1], 64);
  const expected = Buffer.from(parts[2], "hex");
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}

app.use((req, res, next) => {
  if (["/admin", "/admin.html"].includes(req.path)) {
    if (!req.session.user || req.session.user.role !== "admin") {
      return res.redirect("/login");
    }
  }
  if (["/index.html", "/home"].includes(req.path) && !req.session.user) {
    return res.redirect("/login");
  }
  next();
});

app.use(express.static(path.join(__dirname, "public")));

const uploadsDir = path.join(__dirname, "public", "uploads");
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9.-]/g, "_");
    cb(null, `${Date.now()}-${safeName}`);
  }
});

const uploadImage = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith("image/")) cb(null, true);
    else cb(new Error("يجب رفع ملف صورة"));
  }
});

const uploadPdf = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype === "application/pdf") cb(null, true);
    else cb(new Error("يجب رفع ملف PDF"));
  }
});

// ?????? ????? JSON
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

// ????? ??????? ?? ?? ??????
for (const key in dbPaths) {
  if (!fs.existsSync(dbPaths[key])) {
    fs.writeFileSync(dbPaths[key], JSON.stringify([]));
  }
}

// ????? ??????? ????????
const readDB = (key) => {
  try {
    const data = fs.readFileSync(dbPaths[key], "utf8");
    return JSON.parse(data);
  } catch (err) {
    return [];
  }
};

const writeDB = (key, data) => {
  try {
    fs.writeFileSync(dbPaths[key], JSON.stringify(data, null, 2));
    return true;
  } catch (err) {
    console.error(`Error writing ${key}:`, err);
    return false;
  }
};

// ================= API Endpoints =================

// 1. ????? ??????
app.post("/api/login", loginLimiter, (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ success: false, message: "????? ????? ?????? ?????????? ????? ??????" });
    }

    if (email === "admin@kazamix.com" && password === "admin123") {
      req.session.regenerate(err => {
        if (err) return res.status(500).json({ success: false, message: "تعذر بدء الجلسة" });
        req.session.user = { role: "admin", name: "مدير المطعم", email };
        return res.json({ success: true, role: "admin", name: "مدير المطعم", email });
      });
      return;
    }

    const users = readDB("users");
    const user = users.find(u => u.email.toLowerCase() === String(email).trim().toLowerCase());

    if (user && verifyPassword(password, user.password)) {
      if (!String(user.password).startsWith("scrypt$")) {
        user.password = hashPassword(password);
        writeDB("users", users);
      }
      req.session.regenerate(err => {
        if (err) return res.status(500).json({ success: false, message: "تعذر بدء الجلسة" });
        req.session.user = { id: user.id, role: user.role || "client", name: user.name, email: user.email };
        return res.json({ success: true, role: user.role || "client", name: user.name, email: user.email });
      });
      return;
    }

    res.status(401).json({ success: false, message: "?????? ?????????? ?? ???? ?????? ??? ?????" });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ success: false, message: "??? ??? ?? ???????" });
  }
});

// 2. ????? ???? ????
app.post("/api/register", (req, res) => {
  try {
    const { name, email, password } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ success: false, message: "????? ????? ???? ????????" });
    }
    if (String(password).length < 8) {
      return res.status(400).json({ success: false, message: "كلمة المرور يجب أن تكون 8 أحرف على الأقل" });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email))) {
      return res.status(400).json({ success: false, message: "البريد الإلكتروني غير صالح" });
    }

    const users = readDB("users");

    if (users.some(u => u.email.toLowerCase() === email.toLowerCase())) {
      return res.status(400).json({ success: false, message: "?????? ?????????? ?????? ??????" });
    }

    const newUser = {
      id: Date.now(),
      name: name.trim(),
      email: email.toLowerCase().trim(),
      password: hashPassword(password),
      role: "client",
      createdAt: new Date().toISOString()
    };

    users.push(newUser);
    writeDB("users", users);

    res.json({ success: true, message: "?? ????? ?????? ?????" });
  } catch (err) {
    console.error("Register error:", err);
    res.status(500).json({ success: false, message: "??? ??? ?? ???????" });
  }
});

app.get("/api/session", (req, res) => {
  res.json({ authenticated: !!req.session.user, user: req.session.user || null });
});

app.post("/api/logout", (req, res) => {
  req.session.destroy(() => {
    res.clearCookie("burgercraft.sid");
    res.json({ success: true });
  });
});

app.get("/api/users", requireAdmin, (req, res) => {
  const users = readDB("users").map(({ password, ...safeUser }) => safeUser);
  res.json(users);
});

app.put("/api/users/:id", requireAdmin, (req, res) => {
  const { role } = req.body;
  if (!["client", "admin"].includes(role)) {
    return res.status(400).json({ success: false, message: "دور الحساب غير صالح" });
  }

  const users = readDB("users");
  const index = users.findIndex(user => String(user.id) === String(req.params.id));
  if (index === -1) {
    return res.status(404).json({ success: false, message: "الحساب غير موجود" });
  }

  users[index].role = role;
  writeDB("users", users);
  res.json({ success: true, user: { ...users[index], password: undefined } });
});

// 3. ??? ??????
app.get("/api/menu", (req, res) => {
  try {
    const menu = readDB("menu");
    res.json(menu);
  } catch (err) {
    console.error("Get menu error:", err);
    res.status(500).json({ success: false, message: "??? ??? ?? ???????" });
  }
});

// 4. ????? ???? ??????
app.post("/api/menu", requireAdmin, (req, res) => {
  try {
    const { name, price, img, desc } = req.body;

    if (!name || !price || !img || !desc) {
      return res.status(400).json({ success: false, message: "????? ????? ???? ?????? ?????" });
    }

    const newItem = {
      id: Date.now(),
      name: name.trim(),
      price: Number(price),
      img: img.trim(),
      desc: desc.trim()
    };

    const menu = readDB("menu");
    menu.push(newItem);
    writeDB("menu", menu);

    res.json({ success: true, message: "??? ????? ?????? ?????", item: newItem });
  } catch (err) {
    console.error("Add menu error:", err);
    res.status(500).json({ success: false, message: "??? ??? ?? ???????" });
  }
});

app.post("/api/menu/upload", requireAdmin, uploadImage.single("image"), (req, res) => {
  try {
    const { name, price, desc, badge } = req.body;
    if (!name || !price || !desc || !req.file) {
      return res.status(400).json({ success: false, message: "أدخل كل بيانات الصنف واختر صورة" });
    }

    const newItem = {
      id: Date.now(),
      name: name.trim(),
      price: Number(price),
      img: `/uploads/${req.file.filename}`,
      desc: desc.trim(),
      badge: badge ? badge.trim() : ""
    };

    const menu = readDB("menu");
    menu.push(newItem);
    writeDB("menu", menu);
    res.json({ success: true, message: "تمت إضافة الصنف بالصورة بنجاح", item: newItem });
  } catch (err) {
    console.error("Upload menu error:", err);
    res.status(500).json({ success: false, message: "تعذر رفع الصورة" });
  }
});

app.put("/api/menu/:id", requireAdmin, (req, res) => {
  const menu = readDB("menu");
  const index = menu.findIndex(item => String(item.id) === String(req.params.id));
  if (index === -1) return res.status(404).json({ success: false, message: "الصنف غير موجود" });

  const { name, price, desc, img, badge } = req.body;
  if (!name || !price || !desc) return res.status(400).json({ success: false, message: "أكمل بيانات الصنف" });

  menu[index] = {
    ...menu[index],
    name: String(name).trim(),
    price: Number(price),
    desc: String(desc).trim(),
    img: String(img || menu[index].img).trim(),
    badge: String(badge || "").trim()
  };
  writeDB("menu", menu);
  res.json({ success: true, item: menu[index] });
});

// 5. ??? ???? ?? ??????
app.delete("/api/menu/:id", requireAdmin, (req, res) => {
  try {
    let menu = readDB("menu");
    const initialLength = menu.length;
    menu = menu.filter(item => item.id != req.params.id);

    if (menu.length === initialLength) {
      return res.status(404).json({ success: false, message: "?????? ??? ?????" });
    }

    writeDB("menu", menu);
    res.json({ success: true, message: "?? ??? ??????" });
  } catch (err) {
    console.error("Delete menu error:", err);
    res.status(500).json({ success: false, message: "??? ??? ?? ???????" });
  }
});

// 6. ??? ??????
app.get("/api/offers", (req, res) => {
  try {
    const offers = readDB("offers");
    res.json(offers);
  } catch (err) {
    console.error("Get offers error:", err);
    res.status(500).json({ success: false, message: "??? ??? ?? ???????" });
  }
});

// 7. ????? ???
app.post("/api/offers", requireAdmin, (req, res) => {
  try {
    const { name, price, img, desc } = req.body;

    if (!name || !price || !img || !desc) {
      return res.status(400).json({ success: false, message: "????? ????? ???? ?????? ?????" });
    }

    const newOffer = {
      id: Date.now(),
      name: name.trim(),
      price: Number(price),
      img: img.trim(),
      desc: desc.trim()
    };

    const offers = readDB("offers");
    offers.push(newOffer);
    writeDB("offers", offers);

    res.json({ success: true, message: "??? ????? ????? ?????", offer: newOffer });
  } catch (err) {
    console.error("Add offer error:", err);
    res.status(500).json({ success: false, message: "??? ??? ?? ???????" });
  }
});

app.post("/api/offers/upload", requireAdmin, uploadImage.single("image"), (req, res) => {
  try {
    const { name, price, desc, badge } = req.body;
    if (!name || !price || !desc || !req.file) {
      return res.status(400).json({ success: false, message: "أدخل كل بيانات العرض واختر صورة" });
    }

    const newOffer = {
      id: Date.now(),
      name: name.trim(),
      price: Number(price),
      img: `/uploads/${req.file.filename}`,
      desc: desc.trim(),
      badge: badge ? badge.trim() : ""
    };

    const offers = readDB("offers");
    offers.push(newOffer);
    writeDB("offers", offers);
    res.json({ success: true, message: "تمت إضافة العرض بالصورة بنجاح", offer: newOffer });
  } catch (err) {
    console.error("Upload offer error:", err);
    res.status(500).json({ success: false, message: "تعذر رفع الصورة" });
  }
});

app.put("/api/offers/:id", requireAdmin, (req, res) => {
  const offers = readDB("offers");
  const index = offers.findIndex(item => String(item.id) === String(req.params.id));
  if (index === -1) return res.status(404).json({ success: false, message: "العرض غير موجود" });

  const { name, price, desc, img, badge } = req.body;
  if (!name || !price || !desc) return res.status(400).json({ success: false, message: "أكمل بيانات العرض" });

  offers[index] = {
    ...offers[index],
    name: String(name).trim(),
    price: Number(price),
    desc: String(desc).trim(),
    img: String(img || offers[index].img).trim(),
    badge: String(badge || "").trim()
  };
  writeDB("offers", offers);
  res.json({ success: true, offer: offers[index] });
});

// 8. ??? ???
app.delete("/api/offers/:id", requireAdmin, (req, res) => {
  try {
    let offers = readDB("offers");
    const initialLength = offers.length;
    offers = offers.filter(offer => offer.id != req.params.id);

    if (offers.length === initialLength) {
      return res.status(404).json({ success: false, message: "????? ??? ?????" });
    }

    writeDB("offers", offers);
    res.json({ success: true, message: "?? ??? ?????" });
  } catch (err) {
    console.error("Delete offer error:", err);
    res.status(500).json({ success: false, message: "??? ??? ?? ???????" });
  }
});

// 9. ????? ????? ????
app.post("/api/orders", requireAuth, (req, res) => {
  try {
    const { name, phone, address, items, total } = req.body;

    if (!name || !phone || !address) {
      return res.status(400).json({ success: false, message: "????? ????? ?????? ??????? ?????" });
    }

    if (!items || items.length === 0) {
      return res.status(400).json({ success: false, message: "????? ?????" });
    }

    const newOrder = {
      id: "BC-" + Math.floor(Math.random() * 90000 + 10000),
      name: name.trim(),
      phone: phone.trim(),
      address: address.trim(),
      items: items,
      total: Number(total) || items.reduce((sum, item) => sum + Number(item.price || 0), 0),
      status: "??? ???????",
      date: new Date().toLocaleString("ar-EG"),
      createdAt: new Date().toISOString()
    };

    const orders = readDB("orders");
    orders.push(newOrder);
    writeDB("orders", orders);

    res.json({ success: true, orderId: newOrder.id, message: "?? ????? ????? ?????" });
  } catch (err) {
    console.error("Create order error:", err);
    res.status(500).json({ success: false, message: "??? ??? ?? ???????" });
  }
});

// 10. ??? ?????????
app.get("/api/orders", requireAuth, (req, res) => {
  try {
    const orders = readDB("orders");
    res.json(orders);
  } catch (err) {
    console.error("Get orders error:", err);
    res.status(500).json({ success: false, message: "??? ??? ?? ???????" });
  }
});

// 11. ??? ????? ??? ID
app.get("/api/orders/:id", requireAuth, (req, res) => {
  try {
    const orders = readDB("orders");
    const order = orders.find(o => o.id == req.params.id);

    if (!order) {
      return res.status(404).json({ success: false, message: "????? ??? ?????" });
    }

    res.json(order);
  } catch (err) {
    console.error("Get order error:", err);
    res.status(500).json({ success: false, message: "??? ??? ?? ???????" });
  }
});

// 12. ????? ???? ?????
app.put("/api/orders/:id", requireAdmin, (req, res) => {
  try {
    const { status } = req.body;

    if (!status) {
      return res.status(400).json({ success: false, message: "???? ????? ???? ?????" });
    }

    const orders = readDB("orders");
    const orderIndex = orders.findIndex(o => o.id == req.params.id);

    if (orderIndex === -1) {
      return res.status(404).json({ success: false, message: "????? ??? ?????" });
    }

    orders[orderIndex].status = status;
    orders[orderIndex].updatedAt = new Date().toISOString();
    writeDB("orders", orders);

    res.json({ success: true, message: "?? ????? ???? ????? ?????", order: orders[orderIndex] });
  } catch (err) {
    console.error("Update order error:", err);
    res.status(500).json({ success: false, message: "??? ??? ?? ???????" });
  }
});

// 13. ??? ?????
app.delete("/api/orders/:id", requireAdmin, (req, res) => {
  try {
    let orders = readDB("orders");
    const initialLength = orders.length;
    orders = orders.filter(o => o.id != req.params.id);

    if (orders.length === initialLength) {
      return res.status(404).json({ success: false, message: "????? ??? ?????" });
    }

    writeDB("orders", orders);
    res.json({ success: true, message: "?? ??? ?????" });
  } catch (err) {
    console.error("Delete order error:", err);
    res.status(500).json({ success: false, message: "??? ??? ?? ???????" });
  }
});

app.get("/api/menu-pdf", (req, res) => {
  const pdfFiles = readDB("menuPdf");
  res.json(pdfFiles.length ? pdfFiles[pdfFiles.length - 1] : null);
});

app.post("/api/menu-pdf/upload", requireAdmin, uploadPdf.single("pdf"), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ success: false, message: "اختر ملف PDF" });
  }

  const pdfFile = {
    id: Date.now(),
    name: req.file.originalname,
    url: `/uploads/${req.file.filename}`
  };

  writeDB("menuPdf", [pdfFile]);
  res.json({ success: true, message: "تم رفع ملف المنيو بنجاح", pdf: pdfFile });
});

app.get("/api/card-badges", (req, res) => {
  const stored = readDB("cardBadges");
  res.json(Array.isArray(stored) ? (stored[0] || {}) : (stored || {}));
});

app.put("/api/card-badges", requireAdmin, (req, res) => {
  const { menu, offer } = req.body;
  writeDB("cardBadges", [{ menu: String(menu || ""), offer: String(offer || "") }]);
  res.json({ success: true, message: "تم تحديث شارات الكاردات" });
});

app.get("/api/page-content", (req, res) => {
  res.json(readDB("pageContent"));
});

app.put("/api/page-content", requireAdmin, (req, res) => {
  writeDB("pageContent", req.body);
  res.json({ success: true, content: req.body });
});

app.get("/api/reviews", (req, res) => {
  res.json(readDB("reviews"));
});

app.post("/api/reviews", requireAdmin, (req, res) => {
  const { name, text, rating } = req.body;
  if (!name || !text) return res.status(400).json({ success: false, message: "أكمل بيانات الرأي" });
  const reviews = readDB("reviews");
  const review = { id: Date.now(), name: String(name).trim(), text: String(text).trim(), rating: Math.min(5, Math.max(1, Number(rating) || 5)) };
  reviews.push(review);
  writeDB("reviews", reviews);
  res.json({ success: true, review });
});

app.put("/api/reviews/:id", requireAdmin, (req, res) => {
  const reviews = readDB("reviews");
  const index = reviews.findIndex(review => String(review.id) === String(req.params.id));
  if (index === -1) return res.status(404).json({ success: false, message: "الرأي غير موجود" });
  const { name, text, rating } = req.body;
  reviews[index] = { ...reviews[index], name: String(name).trim(), text: String(text).trim(), rating: Math.min(5, Math.max(1, Number(rating) || 5)) };
  writeDB("reviews", reviews);
  res.json({ success: true, review: reviews[index] });
});

app.delete("/api/reviews/:id", requireAdmin, (req, res) => {
  const reviews = readDB("reviews");
  const next = reviews.filter(review => String(review.id) !== String(req.params.id));
  if (next.length === reviews.length) return res.status(404).json({ success: false, message: "الرأي غير موجود" });
  writeDB("reviews", next);
  res.json({ success: true });
});

// ????? ???????
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "login.html"));
});

app.get("/login", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "login.html"));
});

app.get("/register", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "register.html"));
});

app.get("/admin", requireAdmin, (req, res) => {
  res.sendFile(path.join(__dirname, "public", "admin.html"));
});

app.get("/home", requireAuth, (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`?? ??????? ???? ???: http://localhost:${PORT}`);
});
