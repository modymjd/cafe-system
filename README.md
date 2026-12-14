# نظام طلبات الكافيه بالـ QR — أساس مبدئي

**الحالة: عمل غير مكتمل؛ ليس للإنتاج.** لا توجد واجهات أو API أو تسجيل دخول أو مخطط قاعدة بيانات أو migrations بعد. هذا التسليم يحتوي على دالة حساب أولية، وسياسة صلاحيات أولية غير مربوطة بالـ API، واختباراتهما، وملف Docker Compose للبنية المحلية فقط. لم يُنشر شيء على Hostinger.

## المتطلبات
- Node.js 26 LTS موصى به. اختبارات الدالة الحالية تستخدم أيضًا Node.js 24.
- Docker Engine وDocker Compose لتشغيل PostgreSQL وRedis محليًا.
- اتصال بالإنترنت لجلب صور Docker والاعتماديات عند استكمال التطوير.

## اختبار الحساب
من جذر المشروع:
```sh
npm test
```
الحساب الحالي خاص بالأسعار غير الشاملة، ويطبق الخدمة على طلبات المكان فقط، ثم الضريبة على المجموع والخدمة، مع تقريب نصف القرش لأعلى لكل بند. هذه القاعدة **تحتاج اعتماد المحاسب**؛ لا تستخدمها لتحصيل فعلي قبل اعتمادها. لم يُنفّذ نمط الأسعار الشاملة.

## تشغيل بنية التطوير المحلية
1. انسخ `.env.example` إلى `.env`، واستبدل كلمة المرور بكلمة عشوائية قوية. الملف المحلي `.env` مستبعد من Git.
2. من جذر المشروع:
```sh
docker compose --env-file .env -f infra/compose.dev.yaml config
docker compose --env-file .env -f infra/compose.dev.yaml up -d
docker compose --env-file .env -f infra/compose.dev.yaml ps
```
هذه الخدمات داخل شبكة Docker فقط، ولا تفتح PostgreSQL أو Redis للإنترنت. للتوقف دون حذف البيانات:
```sh
docker compose --env-file .env -f infra/compose.dev.yaml down
```
**تحذير:** `down -v` يحذف الـ volumes والبيانات. ملف التطوير ليس إعداد إنتاج؛ لا تعتمد عليه للنشر على Hostinger.

## الهيكل المقصود
`apps/{customer,cashier,admin,api,worker}`، و`packages/{shared,ui,db}`، و`infra`، و`docs`. المجلدات الفارغة محجوزة للتنفيذ اللاحق.

## المطلوب لاستكمال المرحلة الأولى
Express وPrisma وmigrations وقاعدة البيانات، تسجيل الدخول الآمن وRBAC و2FA والجلسات وseed آمن، إعداد التطبيقات، reverse proxy، واختبارات integration حقيقية. يجب تشغيل Docker وفحص الخدمات قبل اعتمادها. ملف PDF والقرارات المفتوحة عن قواعد الدفع والضرائب مطلوبة قبل تثبيت التفاصيل المتأثرة.

## تجربة مخطط قاعدة البيانات — محلي فقط

هذه التعليمات تنشئ مشروع Docker مستقل باسم `qr-cafe-dev-db` للتجربة، ولا تنقل بيانات الحاويات السابقة. تأكد أنك تعمل على بيانات تطوير قابلة للاستبدال، وليس على بيانات إنتاج. PostgreSQL متاح محليًا فقط على المنفذ 5433، وقد يحتاج المنفذ للتغيير إن كان مشغولًا.

```sh
npm install
docker compose -p qr-cafe-dev-db --env-file .env -f infra/compose.dev.yaml -f infra/compose.prisma.dev.yaml up -d
npm run db:validate
npm run db:migrate:dev
npm run db:generate
npm test
```

إعداد Prisma الموجود الآن للتطوير فقط، ولا يتصل إلا بـ localhost:5433. لا يحوي seed أو حسابات افتراضية. لا ترسل ملف `.env` أو كلمة السر لأي شخص. لا تحذف volumes عند الاستكشاف حتى لا تفقد بيانات التطوير.
