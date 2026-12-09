-- Drizzle generated this: the 0011 snapshot recorded the default as the string "0" where the
-- schema produces the number 0, so every db:generate saw a pending change. The database already
-- has this default (0011 created the column with it), so applying it changes nothing.
ALTER TABLE "rate_limit_hits" ALTER COLUMN "hits" SET DEFAULT 0;