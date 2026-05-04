const productsNode = document.getElementById("products");
const cartItemsNode = document.getElementById("cartItems");
const cartCountNode = document.getElementById("cartCount");
const goCheckoutBtn = document.getElementById("goCheckoutBtn");
const backToCatalogBtn = document.getElementById("backToCatalogBtn");
const catalogPage = document.getElementById("catalogPage");
const checkoutPage = document.getElementById("checkoutPage");
const cartSummaryNode = document.getElementById("cartSummary");
const form = document.getElementById("orderForm");
const statusNode = document.getElementById("status");
const submitBtn = document.getElementById("submitBtn");
const adminPanel = document.getElementById("adminPanel");
const activeOrdersNode = document.getElementById("activeOrders");
const historyOrdersNode = document.getElementById("historyOrders");
const adminStatusNode = document.getElementById("adminStatus");
const adminProductList = document.getElementById("adminProductList");
const settingsForm = document.getElementById("settingsForm");
const promoAdminRows = document.getElementById("promoAdminRows");
const addPromoBtn = document.getElementById("addPromoBtn");
const productEditModal = document.getElementById("productEditModal");
const productEditBackdrop = document.getElementById("productEditBackdrop");
const editCurrentId = document.getElementById("editCurrentId");
const editNewId = document.getElementById("editNewId");
const editBrand = document.getElementById("editBrand");
const editName = document.getElementById("editName");
const editPrice = document.getElementById("editPrice");
const editImageUrl = document.getElementById("editImageUrl");
const saveProductEditBtn = document.getElementById("saveProductEditBtn");
const closeProductEditBtn = document.getElementById("closeProductEditBtn");
const promoStrip = document.getElementById("promoStrip");
const supportLinkNode = document.getElementById("supportLinkNode");
const reviewsLinkNode = document.getElementById("reviewsLinkNode");
const pickupInfoNode = document.getElementById("pickupInfo");
const transferPaymentLabel = document.getElementById("transferPaymentLabel");
const cashPaymentLabel = document.getElementById("cashPaymentLabel");

let products = [];
let cart = [];
let settings = null;
let me = { isAdmin: false };
let tgUserId = "";
/** @type {Array<{id:string,title:string,text:string,link:string,enabled:boolean}>} */
let promoDraft = [];
let editingProductId = "";

function formatPrice(value) {
  return `${Number(value || 0)} ₽`;
}

function showStatus(message, isError = false) {
  statusNode.textContent = message;
  statusNode.style.color = isError ? "#ff7a7a" : "#a5adbb";
}

function showAdminStatus(message, isError = false) {
  adminStatusNode.textContent = message;
  adminStatusNode.style.color = isError ? "#ff7a7a" : "#53607a";
}

function getTelegramInitData() {
  return String(window.Telegram?.WebApp?.initData || "");
}

function apiHeaders() {
  return {
    "Content-Type": "application/json",
    "x-telegram-init-data": getTelegramInitData(),
    "x-telegram-user-id": String(tgUserId || "")
  };
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text == null ? "" : String(text);
  return div.innerHTML;
}

