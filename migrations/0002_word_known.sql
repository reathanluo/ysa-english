-- 认识 / 不认识: what the learner said when she first met the word.
-- 1 = knew it, 0 = didn't know it, NULL = not marked (words learned before this feature).
ALTER TABLE words ADD COLUMN known INTEGER;
ALTER TABLE words ADD COLUMN marked_at INTEGER;
