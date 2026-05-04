const fs = require("fs/promises");
const path = require("path");
const crypto = require("crypto");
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
/** @type {Map<number, { step: string, data: Record<string, string | number> }>} */
const pendingAddProduct = new Map();

function clearAdminWizard(chatId) {
  pendingImageBinding.delete(chatId);
  pendingAddProduct.delete(chatId);
}

const ADD_STEPS = {
  ID: "id",
  BRAND: "brand",
  NAME: "name",
  PRICE: "price",
  PHOTO: "photo"
};

function isValidProductId(id) {
  return /^[a-z0-9][a-z0-9-]{0,63}$/i.test(id);
}

const defaultSettings = {
  supportLink: "https://t.me/AK_TTR2",
  supportTitle: "@AK_TTR2",
  reviewsLink: "https://t.me/turboreview21",
  reviewsTitle: "t.me/turboreview21",
  pickupAddress: "Цивильская 3",
  pickupHours: "10:00-24:00",
  transferPaymentText: "Переводом: 89373783378 (Сбер)",
  cashPaymentText: "Наличкой",
  promotions: []
};

/**
 * Проверка подписи Telegram WebApp initData (официальный алгоритм).
 * @returns {number|null} user id или null
 */
function verifyWebAppInitData(initData) {
  if (!BOT_TOKEN || !initData || typeof initData !== "string") {
    return null;
  }
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get("hash");
    if (!hash) {
      return null;
    }
    const pairs = [];
    for (const [key, value] of params.entries()) {
      if (key !== "hash") {
        pairs.push([key, value]);
      }
    }
    pairs.sort((a, b) => a[0].localeCompare(b[0]));
    const dataCheckString = pairs.map(([k, v]) => `${k}=${v}`).join("\n");
    const secretKey = crypto.createHmac("sha256", "WebAppData").update(BOT_TOKEN).digest();
    const calculated = crypto.createHmac("sha256", secretKey).update(dataCheckString).digest("hex");
    if (calculated !== hash) {
      return null;
    }
    const authDate = Number(params.get("auth_date"));
    if (Number.isFinite(authDate) && Date.now() / 1000 - authDate > 48 * 3600) {
      return null;
    }
    const userRaw = params.get("user");
    if (!userRaw) {
      return null;
    }
    const user = JSON.parse(userRaw);
    const id = Number(user.id);
    return Number.isFinite(id) ? id : null;
  } catch {
    return null;
  }
}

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
  const initData = req.get("x-telegram-init-data") || "";
  const verifiedId = verifyWebAppInitData(initData);
  if (!verifiedId) {
    res.status(401).json({
      error: "Нужна авторизация Telegram Mini App (открой магазин из бота, не из браузера)"
    });
    return;
  }
  if (!isAdminId(verifiedId)) {
    res.status(403).json({ error: "Недостаточно прав" });
    return;
  }
  req.telegramUserId = verifiedId;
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
  const initData = req.get("x-telegram-init-data") || "";
  const verifiedId = verifyWebAppInitData(initData);
  const isAdmin = verifiedId ? isAdminId(verifiedId) : false;
  res.json({ isAdmin, adminIdsConfigured: ADMIN_IDS.length > 0 });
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