function applySettingsToUi() {
  if (!settings) {
    return;
  }
  supportLinkNode.href = settings.supportLink;
  supportLinkNode.textContent = settings.supportTitle;
  reviewsLinkNode.href = settings.reviewsLink;
  reviewsLinkNode.textContent = settings.reviewsTitle;
  pickupInfoNode.textContent = `Самовывоз: ${settings.pickupAddress}, ежедневно с ${settings.pickupHours}`;
  transferPaymentLabel.textContent = settings.transferPaymentText || "Переводом";
  cashPaymentLabel.textContent = settings.cashPaymentText || "Наличкой";

  const pickupLabel = document.querySelector('input[name="shipping"][value="pickup"]')?.parentElement;
  if (pickupLabel) {
    pickupLabel.childNodes[pickupLabel.childNodes.length - 1].textContent = ` Забрать на месте: ${settings.pickupAddress} (${settings.pickupHours})`;
  }

  const supportTitleInput = document.getElementById("supportTitle");
  const supportLinkInput = document.getElementById("supportLink");
  const reviewsTitleInput = document.getElementById("reviewsTitle");
  const reviewsLinkInput = document.getElementById("reviewsLink");
  const pickupAddressInput = document.getElementById("pickupAddress");
  const pickupHoursInput = document.getElementById("pickupHours");
  const transferPaymentTextInput = document.getElementById("transferPaymentText");
  const cashPaymentTextInput = document.getElementById("cashPaymentText");
  if (supportTitleInput) supportTitleInput.value = settings.supportTitle;
  if (supportLinkInput) supportLinkInput.value = settings.supportLink;
  if (reviewsTitleInput) reviewsTitleInput.value = settings.reviewsTitle;
  if (reviewsLinkInput) reviewsLinkInput.value = settings.reviewsLink;
  if (pickupAddressInput) pickupAddressInput.value = settings.pickupAddress;
  if (pickupHoursInput) pickupHoursInput.value = settings.pickupHours;
  if (transferPaymentTextInput) transferPaymentTextInput.value = settings.transferPaymentText || "";
  if (cashPaymentTextInput) cashPaymentTextInput.value = settings.cashPaymentText || "";

  promoDraft = Array.isArray(settings.promotions)
    ? settings.promotions.map((p) => ({
        id: String(p.id || ""),
        title: String(p.title || ""),
        text: String(p.text || ""),
        link: String(p.link || ""),
        enabled: Boolean(p.enabled)
      }))
    : [];
  renderPromoStrip();
  if (me.isAdmin) {
    renderPromoAdmin();
  }
}

/** Пока админ правит черновик, обновляем витрину вверху, чтобы сразу видеть результат (до «Сохранить настройки»). */
function syncDraftToSettingsPreview() {
  if (!settings) {
    return;
  }
  settings.promotions = promoDraft.map((p) => ({
    id: p.id,
    title: p.title,
    text: p.text,
    link: p.link,
    enabled: p.enabled
  }));
  renderPromoStrip();
}

function renderPromoStrip() {
  if (!promoStrip || !settings) {
    return;
  }
  const list = (settings.promotions || []).filter((p) => {
    if (!p.enabled) {
      return false;
    }
    const hasTitle = String(p.title || "").trim().length > 0;
    const hasText = String(p.text || "").trim().length > 0;
    return hasTitle || hasText;
  });
  if (!list.length) {
    promoStrip.innerHTML = "";
    promoStrip.classList.add("hidden");
    return;
  }
  promoStrip.classList.remove("hidden");
  const cardsHtml = list
    .map((p) => {
      const title = escapeHtml(p.title);
      const text = escapeHtml(p.text);
      const link = p.link ? escapeHtml(p.link) : "";
      const titleBlock = String(p.title || "").trim() ? `<span class="promo-title">${title}</span>` : "";
      const body = p.link
        ? `<a class="promo-link" href="${link}" target="_blank" rel="noopener noreferrer">${titleBlock}<span class="promo-text">${text}</span></a>`
        : `<div class="promo-inner">${titleBlock}<span class="promo-text">${text}</span></div>`;
      return `<div class="promo-card">${body}</div>`;
    })
    .join("");
  promoStrip.innerHTML = `<div class="promo-strip-glow"><div class="promo-strip-inner">${cardsHtml}</div></div>`;
}

