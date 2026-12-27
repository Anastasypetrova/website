-- Forever Young Club mini app: database schema (Cloudflare D1 / SQLite).
-- Safe to run again: every table is created only if missing.

-- One row per person who opened the app. id is the Telegram user id.
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  first_name TEXT NOT NULL DEFAULT '',
  last_name TEXT NOT NULL DEFAULT '',
  username TEXT NOT NULL DEFAULT '',
  photo_url TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  member_ok INTEGER NOT NULL DEFAULT 0,
  member_checked_at INTEGER NOT NULL DEFAULT 0,
  blocked INTEGER NOT NULL DEFAULT 0,
  remind INTEGER NOT NULL DEFAULT 1
);

-- Every point a person earns. dir is one of train, food, care, energy.
-- source: action (button on the home screen), challenge (daily check), listen (finished a material).
CREATE TABLE IF NOT EXISTS logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  dir TEXT NOT NULL,
  points INTEGER NOT NULL,
  source TEXT NOT NULL,
  ref TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS logs_user_day ON logs (user_id, day);
CREATE INDEX IF NOT EXISTS logs_day ON logs (day);

CREATE TABLE IF NOT EXISTS challenges (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  rule TEXT NOT NULL DEFAULT '',
  task TEXT NOT NULL DEFAULT '',
  days INTEGER NOT NULL DEFAULT 0,
  dir TEXT NOT NULL DEFAULT 'train',
  points INTEGER NOT NULL DEFAULT 10,
  group_url TEXT NOT NULL DEFAULT '',
  art TEXT NOT NULL DEFAULT 'daily',
  tile TEXT NOT NULL DEFAULT '#F6CDB8',
  open INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS memberships (
  user_id INTEGER NOT NULL,
  challenge_id TEXT NOT NULL,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, challenge_id)
);

-- Library. id is the channel post id, so the "open in channel" link is always known.
-- sec: podcast, live, practice, film, text.  tags: JSON array of hashtags without #.
CREATE TABLE IF NOT EXISTS materials (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  sec TEXT NOT NULL DEFAULT 'podcast',
  kind TEXT NOT NULL DEFAULT 'text',
  tags TEXT NOT NULL DEFAULT '[]',
  dur TEXT NOT NULL DEFAULT '',
  file_id TEXT NOT NULL DEFAULT '',
  file_size INTEGER NOT NULL DEFAULT 0,
  mime TEXT NOT NULL DEFAULT '',
  -- key of the audio file in the private AUDIO bucket (old podcasts uploaded from the export)
  r2_key TEXT NOT NULL DEFAULT '',
  -- YouTube video id when the post is a YouTube link: shown in a player inside the app
  youtube TEXT NOT NULL DEFAULT '',
  pinned INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0,
  is_new INTEGER NOT NULL DEFAULT 0,
  posted_at INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS saved (
  user_id INTEGER NOT NULL,
  material_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, material_id)
);

CREATE TABLE IF NOT EXISTS plays (
  user_id INTEGER NOT NULL,
  material_id INTEGER NOT NULL,
  opened_at INTEGER NOT NULL,
  finished INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, material_id)
);

CREATE TABLE IF NOT EXISTS search_misses (
  q TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  text TEXT NOT NULL,
  reply_to INTEGER,
  created_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  reviewed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS messages_created ON messages (created_at);

CREATE TABLE IF NOT EXISTS reports (
  message_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, user_id)
);

-- Joins and leaves of the paid channel, from the bot's chat_member updates.
CREATE TABLE IF NOT EXISTS member_events (
  user_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Who opened the app on which day (for the "заходили в приложение" chart).
CREATE TABLE IF NOT EXISTS visits (
  user_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  PRIMARY KEY (user_id, day)
);

-- Mirror of the club's discussion group (linked to the channel). The bot is an admin there and
-- receives new messages; older history is loaded from a Telegram export (scripts/import-chat.mjs).
CREATE TABLE IF NOT EXISTS group_msgs (
  msg_id INTEGER PRIMARY KEY,
  user_id INTEGER,
  name TEXT NOT NULL,
  is_author INTEGER NOT NULL DEFAULT 0,
  text TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'text',   -- text, photo, voice, video, video_note, sticker, document, audio, poll, animation
  file_id TEXT,
  mime TEXT,
  dur INTEGER,
  reply_to INTEGER,
  reply_name TEXT,
  reply_text TEXT,
  at INTEGER NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0,
  entities TEXT,                       -- Telegram formatting (bold, links, spoilers…) as JSON
  extra TEXT,                          -- JSON: photo size, file name, poll options, channel post flag…
  album TEXT,                          -- media_group_id: photos sent together
  fwd TEXT,                            -- "forwarded from"
  edited INTEGER NOT NULL DEFAULT 0,
  hist_reacts TEXT                     -- reaction counts from the history export (who reacted is unknown)
);
CREATE INDEX IF NOT EXISTS group_msgs_at ON group_msgs (at);

CREATE TABLE IF NOT EXISTS group_reacts (
  msg_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  emoji TEXT NOT NULL,
  PRIMARY KEY (msg_id, user_id, emoji)
);

CREATE TABLE IF NOT EXISTS group_avatars (
  user_id INTEGER PRIMARY KEY,
  file_id TEXT,
  checked_at INTEGER NOT NULL
);

-- Food diary: what Claude estimated from a member's photo (the photo itself is not stored)
CREATE TABLE IF NOT EXISTS food_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  at INTEGER NOT NULL,
  dish TEXT NOT NULL,
  items TEXT NOT NULL DEFAULT '[]',
  kcal INTEGER NOT NULL DEFAULT 0,
  protein INTEGER NOT NULL DEFAULT 0,
  fat INTEGER NOT NULL DEFAULT 0,
  carbs INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  confidence TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'photo',
  edited INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS food_log_user_day ON food_log (user_id, day);
-- How many recognitions each member used per day (for the daily limit)
CREATE TABLE IF NOT EXISTS food_usage (
  user_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);

-- «Вопрос лично Анастасии»: questions from the app, the bot messages that carried them to admins, and the answers
CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  text TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS questions_user ON questions (user_id, at);
CREATE TABLE IF NOT EXISTS question_msgs (
  chat_id INTEGER NOT NULL,
  msg_id INTEGER NOT NULL,
  question_id INTEGER NOT NULL,
  PRIMARY KEY (chat_id, msg_id)
);
CREATE TABLE IF NOT EXISTS question_replies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question_id INTEGER NOT NULL,
  text TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS question_replies_q ON question_replies (question_id);

-- personal items a member adds to a direction ("моё, что наполняет")
CREATE TABLE IF NOT EXISTS my_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  dir TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS my_items_user ON my_items (user_id);
