-- Комната медитаций: database schema (Cloudflare D1 / SQLite).
-- Safe to run again: every table is created only if missing.

-- One row per person who opened the app or wrote to the bot. id is the Telegram user id.
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  first_name TEXT NOT NULL DEFAULT '',
  last_name TEXT NOT NULL DEFAULT '',
  username TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  member_ok INTEGER NOT NULL DEFAULT 0,
  member_checked_at INTEGER NOT NULL DEFAULT 0,
  -- minutes east of UTC, taken from the phone when the app opens (Moscow = 180)
  tz_min INTEGER NOT NULL DEFAULT 180,
  -- "19:30" in the person's own time, '' until chosen
  remind_time TEXT NOT NULL DEFAULT '',
  -- on | paused | off
  remind TEXT NOT NULL DEFAULT 'on',
  last_remind TEXT NOT NULL DEFAULT '',
  -- 1 when the person blocked the bot or Anastasia blocked them in the feed
  bot_blocked INTEGER NOT NULL DEFAULT 0,
  feed_blocked INTEGER NOT NULL DEFAULT 0
);

-- Other teachers whose meditations are in the app. Anastasia's own have author_id ''.
CREATE TABLE IF NOT EXISTS authors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '#6F8FB8',
  sort INTEGER NOT NULL DEFAULT 0
);

-- Every meditation is a room. kind: room (in the lists), secret (opens with the 14-day key), bonus (opens with the 10-day lamp).
CREATE TABLE IF NOT EXISTS meditations (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  about TEXT NOT NULL DEFAULT '',
  author_id INTEGER NOT NULL DEFAULT 0,
  kind TEXT NOT NULL DEFAULT 'room',
  -- where it is shown, as in the club: author (авторские), podcast (из подкастов), day (послания на день), other (других авторов)
  section TEXT NOT NULL DEFAULT 'author',
  -- a text practice: read in the app, then «Я сделал практику». Can go together with audio.
  body TEXT NOT NULL DEFAULT '',
  -- which room picture: see src/scenes.ts
  scene TEXT NOT NULL DEFAULT 'izobilie',
  file_id TEXT NOT NULL DEFAULT '',
  file_size INTEGER NOT NULL DEFAULT 0,
  mime TEXT NOT NULL DEFAULT '',
  duration INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT 0
);

-- Audio files Anastasia sent to the bot, waiting to be put on a meditation in the admin.
CREATE TABLE IF NOT EXISTS uploads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL DEFAULT '',
  file_id TEXT NOT NULL,
  file_size INTEGER NOT NULL DEFAULT 0,
  mime TEXT NOT NULL DEFAULT '',
  duration INTEGER NOT NULL DEFAULT 0,
  used INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

-- A circle: a person takes a meditation for N days (0 = without a term).
-- status: active | done (all days, no gaps) | broken (a day was missed) | stopped (left by hand)
CREATE TABLE IF NOT EXISTS circles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  med_id TEXT NOT NULL,
  period INTEGER NOT NULL,
  start_day TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  last_day TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  ended_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS circles_user ON circles (user_id, status);
CREATE INDEX IF NOT EXISTS circles_med ON circles (med_id, status);

-- One row per person, meditation and day it was listened to the end. Days are in the person's own time.
CREATE TABLE IF NOT EXISTS marks (
  user_id INTEGER NOT NULL,
  med_id TEXT NOT NULL,
  day TEXT NOT NULL,
  circle_id INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, med_id, day)
);
CREATE INDEX IF NOT EXISTS marks_day ON marks (day);

-- A reward for a circle finished without gaps. period says which: 7 candle, 10 lamp, 14 key, 21 dawn.
CREATE TABLE IF NOT EXISTS rewards (
  circle_id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  med_id TEXT NOT NULL,
  period INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS rewards_user ON rewards (user_id);

-- Feedback after a practice, shown in the room.
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  med_id TEXT NOT NULL,
  feel TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL DEFAULT '',
  day_label TEXT NOT NULL DEFAULT '',
  hidden INTEGER NOT NULL DEFAULT 0,
  reviewed INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS posts_med ON posts (med_id, created_at);

CREATE TABLE IF NOT EXISTS likes (
  post_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE IF NOT EXISTS reports (
  post_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, user_id)
);

-- Questions to Anastasia: one for every 21-day circle («Рассвет»).
CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  text TEXT NOT NULL,
  answer TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  answered_at INTEGER NOT NULL DEFAULT 0
);

-- A message the bot passed to Anastasia: when she replies to it in the bot, the reply goes back to that person.
CREATE TABLE IF NOT EXISTS relay (
  admin_msg_id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  question_id INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

-- Who opened the app on which day.
CREATE TABLE IF NOT EXISTS visits (
  user_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  PRIMARY KEY (user_id, day)
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