function renderPromoAdmin() {
  if (!promoAdminRows) {
    return;
  }
  promoAdminRows.innerHTML = "";
  promoDraft.forEach((p, index) => {
    const row = document.createElement("div");
    row.className = "promo-row";
    row.innerHTML = `
      <label class="promo-field"><span>Заголовок</span><input type="text" data-promo-idx="${index}" data-field="title" value="${escapeHtml(p.title)}" /></label>
      <label class="promo-field"><span>Текст</span><textarea data-promo-idx="${index}" data-field="text" rows="2">${escapeHtml(p.text)}</textarea></label>
      <label class="promo-field"><span>Ссылка (опц.)</span><input type="text" data-promo-idx="${index}" data-field="link" value="${escapeHtml(p.link)}" placeholder="https://..." /></label>
      <label class="promo-field inline-check"><input type="checkbox" data-promo-idx="${index}" data-field="enabled" ${p.enabled ? "checked" : ""} /> <span>Активна (показать на витрине)</span></label>
      <button type="button" class="danger-btn promo-remove" data-promo-remove="${index}">Удалить эту акцию</button>
    `;
    promoAdminRows.appendChild(row);
  });

  promoAdminRows.querySelectorAll("input, textarea").forEach((el) => {
    el.addEventListener("input", onPromoFieldInput);
    el.addEventListener("change", onPromoFieldInput);
  });
  promoAdminRows.querySelectorAll("[data-promo-remove]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const i = Number(btn.getAttribute("data-promo-remove"));
      promoDraft.splice(i, 1);
      renderPromoAdmin();
      showAdminStatus("Акция удалена из списка. Не забудь «Сохранить настройки», чтобы зафиксировать.");
    });
  });
  syncDraftToSettingsPreview();
}

function onPromoFieldInput(event) {
  const el = event.target;
  const idx = Number(el.getAttribute("data-promo-idx"));
  const field = el.getAttribute("data-field");
  if (!Number.isFinite(idx) || !field || !promoDraft[idx]) {
    return;
  }
  if (el.type === "checkbox" && field === "enabled") {
    promoDraft[idx].enabled = el.checked;
    syncDraftToSettingsPreview();
    return;
  }
  promoDraft[idx][field] = el.value;
  syncDraftToSettingsPreview();
}

function renderAdminProducts() {
  if (!adminProductList || !me.isAdmin) {
    return;
  }
  if (!products.length) {
    adminProductList.innerHTML = "<p class=\"muted\">Пока нет товаров. Создай в боте: <code>/addproduct</code></p>";
    return;
  }
  adminProductList.innerHTML = products
    .map((p) => {
      const thumb = p.imageUrl
        ? `<img src="${escapeHtml(p.imageUrl)}" alt="" class="admin-product-thumb" loading="lazy" />`
        : `<div class="admin-product-thumb placeholder">фото</div>`;
      return `
        <div class="admin-product-row" data-product-id="${escapeHtml(p.id)}">
          ${thumb}
          <div class="admin-product-info">
            <div class="admin-product-line"><code>${escapeHtml(p.id)}</code> · ${escapeHtml(p.brand)}</div>
            <div class="admin-product-name">${escapeHtml(p.name)}</div>
            <div class="admin-product-price">${formatPrice(p.price)}</div>
          </div>
          <div class="admin-product-actions">
            <button type="button" class="secondary-btn" data-admin-product="edit" data-id="${escapeHtml(p.id)}">Редактировать</button>
            <button type="button" class="danger-btn" data-admin-product="delete" data-id="${escapeHtml(p.id)}">Удалить</button>
          </div>
        </div>`;
    })
    .join("");
}

function openProductEditModal(product) {
  editingProductId = product.id;
  editCurrentId.textContent = product.id;
  editNewId.value = "";
  editBrand.value = product.brand;
  editName.value = product.name;
  editPrice.value = String(product.price ?? 0);
  editImageUrl.value = product.imageUrl || "";
  productEditModal.classList.remove("hidden");
}

function closeProductEditModal() {
  productEditModal.classList.add("hidden");
  editingProductId = "";
}

function openCatalogPage() {
  catalogPage.classList.remove("hidden");
  checkoutPage.classList.add("hidden");
}

function openCheckoutPage() {
  catalogPage.classList.add("hidden");
  checkoutPage.classList.remove("hidden");
}

function upsertCartItem(productId) {
  const existing = cart.find((item) => item.productId === productId);
  if (existing) {
    existing.qty += 1;
  } else {
    cart.push({ productId, qty: 1 });
  }
}

function updateCartQty(productId, delta) {
  const target = cart.find((item) => item.productId === productId);
  if (!target) {
    return;
  }
  target.qty += delta;
  if (target.qty <= 0) {
    cart = cart.filter((item) => item.productId !== productId);
  }
}

