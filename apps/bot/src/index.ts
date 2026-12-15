import { Bot, Context, GrammyError, HttpError, InlineKeyboard } from 'grammy';
import {
  env,
  AppError,
  canManage,
  confirmPayment,
  escapeHtml,
  formatMoney,
  getSettings,
  isStaff,
  listMyOrders,
  rejectPayment,
  upsertTelegramUser,
  ORDER_STATUS_LABEL_ARTIST,
  ROLE_LABEL,
} from '@rdc/core';
import type { User } from '@rdc/db';

type Ctx = Context & { dbUser?: User };

if (!env.botToken) {
  console.error('❌ BOT_TOKEN не задан. Открой файл .env в корне проекта и впиши токен от @BotFather.');
  process.exit(1);
}

const bot = new Bot<Ctx>(env.botToken);
const BRAND = 'RIOT DOGS CLIQUE';

/** Кнопка, открывающая страницу мини-приложения. Работает только с https-адресом. */
function app(kb: InlineKeyboard, text: string, path: string) {
  if (env.webappIsHttps) kb.webApp(text, `${env.webappUrl}${path}`);
  return kb;
}

/* ───── Каждый, кто пишет боту, сохраняется в базе ───── */
bot.use(async (ctx, next) => {
  if (ctx.from && !ctx.from.is_bot) {
    ctx.dbUser = await upsertTelegramUser(ctx.from, { botStarted: ctx.chat?.type === 'private' });
    if (ctx.dbUser.isBlocked) return;
  }
  await next();
});

/* ───── /start ───── */
bot.command('start', async (ctx) => {
  const u = ctx.dbUser!;
  const kb = new InlineKeyboard();
  app(kb, '🎧 Биты', '/beats');
  app(kb, '🎚 Сведение и мастеринг', '/mixing').row();
  app(kb, '🚀 Дистрибуция', '/distribution');
  app(kb, '📦 Мои заказы', '/orders').row();
  if (isStaff(u.role)) app(kb, '🛠 Админка', '/admin');

  const name = escapeHtml(u.firstName ?? u.username ?? 'артист');
  const text =
    `Йо, ${name}! Это <b>${BRAND}</b> 🐾\n\n` +
    `🎧 Биты — слушай и покупай\n` +
    `🎚 Сведение и мастеринг — загрузи проект, звукарь всё сделает\n` +
    `🚀 Дистрибуция — выпусти трек на стриминги\n` +
    `📦 Мои заказы — статусы и файлы\n\n` +
    (env.webappIsHttps
      ? `Жми кнопку ниже 👇 или «${escapeHtml(env.menuButtonText)}» слева от поля ввода`
      : '⚠️ Мини-приложение пока не подключено: в .env нужен WEBAPP_URL с адресом https://');

  await ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb.inline_keyboard.length ? kb : undefined });
});

/* ───── /orders — быстрый статус ───── */
bot.command('orders', async (ctx) => {
  const list = (await listMyOrders(ctx.dbUser!.id)).slice(0, 7);
  if (!list.length) {
    await ctx.reply('Заказов пока нет. Загляни в каталог битов или закажи сведение 👇', {
      reply_markup: app(new InlineKeyboard(), '🎧 Биты', '/beats'),
    });
    return;
  }
  const lines = list.map(
    (o) =>
      `<b>#${o.number}</b> · ${escapeHtml(o.title)}\n   ${ORDER_STATUS_LABEL_ARTIST[o.status]} · ${formatMoney(o.amount, o.currency)}`,
  );
  await ctx.reply(`📦 <b>Твои заказы</b>\n\n${lines.join('\n\n')}`, {
    parse_mode: 'HTML',
    reply_markup: app(new InlineKeyboard(), 'Открыть все заказы', '/orders'),
  });
});

/* ───── /id — узнать свой Telegram ID (нужен для OWNER_TELEGRAM_IDS) ───── */
bot.command('id', async (ctx) => {
  const u = ctx.dbUser!;
  await ctx.reply(`Твой Telegram ID: <code>${ctx.from!.id}</code>\nРоль: ${ROLE_LABEL[u.role]}`, { parse_mode: 'HTML' });
});

bot.command('admin', async (ctx) => {
  const staff = isStaff(ctx.dbUser!.role);
  await ctx.reply(staff ? '🛠 Админка' : '🔐 Вход в админку — по паролю команды', {
    reply_markup: app(new InlineKeyboard(), staff ? 'Открыть админку' : 'Войти', '/admin'),
  });
});

bot.command('help', async (ctx) => {
  const { supportContact } = await getSettings();
  await ctx.reply(
    `Команды:\n/start — главное меню\n/orders — мои заказы\n/id — мой Telegram ID` +
      (supportContact ? `\n\nВопросы: ${supportContact}` : ''),
  );
});

/* ───── Кнопки «Подтвердить / Отклонить» оплату (приходят менеджерам) ───── */
const REJECT_REASONS: Record<string, string> = {
  '1': 'Деньги не поступили. Проверь реквизиты и отправь чек ещё раз.',
  '2': 'Сумма не совпадает с ценой заказа.',
  '3': 'На чеке не видно данных платежа. Пришли более чёткий скриншот.',
};

