const fs = require("fs/promises");
const path = require("path");
const express = require("express");
const dotenv = require("dotenv");
const { Telegraf, Markup } = require("telegraf");

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const BOT_TOKEN = process.env.BOT_TOKEN || "";

function normalizeWebAppUrl(rawValue, fallbackPort) {
  const value = String(rawValue || "").trim();
  if (!value) {
    return `http://localhost:${fallbackPort}`;
  }
  if (/^https?:https?:\/\//i.test(value)) {
    return value.replace(/^https?:/i, "");
  }
  return value;
}

const PUBLIC_WEBAPP_URL = normalizeWebAppUrl(process.env.PUBLIC_WEBAPP_URL, PORT);
const ADMIN_IDS = (process.env.ADMIN_IDS || "")
  .split(",")
  .map((item) => Number(item.trim()))
  .filter((item) => Number.isFinite(item) && item > 0);

const DATA_DIR = path.resolve(__dirname, "..", "data");
const PRODUCTS_FILE = path.join(DATA_DIR, "products.json");
const ORDERS_FILE = path.join(DATA_DIR, "orders.json");
const SETTINGS_FILE = path.join(DATA_DIR, "settings.json");
const pendingImageBinding = new Map();

const defaultSettings = {
  supportLink: "https://t.me/AK_TTR2",
  supportTitle: "@AK_TTR2",
  reviewsLink: "https://t.me/turboreview21",
  reviewsTitle: "t.me/turboreview21",
  pickupAddress: "Цивильская 3",
  pickupHours: "10:00-24:00",
  transferPaymentText: "Переводом: 89373783378 (Сбер)",
  cashPaymentText: "Наличкой"
};

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.resolve(__dirname, "..", "public")));

function isHttpsUrl(value) {
  return /^https:\/\//i.test(String(value || ""));
}

function isAdminId(value) {
  const id = Number(value);
  return Number.isFinite(id) && ADMIN_IDS.includes(id);
}

function adminOnly(req, res, next) {
  const tgUserId = Number(req.get("x-telegram-user-id"));
  if (!isAdminId(tgUserId)) {
    res.status(403).json({ error: "Недостаточно прав" });
    return;
  }
  next();
}

async function ensureJsonFile(filePath, fallback) {
  try {
    await fs.access(filePath);
  } catch {
    await fs.writeFile(filePath, JSON.stringify(fallback, null, 2), "utf8");
  }
}

async function readJsonFile(filePath, fallback) {
  await ensureJsonFile(filePath, fallback);
  const raw = await fs.readFile(filePath, "utf8");
  return JSON.parse(raw);
}

async function writeJsonFile(filePath, data) {
  await fs.writeFile(filePath, JSON.stringify(data, null, 2), "utf8");
}

async function readProducts() {
  return readJsonFile(PRODUCTS_FILE, []);
}

async function writeProducts(products) {
  await writeJsonFile(PRODUCTS_FILE, products);
}

async function readOrders() {
  return readJsonFile(ORDERS_FILE, []);
}

async function writeOrders(orders) {
  await writeJsonFile(ORDERS_FILE, orders);
}

async function readSettings() {
  const file = await readJsonFile(SETTINGS_FILE, defaultSettings);
  return { ...defaultSettings, ...file };
}

async function writeSettings(settings) {
  await writeJsonFile(SETTINGS_FILE, settings);
}

function sanitizeProductPayload(payload) {
  return {
    id: String(payload?.id || "").trim(),
    brand: String(payload?.brand || "").trim(),
    name: String(payload?.name || "").trim(),
    price: Math.max(0, Number(payload?.price || 0)),
    imageUrl: String(payload?.imageUrl || "").trim()
  };
}