function formatCartItem(item) {
  const product = products.find((p) => p.id === item.productId);
  if (!product) {
    return null;
  }
  return `${product.brand} ${product.name} x${item.qty} — ${formatPrice((product.price || 0) * item.qty)}`;
}

function renderCart() {
  const totalCount = cart.reduce((sum, item) => sum + item.qty, 0);
  const totalPrice = cart.reduce((sum, item) => {
    const product = products.find((p) => p.id === item.productId);
    return sum + (product?.price || 0) * item.qty;
  }, 0);
  cartCountNode.textContent = String(totalCount);
  goCheckoutBtn.disabled = totalCount === 0;
  goCheckoutBtn.textContent = totalCount === 0
    ? "Перейти к оформлению"
    : `Перейти к оформлению (${formatPrice(totalPrice)})`;

  if (cart.length === 0) {
    cartItemsNode.textContent = "Корзина пуста";
    cartSummaryNode.value = "";
    return;
  }

  cartItemsNode.innerHTML = "";
  cart.forEach((item) => {
    const product = products.find((p) => p.id === item.productId);
    if (!product) {
      return;
    }

    const row = document.createElement("div");
    row.className = "cart-item";
    row.innerHTML = `
      <div class="cart-item-title">${product.brand} ${product.name}</div>
      <div class="cart-actions">
        <span>${formatPrice(product.price)}</span>
        <button class="qty-btn" data-action="dec" data-id="${product.id}" type="button">-</button>
        <strong>${item.qty}</strong>
        <button class="qty-btn" data-action="inc" data-id="${product.id}" type="button">+</button>
      </div>
    `;
    cartItemsNode.appendChild(row);
  });

  cartSummaryNode.value = cart.map(formatCartItem).filter(Boolean).join("\n");
}

function renderProducts() {
  productsNode.innerHTML = "";
  products.forEach((product) => {
    const card = document.createElement("div");
    card.className = "card";

    const image = product.imageUrl
      ? `<img src="${product.imageUrl}" alt="${product.name}" loading="lazy" />`
      : `<div class="img-placeholder">Фото скоро будет</div>`;

    card.innerHTML = `
      ${image}
      <div class="card-content">
        <div class="brand">${product.brand}</div>
        <div class="name">${product.name}</div>
        <div class="price">${formatPrice(product.price)}</div>
        <div class="add-hint">Нажми, чтобы добавить в корзину</div>
      </div>
    `;

    card.addEventListener("click", () => {
      upsertCartItem(product.id);
      renderCart();
      showStatus(`Добавлено: ${product.brand} ${product.name}`);
    });

    productsNode.appendChild(card);
  });
}

async function loadProducts() {
  const response = await fetch("/api/products");
  if (!response.ok) {
    throw new Error("Не удалось загрузить товары");
  }
  products = await response.json();
  renderProducts();
  renderCart();
  if (me.isAdmin) {
    renderAdminProducts();
  }
}

async function loadSettings() {
  const response = await fetch("/api/settings");
  if (!response.ok) {
    throw new Error("Не удалось загрузить настройки");
  }
  settings = await response.json();
  applySettingsToUi();
}

async function loadMe() {
  const response = await fetch("/api/me", {
    headers: { "x-telegram-init-data": getTelegramInitData() }
  });
  me = await response.json();
  if (me.isAdmin) {
    adminPanel.classList.remove("hidden");
    await loadAdminOrders();
    renderAdminProducts();
    renderPromoAdmin();
  } else {
    adminPanel.classList.add("hidden");
  }
}

