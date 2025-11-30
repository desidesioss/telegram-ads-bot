require("dotenv").config();
const fs = require("fs");
const path = require("path");
const TelegramBot = require("node-telegram-bot-api");

const token = process.env.BOT_TOKEN;
if (!token) {
  console.error("Не указан BOT_TOKEN в .env");
  process.exit(1);
}

const bot = new TelegramBot(token, { polling: true });

const ordersFile = path.join(__dirname, "orders.json");

function loadOrders() {
  try {
    const data = fs.readFileSync(ordersFile, "utf8");
    return JSON.parse(data);
  } catch (e) {
    return [];
  }
}

function saveOrders(orders) {
  fs.writeFileSync(ordersFile, JSON.stringify(orders, null, 2), "utf8");
}

let orders = loadOrders();

let sessions = {};

function createOrderId() {
  const maxId = orders.reduce((max, o) => (o.id > max ? o.id : max), 0);
  return maxId + 1;
}

bot.onText(/\/start/, (msg) => {
  const chatId = msg.chat.id;
  const text =
    "Прототип информационной системы управления заказами и оплатами рекламных услуг в Telegram.\n\n" +
    "Доступные команды:\n" +
    "/neworder – создать новый заказ\n" +
    "/orders – список заказов\n" +
    "/order ID – детальная информация по заказу\n" +
    "/pay ID – отметить оплату заказа";
  bot.sendMessage(chatId, text);
});

bot.onText(/\/neworder/, (msg) => {
  const chatId = msg.chat.id;
  sessions[chatId] = {
    step: "askDescription",
    order: {
      clientName: msg.from.username || msg.from.first_name || "Клиент",
    },
  };
  bot.sendMessage(chatId, "Введите краткое описание рекламного заказа:");
});

bot.onText(/\/orders/, (msg) => {
  const chatId = msg.chat.id;
  if (orders.length === 0) {
    bot.sendMessage(chatId, "Заказов пока нет.");
    return;
  }
  let text = "Список заказов:\n\n";
  orders.forEach((o) => {
    text +=
      `ID: ${o.id}\n` +
      `Клиент: ${o.clientName}\n` +
      `Канал: ${o.telegramChannel || "-"}\n` +
      `Бюджет: ${o.budget} ₽\n` +
      `Статус: ${o.status}\n\n`;
  });
  bot.sendMessage(chatId, text);
});

bot.onText(/\/order (\d+)/, (msg, match) => {
  const chatId = msg.chat.id;
  const id = parseInt(match[1], 10);
  const order = orders.find((o) => o.id === id);
  if (!order) {
    bot.sendMessage(chatId, "Заказ с таким ID не найден.");
    return;
  }
  let text =
    `Заказ №${order.id}\n` +
    `Клиент: ${order.clientName}\n` +
    `Канал: ${order.telegramChannel || "-"}\n` +
    `Описание: ${order.description}\n` +
    `Бюджет: ${order.budget} ₽\n` +
    `Статус: ${order.status}\n`;
  if (order.payments && order.payments.length > 0) {
    text += "\nПлатежи:\n";
    order.payments.forEach((p, idx) => {
      text += `${idx + 1}) ${p.amount} ₽, способ: ${p.method}, статус: ${p.status}\n`;
    });
  }
  bot.sendMessage(chatId, text);
});

bot.onText(/\/pay (\d+)/, (msg, match) => {
  const chatId = msg.chat.id;
  const id = parseInt(match[1], 10);
  const order = orders.find((o) => o.id === id);
  if (!order) {
    bot.sendMessage(chatId, "Заказ с таким ID не найден.");
    return;
  }
  sessions[chatId] = {
    step: "payAmount",
    orderId: id,
  };
  bot.sendMessage(chatId, `Введите сумму оплаты для заказа №${id}:`);
});

bot.on("message", (msg) => {
  const chatId = msg.chat.id;
  const text = msg.text;

  if (!text || text.startsWith("/")) {
    return;
  }

  const session = sessions[chatId];
  if (!session) {
    return;
  }

  if (session.step === "askDescription") {
    session.order.description = text;
    session.step = "askBudget";
    bot.sendMessage(chatId, "Введите бюджет заказа в рублях (например, 5000):");
    return;
  }

  if (session.step === "askBudget") {
    const budget = parseFloat(text.replace(",", "."));
    if (isNaN(budget)) {
      bot.sendMessage(chatId, "Некорректное значение бюджета. Введите число:");
      return;
    }
    session.order.budget = budget;
    session.step = "askChannel";
    bot.sendMessage(chatId, "Укажите Telegram-канал (например, @mychannel):");
    return;
  }

  if (session.step === "askChannel") {
    session.order.telegramChannel = text;
    const newId = createOrderId();
    const newOrder = {
      id: newId,
      clientName: session.order.clientName,
      description: session.order.description,
      budget: session.order.budget,
      telegramChannel: session.order.telegramChannel,
      status: "Новый",
      createdAt: new Date().toISOString(),
      payments: [],
    };
    orders.push(newOrder);
    saveOrders(orders);
    delete sessions[chatId];
    bot.sendMessage(
      chatId,
      `Заказ создан.\nID: ${newOrder.id}\nСтатус: ${newOrder.status}`
    );
    return;
  }

  if (session.step === "payAmount") {
    const amount = parseFloat(text.replace(",", "."));
    if (isNaN(amount)) {
      bot.sendMessage(chatId, "Некорректная сумма. Введите число:");
      return;
    }
    const order = orders.find((o) => o.id === session.orderId);
    if (!order) {
      bot.sendMessage(chatId, "Заказ не найден.");
      delete sessions[chatId];
      return;
    }
    const payment = {
      amount,
      method: "Перевод",
      status: "Подтверждён",
      createdAt: new Date().toISOString(),
    };
    if (!order.payments) {
      order.payments = [];
    }
    order.payments.push(payment);
    order.status = "Оплачен";
    saveOrders(orders);
    delete sessions[chatId];
    bot.sendMessage(
      chatId,
      `Оплата ${amount} ₽ сохранена. Статус заказа №${order.id}: ${order.status}.`
    );
    return;
  }
});