function sanitizeOrderPayload(payload) {
  const items = Array.isArray(payload.items)
    ? payload.items
        .map((item) => ({
          productId: String(item?.productId || "").trim(),
          productName: String(item?.productName || "").trim(),
          qty: Math.max(1, Number(item?.qty || 1)),
          price: Math.max(0, Number(item?.price || 0))
        }))
        .filter((item) => item.productId && item.productName)
    : [];

  const fallbackProductId = String(payload.productId || "").trim();
  const fallbackProductName = String(payload.productName || "").trim();
  if (items.length === 0 && fallbackProductId && fallbackProductName) {
    items.push({ productId: fallbackProductId, productName: fallbackProductName, qty: 1, price: 0 });
  }

  const totalPrice = items.reduce((sum, item) => sum + item.qty * item.price, 0);

  return {
    id: `ord_${Date.now()}_${Math.floor(Math.random() * 100000)}`,
    items,
    buyerTgId: Number(payload.buyerTgId || 0) || 0,
    buyerUsername: String(payload.buyerUsername || "").trim(),
    fullName: String(payload.fullName || "").trim(),
    phone: String(payload.phone || "").trim(),
    comment: String(payload.comment || "").trim(),
    payment: String(payload.payment || "").trim(),
    shipping: String(payload.shipping || "").trim(),
    totalPrice,
    status: "active",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

app.get("/api/products", async (_req, res) => {
  try {
    const products = await readProducts();
    res.json(products);
  } catch {
    res.status(500).json({ error: "Не удалось загрузить товары" });
  }
});

app.get("/api/settings", async (_req, res) => {
  try {
    const settings = await readSettings();
    res.json(settings);
  } catch {
    res.status(500).json({ error: "Не удалось загрузить настройки" });
  }
});

app.get("/api/me", (req, res) => {
  const tgUserId = Number(req.get("x-telegram-user-id"));
  res.json({ isAdmin: isAdminId(tgUserId), adminIdsConfigured: ADMIN_IDS.length > 0 });
});

app.post("/api/orders", async (req, res) => {
  const order = sanitizeOrderPayload(req.body || {});
  if (!order.items.length || !order.fullName || !order.phone) {
    res.status(400).json({ error: "Заполните обязательные поля" });
    return;
  }
  if (order.shipping !== "pickup") {
    res.status(400).json({ error: "Доставка временно недоступна" });
    return;
  }
  if (!["transfer", "cash"].includes(order.payment)) {
    res.status(400).json({ error: "Выберите способ оплаты" });
    return;
  }

  try {
    const orders = await readOrders();
    orders.unshift(order);
    await writeOrders(orders);
    res.json({ ok: true, orderId: order.id });
  } catch {
    res.status(500).json({ error: "Не удалось сохранить заявку" });
  }
});

app.get("/api/admin/orders", adminOnly, async (req, res) => {
  try {
    const orders = await readOrders();
    const type = String(req.query.type || "active");
    if (type === "history") {
      res.json(orders.filter((item) => item.status !== "active"));
      return;
    }
    res.json(orders.filter((item) => item.status === "active"));
  } catch {
    res.status(500).json({ error: "Не удалось загрузить заявки" });
  }
});

app.patch("/api/admin/orders/:id/status", adminOnly, async (req, res) => {
  const status = String(req.body?.status || "").trim();
  if (!["completed", "cancelled"].includes(status)) {
    res.status(400).json({ error: "Некорректный статус" });
    return;
  }
  try {
    const orders = await readOrders();
    const target = orders.find((item) => item.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: "Заявка не найдена" });
      return;
    }
    target.status = status;
    target.updatedAt = new Date().toISOString();
    await writeOrders(orders);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: "Не удалось обновить заявку" });
  }
});

app.get("/api/admin/products", adminOnly, async (_req, res) => {
  try {
    res.json(await readProducts());
  } catch {
    res.status(500).json({ error: "Не удалось загрузить товары" });
  }
});

app.post("/api/admin/products", adminOnly, async (req, res) => {
  const product = sanitizeProductPayload(req.body);
  if (!product.id || !product.brand || !product.name) {
    res.status(400).json({ error: "id, brand, name обязательны" });
    return;
  }
  try {
    const products = await readProducts();
    if (products.some((item) => item.id === product.id)) {
      res.status(400).json({ error: "Товар с таким id уже существует" });
      return;
    }
    products.push(product);
    await writeProducts(products);
    res.json({ ok: true, product });
  } catch {
    res.status(500).json({ error: "Не удалось добавить товар" });
  }
});

app.put("/api/admin/products/:id", adminOnly, async (req, res) => {
  const payload = sanitizeProductPayload(req.body);
  try {
    const products = await readProducts();
    const target = products.find((item) => item.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: "Товар не найден" });
      return;
    }
    target.brand = payload.brand || target.brand;
    target.name = payload.name || target.name;
    target.price = Number.isFinite(payload.price) ? payload.price : target.price;
    target.imageUrl = payload.imageUrl || target.imageUrl;
    await writeProducts(products);
    res.json({ ok: true, product: target });
  } catch {
    res.status(500).json({ error: "Не удалось обновить товар" });
  }
});

app.delete("/api/admin/products/:id", adminOnly, async (req, res) => {
  try {
    const products = await readProducts();
    const nextProducts = products.filter((item) => item.id !== req.params.id);
    if (nextProducts.length === products.length) {
      res.status(404).json({ error: "Товар не найден" });
      return;
    }
    await writeProducts(nextProducts);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: "Не удалось удалить товар" });
  }
});

app.get("/api/admin/settings", adminOnly, async (_req, res) => {
  try {
    res.json(await readSettings());
  } catch {
    res.status(500).json({ error: "Не удалось загрузить настройки" });
  }
});

