-- =============================================================================
-- Migration: 0018_formula_hierarchy_and_pdf_quota.sql
-- Purpose: Add additive hierarchy columns (topic, subtopic, tags) to formulas
--          and create formula_pdf_downloads table for per-plan hourly PDF limits.
-- Safety: Strictly additive (ALTER TABLE ADD COLUMN with defaults + CREATE TABLE IF NOT EXISTS).
--         Does not modify, drop, or delete any existing tables, columns, or rows.
-- Target: Cloudflare D1 (SQLite)
-- =============================================================================

ALTER TABLE formulas ADD COLUMN topic TEXT NOT NULL DEFAULT '';
ALTER TABLE formulas ADD COLUMN subtopic TEXT NOT NULL DEFAULT '';
ALTER TABLE formulas ADD COLUMN tags TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS formula_pdf_downloads (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'topic',
  title TEXT NOT NULL DEFAULT '',
  formula_count INTEGER NOT NULL DEFAULT 0,
  created_at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_formula_pdf_downloads_user_time
  ON formula_pdf_downloads(user_id, created_at_ms DESC);
