-- PF-125: a story's embedding, written at approval, for duplicate detection (ADR-055).
-- Nullable with no backfill: stories approved before this, or while no provider offered embeddings,
-- simply have none, and `duplicatePairs` skips a story it cannot compare rather than guessing.
-- No grant is needed — UPDATE on "stories" is table-level (ADR-023), so it covers a new column.
ALTER TABLE "public"."stories" ADD COLUMN "embedding" jsonb;
