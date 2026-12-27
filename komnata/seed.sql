-- Anastasia's eleven rooms, the secret 12th and the bonus meditation. Audio is added in the admin.
INSERT OR IGNORE INTO meditations (id, title, kind, scene, sort, created_at) VALUES
  ('sost', 'Практика программирования состояния', 'room', 'sost', 1, 0),
  ('lubov', 'Практика любви к себе', 'room', 'lubov', 2, 0),
  ('tibet', 'Тибетская практика с буквой А', 'room', 'tibet', 3, 0),
  ('konc', 'Практика концентрации', 'room', 'konc', 4, 0),
  ('somn', 'Практика «Антисомнение»', 'room', 'somn', 5, 0),
  ('rebenok', 'Практика разговора с внутренним ребёнком', 'room', 'rebenok', 6, 0),
  ('chashi', 'Практика благодарности с тибетскими чашами', 'room', 'chashi', 7, 0),
  ('telo', 'Практика разотождествления с телом', 'room', 'telo', 8, 0),
  ('izobilie', 'Медитация изобилия', 'room', 'izobilie', 9, 0),
  ('doverie', 'Медитация доверия себе и миру', 'room', 'doverie', 10, 0),
  ('opora', 'Медитация внутренней опоры', 'room', 'opora', 11, 0),
  ('secret', 'Тайная 12-я комната', 'secret', 'secret', 12, 0),
  ('bonus', 'Бонусная медитация', 'bonus', 'rassvet', 13, 0);

INSERT OR IGNORE INTO settings (key, value) VALUES ('remind_enabled', '1');