app.put("/api/admin/settings", adminOnly, async (req, res) => {
  const current = await readSettings();
  const next = {
    ...current,
    supportLink: String(req.body?.supportLink || current.supportLink).trim(),
    supportTitle: String(req.body?.supportTitle || current.supportTitle).trim(),
    reviewsLink: String(req.body?.reviewsLink || current.reviewsLink).trim(),
    reviewsTitle: String(req.body?.reviewsTitle || current.reviewsTitle).trim(),
    pickupAddress: String(req.body?.pickupAddress || current.pickupAddress).trim(),
    pickupHours: String(req.body?.pickupHours || current.pickupHours).trim(),
    transferPaymentText: String(req.body?.transferPaymentText || current.transferPaymentText).trim(),
    cashPaymentText: String(req.body?.cashPaymentText || current.cashPaymentText).trim()
  };
  await writeSettings(next);
  res.json({ ok: true, settings: next });
});

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

if (BOT_TOKEN) {
  const bot = new Telegraf(BOT_TOKEN);
  const webAppReady = isHttpsUrl(PUBLIC_WEBAPP_URL);

  bot.catch((error) => {
    console.error("Bot handler error:", error.message);
  });

  function isAdminUser(ctx) {
    return isAdminId(ctx.from?.id);
  }

  bot.start(async (ctx) => {
    if (!webAppReady) {
      await ctx.reply(
        [
          "Mini App пока не подключен.",
          "Telegram принимает Web App кнопку только с HTTPS-ссылкой.",
          "Укажи PUBLIC_WEBAPP_URL=https://... и перезапусти контейнер."
        ].join("\n")
      );
      return;
    }

    await ctx.reply(
      "Открыть магазин:",
      Markup.inlineKeyboard([
        Markup.button.webApp("Открыть Mini App", PUBLIC_WEBAPP_URL)
      ])
    );
  });

  bot.command("help", (ctx) => {
    ctx.reply(
      [
        "Команды:",
        "/start - открыть Mini App",
        "/bindimage <productId> - привязать фото к товару (для админа)",
        "/products - список id товаров"
      ].join("\n")
    );
  });

  bot.command("products", async (ctx) => {
    if (!isAdminUser(ctx)) {
      ctx.reply("Недостаточно прав");
      return;
    }
    const products = await readProducts();
    const list = products.map((p) => `${p.id} -> ${p.brand} ${p.name}`).join("\n");
    ctx.reply(`Товары:\n${list}`);
  });

  bot.command("bindimage", async (ctx) => {
    if (!isAdminUser(ctx)) {
      ctx.reply("Недостаточно прав");
      return;
    }
    const text = ctx.message?.text || "";
    const [, productId] = text.split(" ");
    if (!productId) {
      ctx.reply("Использование: /bindimage <productId>");
      return;
    }
    const products = await readProducts();
    if (!products.some((item) => item.id === productId.trim())) {
      ctx.reply("Товар с таким id не найден. Используй /products");
      return;
    }
    pendingImageBinding.set(ctx.chat.id, productId.trim());
    ctx.reply("Теперь отправь одно фото следующим сообщением.");
  });

  bot.on("photo", async (ctx) => {
    if (!isAdminUser(ctx)) {
      return;
    }
    const productId = pendingImageBinding.get(ctx.chat.id);
    if (!productId) {
      return;
    }
    try {
      const photos = ctx.message.photo || [];
      const best = photos[photos.length - 1];
      if (!best) {
        ctx.reply("Фото не найдено, попробуй еще раз.");
        return;
      }
      const fileLink = await ctx.telegram.getFileLink(best.file_id);
      const products = await readProducts();
      const target = products.find((item) => item.id === productId);
      if (!target) {
        pendingImageBinding.delete(ctx.chat.id);
        ctx.reply("Товар больше не найден.");
        return;
      }
      target.imageUrl = fileLink.toString();
      await writeProducts(products);
      pendingImageBinding.delete(ctx.chat.id);
      ctx.reply(`Фото обновлено для товара ${target.brand} ${target.name}`);
    } catch {
      pendingImageBinding.delete(ctx.chat.id);
      ctx.reply("Ошибка при обновлении фото.");
    }
  });

  bot.launch().then(() => {
    console.log("Telegram bot started");
  }).catch((error) => {
    console.error("Telegram bot launch error:", error.message);
  });

  process.once("SIGINT", () => bot.stop("SIGINT"));
  process.once("SIGTERM", () => bot.stop("SIGTERM"));
}

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`Mini App URL: ${PUBLIC_WEBAPP_URL}`);
});
