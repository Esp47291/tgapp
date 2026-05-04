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
const productForm = document.getElementById("productForm");
const updateProductBtn = document.getElementById("updateProductBtn");
const deleteProductBtn = document.getElementById("deleteProductBtn");
const settingsForm = document.getElementById("settingsForm");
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

function apiHeaders() {
  return {
    "Content-Type": "application/json",
    "x-telegram-user-id": String(tgUserId || "")
  };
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
    headers: { "x-telegram-user-id": String(tgUserId || "") }
  });
  me = await response.json();
  if (me.isAdmin) {
    adminPanel.classList.remove("hidden");
    await loadAdminOrders();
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
    fetch("/api/admin/orders?type=active", { headers: { "x-telegram-user-id": String(tgUserId || "") } }),
    fetch("/api/admin/orders?type=history", { headers: { "x-telegram-user-id": String(tgUserId || "") } })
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

function readProductForm() {
  return {
    id: document.getElementById("productId").value.trim(),
    brand: document.getElementById("productBrand").value.trim(),
    name: document.getElementById("productName").value.trim(),
    price: Number(document.getElementById("productPrice").value),
    imageUrl: document.getElementById("productImage").value.trim()
  };
}

productForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const payload = readProductForm();
    const response = await fetch("/api/admin/products", {
      method: "POST",
      headers: apiHeaders(),
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "Ошибка добавления товара");
    }
    await loadProducts();
    showAdminStatus("Товар добавлен");
  } catch (error) {
    showAdminStatus(error.message, true);
  }
});

updateProductBtn.addEventListener("click", async () => {
  const payload = readProductForm();
  if (!payload.id) {
    showAdminStatus("Укажи id товара", true);
    return;
  }
  try {
    const response = await fetch(`/api/admin/products/${payload.id}`, {
      method: "PUT",
      headers: apiHeaders(),
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "Ошибка обновления товара");
    }
    await loadProducts();
    showAdminStatus("Товар обновлен");
  } catch (error) {
    showAdminStatus(error.message, true);
  }
});

deleteProductBtn.addEventListener("click", async () => {
  const payload = readProductForm();
  if (!payload.id) {
    showAdminStatus("Укажи id товара", true);
    return;
  }
  try {
    const response = await fetch(`/api/admin/products/${payload.id}`, {
      method: "DELETE",
      headers: { "x-telegram-user-id": String(tgUserId || "") }
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "Ошибка удаления товара");
    }
    await loadProducts();
    showAdminStatus("Товар удален");
  } catch (error) {
    showAdminStatus(error.message, true);
  }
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
      cashPaymentText: document.getElementById("cashPaymentText").value.trim()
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
