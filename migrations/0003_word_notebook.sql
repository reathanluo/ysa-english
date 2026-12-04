-- 生词本 (word notebook): words Ysa saves with ☆. source = 'lesson' (taught in an episode) or 'lookup' (tapped in a story).
ALTER TABLE words ADD COLUMN starred INTEGER NOT NULL DEFAULT 0;
ALTER TABLE words ADD COLUMN source TEXT NOT NULL DEFAULT 'lesson';