function renderOrders(container, orders, withActions) {
  if (!orders.length) {
    container.textContent = withActions ? "Нет активных заявок" : "История пуста";
    return;
  }
  container.innerHTML = "";
  orders.forEach((order) => {
    const card = document.createElement("div");
    card.className = "admin-order-card";
    const items = (order.items || [])
      .map((item) => `${item.productName} x${item.qty}`)
      .join(", ");
    card.innerHTML = `
      <div class="admin-order-head">
        <strong>${order.fullName}</strong>
        <span>${order.status}</span>
      </div>
      <div>Тел: ${order.phone}</div>
      <div>Юзер: ${order.buyerUsername || "не указан"}${order.buyerTgId ? ` (id: ${order.buyerTgId})` : ""}</div>
      <div>Товары: ${items}</div>
      <div>Сумма: ${formatPrice(order.totalPrice || 0)}</div>
      <div>Оплата: ${order.payment === "transfer" ? "Перевод" : "Наличные"}</div>
      <div>Комментарий/время: ${order.comment || "не указано"}</div>
      <div>Создано: ${new Date(order.createdAt).toLocaleString("ru-RU")}</div>
    `;
    if (withActions) {
      const actions = document.createElement("div");
      actions.className = "admin-order-actions";
      actions.innerHTML = `
        <button data-order-id="${order.id}" data-next-status="cancelled" type="button" class="danger-btn">Клиент отказался</button>
        <button data-order-id="${order.id}" data-next-status="completed" type="button">Заявка выполнена</button>
      `;
      card.appendChild(actions);
    }
    container.appendChild(card);
  });
}

async function loadAdminOrders() {
  const [activeResponse, historyResponse] = await Promise.all([
    fetch("/api/admin/orders?type=active", { headers: apiHeaders() }),
    fetch("/api/admin/orders?type=history", { headers: apiHeaders() })
  ]);
  if (!activeResponse.ok || !historyResponse.ok) {
    throw new Error("Не удалось загрузить заявки");
  }
  const [activeOrders, historyOrders] = await Promise.all([activeResponse.json(), historyResponse.json()]);
  renderOrders(activeOrdersNode, activeOrders, true);
  renderOrders(historyOrdersNode, historyOrders, false);
}

async function updateOrderStatus(orderId, nextStatus) {
  const response = await fetch(`/api/admin/orders/${orderId}/status`, {
    method: "PATCH",
    headers: apiHeaders(),
    body: JSON.stringify({ status: nextStatus })
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "Ошибка обновления");
  }
  await loadAdminOrders();
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (cart.length === 0) {
    showStatus("Добавь товары в корзину", true);
    return;
  }

  const payment = form.querySelector('input[name="payment"]:checked')?.value || "";
  const shipping = form.querySelector('input[name="shipping"]:checked')?.value || "";
  const payload = {
    items: cart.map((item) => {
      const product = products.find((p) => p.id === item.productId);
      return {
        productId: item.productId,
        productName: product ? `${product.brand} ${product.name}` : item.productId,
        qty: item.qty,
        price: product?.price || 0
      };
    }),
    fullName: document.getElementById("fullName").value.trim(),
    phone: document.getElementById("phone").value.trim(),
    buyerTgId: Number(tgUserId || 0),
    buyerUsername: String(window.Telegram?.WebApp?.initDataUnsafe?.user?.username || "").trim(),
    comment: document.getElementById("orderComment").value.trim(),
    payment,
    shipping
  };

  submitBtn.disabled = true;
  showStatus("Отправка...");
  try {
    const response = await fetch("/api/orders", {
      method: "POST",
      headers: apiHeaders(),
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "Ошибка отправки");
    }

    form.reset();
    cart = [];
    renderCart();
    openCatalogPage();
    showStatus("Заявка отправлена. С вами свяжется менеджер.");
  } catch (error) {
    showStatus(error.message, true);
  } finally {
    submitBtn.disabled = false;
  }
});

cartItemsNode.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) {
    return;
  }
  const action = target.dataset.action;
  const id = target.dataset.id;
  if (!action || !id) {
    return;
  }
  updateCartQty(id, action === "inc" ? 1 : -1);
  renderCart();
});

goCheckoutBtn.addEventListener("click", () => {
  if (cart.length === 0) {
    showStatus("Добавь хотя бы 1 товар", true);
    return;
  }
  openCheckoutPage();
  showStatus("");
});

