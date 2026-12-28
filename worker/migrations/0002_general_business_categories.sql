-- General commercial categories.
-- Keeps advertising independent from exchange-rate businesses.

PRAGMA foreign_keys = OFF;

CREATE TABLE IF NOT EXISTS business_categories (
  slug TEXT PRIMARY KEY,
  name_ar TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0
);

INSERT OR IGNORE INTO business_categories (slug, name_ar, enabled, sort_order) VALUES
  ('clothing', 'ملابس وأزياء', 1, 10),
  ('perfume', 'عطور', 1, 20),
  ('electronics', 'إلكترونيات وموبايلات', 1, 30),
  ('restaurant', 'مطاعم وكافيهات', 1, 40),
  ('beauty', 'تجميل وعناية', 1, 50),
  ('furniture', 'أثاث ومفروشات', 1, 60),
  ('automotive', 'سيارات وخدمات سيارات', 1, 70),
  ('retail', 'متاجر وتجزئة', 1, 80),
  ('services', 'خدمات', 1, 90),
  ('other', 'أخرى', 1, 100);

CREATE INDEX IF NOT EXISTS idx_business_categories_enabled_order
  ON business_categories(enabled, sort_order);

PRAGMA foreign_keys = ON;