app.put("/api/admin/products/:id", adminOnly, async (req, res) => {
  const body = req.body || {};
  try {
    const products = await readProducts();
    const target = products.find((item) => item.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: "Товар не найден" });
      return;
    }
    if (body.brand !== undefined) {
      target.brand = String(body.brand).trim() || target.brand;
    }
    if (body.name !== undefined) {
      target.name = String(body.name).trim() || target.name;
    }
    if (body.price !== undefined) {
      const p = Number(body.price);
      if (Number.isFinite(p) && p >= 0) {
        target.price = p;
      }
    }
    if (body.imageUrl !== undefined) {
      target.imageUrl = String(body.imageUrl).trim();
    }
    const newId = String(body.newId || "").trim();
    if (newId && newId !== target.id) {
      if (!isValidProductId(newId)) {
        res.status(400).json({ error: "Некорректный новый id" });
        return;
      }
      if (products.some((item) => item.id === newId)) {
        res.status(400).json({ error: "Такой id уже занят" });
        return;
      }
      target.id = newId;
    }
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

function sanitizePromotions(raw) {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .slice(0, 30)
    .map((item, index) => ({
      id: String(item?.id || `promo_${Date.now()}_${index}`).slice(0, 64),
      title: String(item?.title || "").slice(0, 120),
      text: String(item?.text || "").slice(0, 800),
      link: String(item?.link || "").trim().slice(0, 500),
      enabled: Boolean(item?.enabled)
    }))
    .filter((item) => item.title.trim() || item.text.trim());
}

app.put("/api/admin/settings", adminOnly, async (req, res) => {
  const current = await readSettings();
  const next = {
    ...current,
    supportLink: String(req.body?.supportLink ?? current.supportLink).trim(),
    supportTitle: String(req.body?.supportTitle ?? current.supportTitle).trim(),
    reviewsLink: String(req.body?.reviewsLink ?? current.reviewsLink).trim(),
    reviewsTitle: String(req.body?.reviewsTitle ?? current.reviewsTitle).trim(),
    pickupAddress: String(req.body?.pickupAddress ?? current.pickupAddress).trim(),
    pickupHours: String(req.body?.pickupHours ?? current.pickupHours).trim(),
    transferPaymentText: String(req.body?.transferPaymentText ?? current.transferPaymentText).trim(),
    cashPaymentText: String(req.body?.cashPaymentText ?? current.cashPaymentText).trim(),
    promotions: req.body?.promotions !== undefined ? sanitizePromotions(req.body.promotions) : current.promotions || []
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
        "/addproduct - создать новый товар по шагам + фото в чат (админ)",
        "/bindimage <productId> - сменить фото у существующего товара (админ)",
        "/products - список id товаров (админ)",
        "/cancel - отменить создание товара или привязку фото"
      ].join("\n")
    );
  });

  bot.command("cancel", (ctx) => {
    if (!isAdminUser(ctx)) {
      ctx.reply("Недостаточно прав");
      return;
    }
    if (!pendingAddProduct.has(ctx.chat.id) && !pendingImageBinding.has(ctx.chat.id)) {
      ctx.reply("Нечего отменять.");
      return;
    }
    clearAdminWizard(ctx.chat.id);
    ctx.reply("Ок, сбросил. Можно начать заново: /addproduct или /bindimage.");
  });

  bot.command("addproduct", async (ctx) => {
    if (!isAdminUser(ctx)) {
      ctx.reply("Недостаточно прав");
      return;
    }
    pendingImageBinding.delete(ctx.chat.id);
    pendingAddProduct.set(ctx.chat.id, { step: ADD_STEPS.ID, data: {} });
    await ctx.reply(
      [
        "Создание нового товара.",
        "Шаг 1 из 5: пришли **id** товара (латиница, цифры, дефисы), например: `my-brand-flavor`",
        "Отмена: /cancel"
      ].join("\n"),
      { parse_mode: "Markdown" }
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
    pendingAddProduct.delete(ctx.chat.id);
    ctx.reply("Теперь отправь одно фото следующим сообщением.");
  });

  bot.on("text", async (ctx, next) => {
    if (!isAdminUser(ctx)) {
      return next();
    }
    const text = String(ctx.message?.text || "").trim();
    if (text.startsWith("/")) {
      return next();
    }
    const wizard = pendingAddProduct.get(ctx.chat.id);
    if (!wizard) {
      return next();
    }

    try {
      if (wizard.step === ADD_STEPS.ID) {
        const id = text.replace(/\s+/g, "");
        if (!isValidProductId(id)) {
          await ctx.reply("Некорректный id. Допустимы латиница, цифры и дефис, например: duall-new-ice");
          return;
        }
        const products = await readProducts();
        if (products.some((p) => p.id === id)) {
          await ctx.reply("Такой id уже есть. Придумай другой или используй /bindimage для фото.");
          return;
        }
        wizard.data.id = id;
        wizard.step = ADD_STEPS.BRAND;
        await ctx.reply("Шаг 2: пришли **бренд** товара (одной строкой).", { parse_mode: "Markdown" });
        return;
      }
      if (wizard.step === ADD_STEPS.BRAND) {
        if (!text) {
          await ctx.reply("Бренд не может быть пустым.");
          return;
        }
        wizard.data.brand = text;
        wizard.step = ADD_STEPS.NAME;
        await ctx.reply("Шаг 3: пришли **название** (вкус / полное имя).", { parse_mode: "Markdown" });
        return;
      }
      if (wizard.step === ADD_STEPS.NAME) {
        if (!text) {
          await ctx.reply("Название не может быть пустым.");
          return;
        }
        wizard.data.name = text;
        wizard.step = ADD_STEPS.PRICE;
        await ctx.reply("Шаг 4: пришли **цену** числом (например: 450).", { parse_mode: "Markdown" });
        return;
      }
      if (wizard.step === ADD_STEPS.PRICE) {
        const price = Number(text.replace(",", "."));
        if (!Number.isFinite(price) || price < 0) {
          await ctx.reply("Нужно положительное число, например 450");
          return;
        }
        wizard.data.price = price;
        wizard.step = ADD_STEPS.PHOTO;
        await ctx.reply(
          [
            "Шаг 5: отправь **одно фото** товара следующим сообщением.",
            "Или напиши **пропустить** — товар создастся без картинки, потом можно: /bindimage <id>",
            "Отмена: /cancel"
          ].join("\n"),
          { parse_mode: "Markdown" }
        );
        return;
      }
      if (wizard.step === ADD_STEPS.PHOTO) {
        const lower = text.toLowerCase();
        if (lower === "пропустить" || lower === "skip") {
          await finalizeNewProduct(ctx, "");
          return;
        }
        await ctx.reply("Сейчас жду **фото** или напиши **пропустить**.", { parse_mode: "Markdown" });
        return;
      }
    } catch (err) {
      console.error("addproduct wizard:", err.message);
      await ctx.reply("Ошибка, попробуй /addproduct снова.");
      clearAdminWizard(ctx.chat.id);
    }
    return next();
  });

  async function finalizeNewProduct(ctx, imageUrl) {
    const wizard = pendingAddProduct.get(ctx.chat.id);
    if (!wizard || wizard.step !== ADD_STEPS.PHOTO) {
      return;
    }
    const { id, brand, name, price } = wizard.data;
    if (!id || !brand || !name || price === undefined) {
      pendingAddProduct.delete(ctx.chat.id);
      await ctx.reply("Данные потерялись. Начни снова: /addproduct");
      return;
    }
    const products = await readProducts();
    if (products.some((p) => p.id === id)) {
      pendingAddProduct.delete(ctx.chat.id);
      await ctx.reply("Такой id уже появился. /addproduct заново.");
      return;
    }
    products.push({
      id: String(id),
      brand: String(brand),
      name: String(name),
      price: Number(price),
      imageUrl: imageUrl || ""
    });
    await writeProducts(products);
    pendingAddProduct.delete(ctx.chat.id);
    await ctx.reply(`Готово: ${brand} ${name} (${price} ₽). id: \`${id}\``, { parse_mode: "Markdown" });
  }

  bot.on("photo", async (ctx) => {
    if (!isAdminUser(ctx)) {
      return;
    }
    const wizard = pendingAddProduct.get(ctx.chat.id);
    if (wizard?.step === ADD_STEPS.PHOTO) {
      try {
        const photos = ctx.message.photo || [];
        const best = photos[photos.length - 1];
        if (!best) {
          ctx.reply("Фото не найдено, попробуй еще раз.");
          return;
        }
        const fileLink = await ctx.telegram.getFileLink(best.file_id);
        await finalizeNewProduct(ctx, fileLink.toString());
      } catch {
        pendingAddProduct.delete(ctx.chat.id);
        ctx.reply("Ошибка при сохранении товара.");
      }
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
