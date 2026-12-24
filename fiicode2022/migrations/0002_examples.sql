-- Example posts, so that a first visitor sees how the site looks. Nobody can sign in as "demo".
INSERT OR IGNORE INTO users (name, salt, hash, bio, created) VALUES ('demo', '', '', 'Example posts that show how the site works.', 1798100000000);
INSERT INTO posts (author_id, kind, title, text, status, created)
  SELECT id, 'Problem', 'Example: street light is out', 'The light next to the bus stop has been dark for a week.', 'In progress', 1798100000000 FROM users WHERE name = 'demo';
INSERT INTO posts (author_id, kind, title, text, status, created)
  SELECT id, 'Wish', 'Example: bike racks near the library', 'There is no safe place to leave a bike.', 'Seen', 1798100001000 FROM users WHERE name = 'demo';
INSERT INTO posts (author_id, kind, title, text, status, created)
  SELECT id, 'Idea', 'Example: more trees on the main street', 'The pavement is very hot in summer.', 'Sent', 1798100002000 FROM users WHERE name = 'demo';
