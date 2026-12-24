-- The examples are dated at the contest, 25-27 April 2022.
UPDATE users SET created = 1650873600000 WHERE name IN ('demo', 'demo_neighbour');
UPDATE users SET bio = 'Example posts that show how the demo works.' WHERE name = 'demo';
UPDATE places SET name = 'Iași demo' WHERE id = 1;
UPDATE posts SET created = 1650880800000 + (id % 10) * 3600000 WHERE author_id = (SELECT id FROM users WHERE name = 'demo');
INSERT INTO comments (post_id, author_id, text, created)
  SELECT p.id, p.author_id, 'The town hall has seen this report.', 1650967200000
  FROM posts p JOIN users u ON u.id = p.author_id WHERE u.name = 'demo';
UPDATE posts SET comments = (SELECT COUNT(*) FROM comments WHERE post_id = posts.id);
