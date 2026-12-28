-- Keep commercial plan catalog aligned with the advertiser experience.
UPDATE plans SET
  name = 'الأساسية',
  features_json = '["يظهر على موقع دولاري + تطبيق دولاري","ظهور حسب المحافظة","عرض اسم النشاط ونوعه","صورة الإعلان","إحصائيات المشاهدات والنقرات"]',
  sort_order = 10,
  updated_at = datetime('now')
WHERE id = 'plan-starter';

UPDATE plans SET
  name = 'المميزة',
  features_json = '["يظهر على موقع دولاري + تطبيق دولاري","أولوية ظهور أعلى","استهداف المحافظة والمنطقة","ظهور في أكثر من موضع","صورة الإعلان","إحصائيات متقدمة للمشاهدات والنقرات"]',
  sort_order = 20,
  updated_at = datetime('now')
WHERE id = 'plan-featured';

UPDATE plans SET
  name = 'الاحترافية',
  features_json = '["يظهر على موقع دولاري + تطبيق دولاري","أولوية ظهور قصوى","استهداف دقيق للمحافظة والمنطقة","ظهور في أبرز مواضع الإعلانات","صورة إعلان مميزة","تقارير متقدمة للحملة","أولوية بالتفعيل والإدارة"]',
  sort_order = 30,
  updated_at = datetime('now')
WHERE id = 'plan-premium';