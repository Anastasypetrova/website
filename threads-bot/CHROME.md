Помоги мне запустить бота, который каждый день публикует в мой Threads посты из голосовых моего Telegram-канала. Код бота уже готов. Нужно зарегистрировать его в четырёх сервисах и вставить ключи в Cloudflare. Работай в моём браузере, я уже вошла во все аккаунты.

ПРАВИЛА
1. Ключи и токены копируй только в одно место: в секреты воркера samadhi-threads в Cloudflare. Больше никуда их не вставляй и в отчёте мне их не пиши.
2. Не трогай то, что уже есть: воркер samadhi-forms, другие приложения в Meta, старые ключи OpenAI. Ничего не удаляй.
3. Ничего не оплачивай и не привязывай карты.
4. Если сайт просит пароль, код из SMS, подтверждение личности или вход в аккаунт — остановись и позови меня.
5. Если кнопка называется чуть иначе, чем здесь, нажми ближайшую по смыслу. Если не уверен — спроси меня.

КАК ДОБАВЛЯТЬ СЕКРЕТ (понадобится несколько раз)
dash.cloudflare.com → Workers & Pages → samadhi-threads → Settings → Variables and Secrets → Add → Type: Secret → Variable name: ИМЯ → Value: значение → Deploy.

ШАГ 1. CLOUDFLARE: БАЗА И ВОРКЕР
1. dash.cloudflare.com → Storage & Databases → D1 SQL Database → Create. Имя: samadhi-threads. Create.
2. Workers & Pages → Create → Create Worker (вариант «Start with Hello World»). Имя: samadhi-threads. Deploy.
3. Нажми Edit code. В новой вкладке открой
   https://raw.githubusercontent.com/anastasypetrova/website/claude/awesome-wright-cwxry2/threads-bot/worker.js
   Выдели весь текст (Ctrl+A или Cmd+A) и скопируй. Вернись в редактор, кликни в код, выдели там всё и вставь вместо старого. Проверь: первая строка — «// src/env.ts», последние строки — «export { … }». Нажми Deploy.
4. Settings → Bindings → Add → D1 database. Variable name: DB. База: samadhi-threads. Сохрани (Deploy).
5. Settings → Trigger Events → Add → Cron Triggers. Выражение: */15 * * * * (каждые 15 минут). Add.
6. Settings → Domains & Routes: запомни адрес воркера, вида https://samadhi-threads.ЧТО-ТО.workers.dev — дальше он называется АДРЕС.

ШАГ 2. БОТ В TELEGRAM
1. web.telegram.org → найди @BotFather → Start → отправь /newbot.
2. Имя бота: Threads помощник. Username: samadhi_threads_bot; если занят — samadhi_threads_helper_bot или похожий, обязательно на «bot».
3. BotFather пришлёт токен вида 1234567890:AAH… Добавь его секретом TELEGRAM_BOT_TOKEN.

ШАГ 3. OPENAI
1. platform.openai.com/api-keys → Create new secret key. Имя: samadhi-threads. Create.
2. Ключ показывается один раз — сразу добавь его секретом OPENAI_API_KEY.
3. Открой platform.openai.com/settings/organization/billing и посмотри баланс. Если меньше $20 — ничего не плати, просто напиши мне, сколько там.

ШАГ 4. THREADS (кабинет разработчика Meta)
1. developers.facebook.com/apps → Create App. Сценарий (use case): Access the Threads API. Название: Samadhi Threads. Создай приложение.
2. Use cases → Access the Threads API → Customize → Permissions: добавь threads_basic, threads_content_publish и threads_manage_replies.
3. Если там же в Settings требуют заполнить адреса (Redirect Callback URLs, Uninstall Callback URL, Delete Callback URL) — впиши во все АДРЕС из шага 1 и сохрани.
4. App roles → Roles → Add People → Threads Tester → мой ник в Threads (если не знаешь — посмотри в профиле на threads.net).
5. На threads.net: Настройки → Аккаунт → Разрешения для сайтов (Website permissions) → Приглашения (Invites) → прими приглашение от Samadhi Threads.
6. Вернись в кабинет: Use cases → Access the Threads API → Customize → Settings → User Token Generator → Generate access token напротив моего ника → разреши доступ. Получится длинный токен — добавь его секретом THREADS_TOKEN.
7. На той же странице найди Threads app secret → Show → добавь его секретом THREADS_APP_SECRET.

ШАГ 5. ПОДКЛЮЧЕНИЕ И ПРОВЕРКА
1. Открой АДРЕС/setup — эта страница подключит бота к Telegram и проверит все ключи.
2. В Telegram открой нового бота из шага 2 и нажми Start. Он ответит: «Это личный бот. Твой Telegram ID: 12345».
3. Добавь это число секретом OWNER_CHAT_ID.
4. Снова открой АДРЕС/setup. Должны быть все ✅.
5. Если где-то ❌ — прочитай, что написано рядом. Чаще всего ключ скопировался не целиком: добавь этот секрет заново. Если не помогает — остановись и покажи мне.
6. Отправь боту /status — он должен ответить отчётом.

ОТЧЁТ МНЕ В КОНЦЕ
— адрес воркера;
— ник бота в Telegram;
— весь текст страницы /setup после второй проверки;
— что не получилось, если что-то не получилось.
Ключей и токенов в отчёте быть не должно.
