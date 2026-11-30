# Dolary Branding

هذا المجلد هو المصدر المركزي لهوية دولاري.

- المصدر الوحيد للهوية: `dolary-master.svg`
- ملفات `docs/dolary/` القديمة للأيقونات والـPWA تبقى كـ generated/compatibility outputs حتى لا تنكسر الروابط القديمة.
- لا تعدّل نسخ WebP/PNG المولدة يدوياً؛ Workflow الخاص بالـBranding يعيد توليدها من `dolary-master.svg`.
- Android assets المرتبطة بالهوية تُحدّث آلياً من نفس المصدر.

لتغيير الهوية مستقبلاً: عدّل `dolary-master.svg` فقط ثم ادفع التعديل إلى `main`. Workflow سيحدّث النسخ المشتقة تلقائياً.
