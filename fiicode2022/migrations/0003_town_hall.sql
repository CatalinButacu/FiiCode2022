-- The contest brief: places, residence approval, one admin per place, moderators, photos.
CREATE TABLE places (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  kind TEXT NOT NULL CHECK (kind IN ('county', 'town', 'commune'))
);
INSERT INTO places (id, name, kind) VALUES (1, 'Demo Town', 'town'), (2, 'Iași', 'town'), (3, 'Pașcani', 'town'), (4, 'Miroslava', 'commune');

-- role 'admin' stays the general admin. duty is the work for one place.
ALTER TABLE users ADD COLUMN duty TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN place_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN residence TEXT NOT NULL DEFAULT 'approved';
ALTER TABLE users ADD COLUMN statement TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX one_admin_per_place ON users(place_id) WHERE duty = 'admin';
CREATE INDEX users_place ON users(place_id, residence);

ALTER TABLE posts ADD COLUMN place_id INTEGER NOT NULL DEFAULT 1;
CREATE INDEX posts_place_new ON posts(place_id, created DESC);
CREATE INDEX posts_place_top ON posts(place_id, score DESC, created DESC);

CREATE TABLE photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  data BLOB NOT NULL,
  created INTEGER NOT NULL
);
CREATE INDEX photos_post ON photos(post_id);

-- An example request, so that visitors of the town hall panel see one.
INSERT OR IGNORE INTO users (name, salt, hash, created, residence, statement)
  VALUES ('demo_neighbour', '', '', 1798100000000, 'pending', 'Example street');