bot.callbackQuery(/^pay:(ok|no|nr|back):([0-9a-f-]{36})(?::(\d))?$/, async (ctx) => {
  const [, action, paymentId, reason] = ctx.match;
  const actor = ctx.dbUser!;
  if (!canManage(actor.role)) {
    await ctx.answerCallbackQuery({ text: 'Подтверждать оплату могут только менеджеры', show_alert: true });
    return;
  }
  try {
    if (action === 'no') {
      // Показываем варианты причины
      await ctx.editMessageReplyMarkup({
        reply_markup: new InlineKeyboard()
          .text('Деньги не пришли', `pay:nr:${paymentId}:1`)
          .row()
          .text('Не та сумма', `pay:nr:${paymentId}:2`)
          .row()
          .text('Нечёткий чек', `pay:nr:${paymentId}:3`)
          .row()
          .text('← Назад', `pay:back:${paymentId}`),
      });
      await ctx.answerCallbackQuery();
      return;
    }
    if (action === 'back') {
      await ctx.editMessageReplyMarkup({
        reply_markup: new InlineKeyboard().text('✅ Подтвердить', `pay:ok:${paymentId}`).text('❌ Отклонить', `pay:no:${paymentId}`),
      });
      await ctx.answerCallbackQuery();
      return;
    }
    if (action === 'ok') {
      const order = await confirmPayment(actor, paymentId);
      await ctx.editMessageReplyMarkup({ reply_markup: undefined }).catch(() => {});
      await ctx.answerCallbackQuery({ text: `Оплата по заказу #${order.number} подтверждена` });
      await ctx.reply(`✅ Оплата по заказу #${order.number} подтверждена. Артист получил уведомление.`);
      return;
    }
    const order = await rejectPayment(actor, paymentId, REJECT_REASONS[reason ?? '1']);
    await ctx.editMessageReplyMarkup({ reply_markup: undefined }).catch(() => {});
    await ctx.answerCallbackQuery({ text: 'Оплата отклонена' });
    await ctx.reply(`❌ Оплата по заказу #${order.number} отклонена. Артисту отправлена причина.`);
  } catch (err) {
    const text = err instanceof AppError ? err.message : 'Ошибка, попробуй в админке';
    if (!(err instanceof AppError)) console.error(err);
    await ctx.answerCallbackQuery({ text, show_alert: true });
    if (err instanceof AppError) await ctx.editMessageReplyMarkup({ reply_markup: undefined }).catch(() => {});
  }
});

bot.on('callback_query:data', (ctx) => ctx.answerCallbackQuery());

/* ───── Любой другой текст ───── */
bot.on('message', async (ctx) => {
  if (ctx.chat.type !== 'private') return;
  await ctx.reply('Все разделы — в меню. Нажми /start 👇');
});

bot.catch((err) => {
  const e = err.error;
  if (e instanceof GrammyError) console.error('Ошибка Telegram:', e.description);
  else if (e instanceof HttpError) console.error('Нет связи с Telegram:', e);
  else console.error('Ошибка в боте:', e);
});

/* ───── Описание бота (видно в профиле и в пустом чате) ───── */
const SHORT_DESCRIPTION =
  'Биты, сведение, мастеринг и дистрибуция от RIOT DOGS CLIQUE. Всё внутри бота — жми RDC 🐾';
const DESCRIPTION = [
  'RIOT DOGS CLIQUE 🐾',
  '',
  '🎧 Биты — слушай превью, выбирай лицензию и покупай',
  '🎚 Сведение и мастеринг — загрузи проект, звукарь всё сделает',
  '🚀 Дистрибуция — выпустим трек на Яндекс Музыку, VK Музыку, Spotify, Apple Music и другие площадки',
  '📦 Мои заказы — статусы и готовые файлы в одном месте',
  '',
  'Цены в рублях. Запусти бота и жми RDC слева от поля ввода 👇',
].join('\n');

/** Обновляем описание, только если оно поменялось: у Telegram строгий лимит на эти запросы. */
async function syncDescriptions() {
  try {
    const current = await bot.api.getMyDescription();
    if (current.description !== DESCRIPTION) await bot.api.setMyDescription(DESCRIPTION);
    const currentShort = await bot.api.getMyShortDescription();
    if (currentShort.short_description !== SHORT_DESCRIPTION) await bot.api.setMyShortDescription(SHORT_DESCRIPTION);
  } catch (err) {
    console.warn('⚠️  Не удалось обновить описание бота:', (err as Error).message);
  }
}

/* ───── Запуск ───── */
async function setup() {
  await syncDescriptions();
  await bot.api.setMyCommands([
    { command: 'start', description: 'Главное меню' },
    { command: 'orders', description: 'Мои заказы' },
    { command: 'id', description: 'Мой Telegram ID' },
    { command: 'help', description: 'Помощь' },
  ]);
  if (env.webappIsHttps) {
    // Кнопка слева от поля ввода — открывает мини-приложение
    await bot.api.setChatMenuButton({
      menu_button: { type: 'web_app', text: env.menuButtonText, web_app: { url: env.webappUrl } },
    });
  } else {
    await bot.api.setChatMenuButton({ menu_button: { type: 'commands' } });
    console.warn('⚠️  WEBAPP_URL не https — кнопки мини-приложения отключены. Для теста подними туннель (см. README).');
  }
}

const shutdown = () => bot.stop();
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

try {
  await setup();
} catch (err) {
  if (err instanceof GrammyError && err.error_code === 401) {
    console.error('❌ Telegram не принял токен. Проверь BOT_TOKEN в файле .env (скопируй заново из @BotFather).');
  } else if (err instanceof HttpError) {
    console.error('❌ Нет связи с Telegram. Проверь интернет и попробуй снова.');
  } else {
    console.error('❌ Бот не запустился:', err);
  }
  process.exit(1);
}

await bot.start({
  onStart: (me) => console.log(`✓ Бот @${me.username} запущен. Мини-приложение: ${env.webappUrl}`),
});