backToCatalogBtn.addEventListener("click", () => {
  openCatalogPage();
  showStatus("");
});

activeOrdersNode.addEventListener("click", async (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) {
    return;
  }
  const orderId = target.dataset.orderId;
  const nextStatus = target.dataset.nextStatus;
  if (!orderId || !nextStatus) {
    return;
  }
  try {
    await updateOrderStatus(orderId, nextStatus);
    showAdminStatus("Статус заявки обновлен");
  } catch (error) {
    showAdminStatus(error.message, true);
  }
});

adminProductList.addEventListener("click", async (event) => {
  const t = event.target;
  if (!(t instanceof HTMLElement)) {
    return;
  }
  const action = t.getAttribute("data-admin-product");
  const id = t.getAttribute("data-id");
  if (!action || !id) {
    return;
  }
  const product = products.find((p) => p.id === id);
  if (!product) {
    return;
  }
  if (action === "edit") {
    openProductEditModal(product);
    return;
  }
  if (action === "delete") {
    if (!window.confirm("Удалить этот товар из каталога?")) {
      return;
    }
    try {
      const response = await fetch(`/api/admin/products/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: apiHeaders()
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Ошибка удаления");
      }
      await loadProducts();
      showAdminStatus("Товар удалён");
    } catch (error) {
      showAdminStatus(error.message, true);
    }
  }
});

saveProductEditBtn.addEventListener("click", async () => {
  if (!editingProductId) {
    return;
  }
  const payload = {
    brand: editBrand.value.trim(),
    name: editName.value.trim(),
    price: Number(editPrice.value),
    imageUrl: editImageUrl.value.trim()
  };
  const nid = editNewId.value.trim();
  if (nid) {
    payload.newId = nid;
  }
  try {
    const response = await fetch(`/api/admin/products/${encodeURIComponent(editingProductId)}`, {
      method: "PUT",
      headers: apiHeaders(),
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "Ошибка сохранения");
    }
    closeProductEditModal();
    await loadProducts();
    showAdminStatus("Товар обновлён");
  } catch (error) {
    showAdminStatus(error.message, true);
  }
});

closeProductEditBtn.addEventListener("click", closeProductEditModal);
productEditBackdrop.addEventListener("click", closeProductEditModal);

addPromoBtn?.addEventListener("click", () => {
  promoDraft.push({
    id: `promo_${Date.now()}`,
    title: "",
    text: "",
    link: "",
    enabled: false
  });
  renderPromoAdmin();
  showAdminStatus("Строка добавлена: заполни заголовок/текст, включи «Активна», затем «Сохранить настройки».");
});

settingsForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const payload = {
      supportTitle: document.getElementById("supportTitle").value.trim(),
      supportLink: document.getElementById("supportLink").value.trim(),
      reviewsTitle: document.getElementById("reviewsTitle").value.trim(),
      reviewsLink: document.getElementById("reviewsLink").value.trim(),
      pickupAddress: document.getElementById("pickupAddress").value.trim(),
      pickupHours: document.getElementById("pickupHours").value.trim(),
      transferPaymentText: document.getElementById("transferPaymentText").value.trim(),
      cashPaymentText: document.getElementById("cashPaymentText").value.trim(),
      promotions: promoDraft
    };
    const response = await fetch("/api/admin/settings", {
      method: "PUT",
      headers: apiHeaders(),
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "Ошибка сохранения настроек");
    }
    settings = data.settings;
    applySettingsToUi();
    showAdminStatus("Настройки сохранены");
  } catch (error) {
    showAdminStatus(error.message, true);
  }
});

async function init() {
  try {
    if (window.Telegram && window.Telegram.WebApp) {
      window.Telegram.WebApp.ready();
      window.Telegram.WebApp.expand();
      tgUserId = String(window.Telegram.WebApp.initDataUnsafe?.user?.id || "");
    }
    openCatalogPage();
    await loadSettings();
    await loadProducts();
    await loadMe();
  } catch (error) {
    showStatus(error.message, true);
  }
}

init();
