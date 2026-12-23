-- Notifications: the fixed texts, who was told what, what each person switched off, and a
-- SIMULATED outbox for email, SMS and push. Nothing is sent: no company is connected.
-- Apply after the permissions migration, under the same migration owner.
--
-- Call souqak.notify() from your own database function, after that function has checked the
-- permission. No app role may call it, so your function needs SECURITY DEFINER and the same owner.
--   PERFORM souqak.notify('shop.order.shipped', order_id, person => shopper_id,
--       vals => jsonb_build_object('number', order_number));
--   PERFORM souqak.notify('vendor.order.new', order_id, business => store_id,
--       permission => 'vendor.order.read', vals => jsonb_build_object('number', order_number));
-- Low stock, for the piece that owns the limit of a product (step: what makes this crossing new):
--   PERFORM souqak.notify('vendor.stock.low', product_id, business => store_id,
--       permission => 'vendor.catalog.read', vals => jsonb_build_object('count', left), step => revision);
--   A supplier: 'supplier.stock.low' with 'supplier.catalog.read'.
-- A later migration adds a kind with one more line in souqak.notification_kinds.
BEGIN;

INSERT INTO souqak.permissions (name, kind) VALUES
    ('shopper.notification.read', 'shopper'),
    ('shopper.notification.write', 'shopper');

-- The places in a text that a value fills, such as {number}.
CREATE FUNCTION souqak.notice_slots(template text) RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT ARRAY(SELECT DISTINCT m[1] COLLATE "C" FROM regexp_matches(template, '\{([^{}]*)\}', 'g') AS m ORDER BY 1)
$$;
REVOKE ALL ON FUNCTION souqak.notice_slots(text) FROM PUBLIC;

-- Every notice comes from this list, in both languages. No words that a person typed: a name or a
-- message is read at its own place after the notice is opened.
CREATE TABLE souqak.notification_kinds (
    -- The first word is the area whose settings show it. 'account' belongs to every area.
    kind text PRIMARY KEY CHECK (kind COLLATE "C"
        ~ '^(account|shop|vendor|supplier|factory|investor)(\.[a-z]+(-[a-z]+)*){2}$'),
    topic text NOT NULL CHECK (topic IN ('orders', 'payments', 'customers', 'messages', 'quotes',
        'production', 'stock', 'offers', 'stores', 'reports', 'team', 'security')),
    -- What opening it leads to.
    subject text NOT NULL CHECK (subject COLLATE "C" ~ '^[a-z]+(-[a-z]+)*$'),
    important boolean NOT NULL,
    -- Where it also goes, until the person chooses.
    email boolean NOT NULL,
    sms boolean NOT NULL,
    push boolean NOT NULL,
    title_ar text NOT NULL CHECK (btrim(title_ar) <> ''),
    title_en text NOT NULL CHECK (btrim(title_en) <> ''),
    text_ar text NOT NULL CHECK (btrim(text_ar) <> ''),
    text_en text NOT NULL CHECK (btrim(text_en) <> ''),
    area text GENERATED ALWAYS AS (split_part(kind, '.', 1)) STORED,
    -- What nobody can switch off: money and safety. Safety also always goes by email.
    fixed text[] GENERATED ALWAYS AS (CASE topic
        WHEN 'payments' THEN ARRAY['on'] WHEN 'security' THEN ARRAY['on', 'email'] ELSE '{}' END) STORED,
    CHECK (souqak.notice_slots(title_ar || title_en) = '{}'),
    CHECK (souqak.notice_slots(text_ar) = souqak.notice_slots(text_en)
        AND souqak.notice_slots(text_en) <@ ARRAY['number', 'amount', 'count', 'percent'])
);

INSERT INTO souqak.notification_kinds
    (kind, topic, subject, important, email, sms, push, title_ar, title_en, text_ar, text_en)
VALUES
    -- To one person, shown in every area.
    ('account.password.changed', 'security', 'account', true, true, true, true,
        'تم تغيير كلمة المرور', 'Password changed',
        'تم تغيير كلمة مرور حسابك. إذا لم تكن أنت، فاستعد حسابك الآن.',
        'Your password was changed. If this was not you, recover your account now.'),
    ('account.email.changed', 'security', 'account', true, true, true, true,
        'تم تغيير البريد الإلكتروني', 'Email address changed',
        'تم تغيير البريد الإلكتروني لحسابك. إذا لم تكن أنت، فتواصل مع الدعم.',
        'The email address of your account was changed. If this was not you, contact support.'),
    ('account.phone.changed', 'security', 'account', true, true, true, true,
        'تم تغيير رقم الجوال', 'Phone number changed',
        'تم تغيير رقم الجوال في حسابك. إذا لم تكن أنت، فتواصل مع الدعم.',
        'The phone number of your account was changed. If this was not you, contact support.'),
    ('account.sign-in.new', 'security', 'account', true, true, false, true,
        'تسجيل دخول جديد', 'New sign-in',
        'تم تسجيل الدخول إلى حسابك من جهاز جديد. إذا لم تكن أنت، فغيّر كلمة المرور.',
        'A new device signed in to your account. If this was not you, change your password.'),
    ('account.two-step.on', 'security', 'account', false, true, false, true,
        'تم تفعيل التحقق بخطوتين', 'Two-step sign-in is on',
        'أصبح تسجيل الدخول إلى حسابك يحتاج إلى رمز إضافي.',
        'Signing in to your account now needs an extra code.'),
    ('account.two-step.off', 'security', 'account', true, true, true, true,
        'تم إيقاف التحقق بخطوتين', 'Two-step sign-in is off',
        'لم يعد تسجيل الدخول يحتاج إلى رمز إضافي. إذا لم تكن أنت، فغيّر كلمة المرور.',
        'Signing in no longer needs an extra code. If this was not you, change your password.'),
    ('account.key.created', 'security', 'account', true, true, false, true,
        'مفتاح وصول جديد', 'New access key',
        'تم إنشاء مفتاح وصول جديد من حسابك. إذا لم تكن أنت، فألغه الآن.',
        'A new access key was created from your account. If this was not you, cancel it now.'),
    ('account.team.invited', 'team', 'invitation', true, true, false, true,
        'دعوة إلى فريق متجر', 'Invitation to a store team',
        'وصلتك دعوة للانضمام إلى فريق متجر على سوقك.',
        'You were invited to join the team of a store on Souqak.'),
    ('account.team.changed', 'team', 'team', false, true, false, true,
        'تغيّرت صلاحياتك', 'Your access changed',
        'تغيّر ما يمكنك فعله في أحد المتاجر.',
        'What you can do in one of your stores has changed.'),
    ('account.team.removed', 'team', 'team', false, true, false, true,
        'لم تعد في الفريق', 'Removed from a team',
        'لم تعد عضوًا في فريق أحد المتاجر.',
        'You are no longer on the team of one of your stores.'),
    ('account.application.received', 'stores', 'application', false, true, false, true,
        'استلمنا طلب متجرك', 'Store application received',
        'استلمنا طلب فتح متجرك وسنراجعه قريبًا.',
        'We received your store application and will review it soon.'),
    ('account.application.approved', 'stores', 'application', true, true, false, true,
        'تمت الموافقة على متجرك', 'Your store was approved',
        'تمت الموافقة على طلبك. يمكنك الآن إعداد متجرك.',
        'Your application was approved. You can now set up your store.'),
    ('account.application.declined', 'stores', 'application', true, true, false, true,
        'لم تتم الموافقة على طلبك', 'Application not approved',
        'لم تتم الموافقة على طلب فتح متجرك. افتح الطلب لمعرفة السبب.',
        'Your store application was not approved. Open it to see why.'),
    ('account.application.incomplete', 'stores', 'application', true, true, false, true,
        'طلبك يحتاج إلى استكمال', 'Your application needs more',
        'نحتاج إلى معلومات أو مستندات إضافية لطلب متجرك.',
        'We need more information or documents for your store application.'),
    ('account.support.replied', 'messages', 'support-request', false, true, false, true,
        'رد من الدعم', 'Reply from support',
        'وصلك رد جديد على طلب الدعم.',
        'You have a new reply to your support request.'),

    -- To the shopper.
    ('shop.order.placed', 'orders', 'order', true, true, false, true,
        'تم استلام طلبك', 'Order received',
        'استلمنا طلبك رقم {number}.', 'We received your order {number}.'),
    ('shop.order.confirmed', 'orders', 'order', false, false, false, true,
        'تم تأكيد الطلب', 'Order confirmed',
        'أكّد المتجر طلبك رقم {number}.', 'The store confirmed your order {number}.'),
    ('shop.order.declined', 'orders', 'order', true, true, false, true,
        'لم يُقبل الطلب', 'Order declined',
        'لم يتمكن المتجر من قبول طلبك رقم {number}.', 'The store could not accept your order {number}.'),
    ('shop.order.shipped', 'orders', 'order', false, true, false, true,
        'تم شحن الطلب', 'Order shipped',
        'تم شحن طلبك رقم {number}.', 'Your order {number} was shipped.'),
    ('shop.order.delivered', 'orders', 'order', false, true, false, true,
        'تم تسليم الطلب', 'Order delivered',
        'تم تسليم طلبك رقم {number}.', 'Your order {number} was delivered.'),
    ('shop.order.cancelled', 'orders', 'order', true, true, false, true,
        'تم إلغاء الطلب', 'Order cancelled',
        'تم إلغاء طلبك رقم {number}.', 'Your order {number} was cancelled.'),
    ('shop.return.approved', 'orders', 'return', false, true, false, true,
        'تمت الموافقة على الإرجاع', 'Return approved',
        'وافق المتجر على الإرجاع من طلبك رقم {number}.', 'The store approved your return from order {number}.'),
    ('shop.return.declined', 'orders', 'return', false, true, false, true,
        'لم يُقبل الإرجاع', 'Return declined',
        'لم يوافق المتجر على الإرجاع من طلبك رقم {number}.', 'The store declined your return from order {number}.'),
    ('shop.payment.received', 'payments', 'order', false, true, false, true,
        'تم استلام الدفع', 'Payment received',
        'استلمنا {amount} لطلبك رقم {number}.', 'We received {amount} for your order {number}.'),
    ('shop.payment.failed', 'payments', 'order', true, true, false, true,
        'فشلت عملية الدفع', 'Payment failed',
        'لم تكتمل عملية الدفع لطلبك رقم {number}. يمكنك المحاولة مرة أخرى.',
        'The payment for your order {number} did not go through. You can try again.'),
    ('shop.refund.sent', 'payments', 'order', true, true, false, true,
        'تم رد المبلغ', 'Refund sent',
        'تم رد {amount} عن طلبك رقم {number}.', '{amount} was refunded for your order {number}.'),
    ('shop.message.new', 'messages', 'conversation', false, false, false, true,
        'رسالة جديدة', 'New message',
        'وصلتك رسالة جديدة من متجر.', 'You have a new message from a store.'),
    ('shop.review.answered', 'messages', 'review', false, false, false, true,
        'رد على تقييمك', 'Reply to your review',
        'رد المتجر على تقييمك.', 'The store replied to your review.'),
    ('shop.offer.new', 'offers', 'offer', false, false, false, false,
        'عرض جديد', 'New offer',
        'يوجد عرض جديد قد يناسبك.', 'There is a new offer you may like.'),
    ('shop.offer.cheaper', 'offers', 'product', false, false, false, false,
        'انخفض سعر منتج محفوظ', 'A saved product is cheaper',
        'انخفض سعر أحد المنتجات التي حفظتها.', 'The price of a product you saved went down.'),
    ('shop.offer.back', 'offers', 'product', false, false, false, false,
        'منتج محفوظ متوفر من جديد', 'A saved product is back',
        'أصبح أحد المنتجات التي حفظتها متوفرًا من جديد.', 'A product you saved is in stock again.'),

    -- To the members of a store.
    ('vendor.order.new', 'orders', 'order', true, true, true, true,
        'طلب جديد', 'New order',
        'تم استلام طلب جديد رقم {number}.', 'A new order was received: {number}.'),
    ('vendor.order.confirmed', 'orders', 'order', true, false, true, true,
        'تم تأكيد الطلب', 'Order confirmed',
        'تم تأكيد الطلب رقم {number}.', 'Order {number} was confirmed.'),
    ('vendor.order.shipped', 'orders', 'order', false, false, false, true,
        'تم شحن الطلب', 'Order shipped',
        'تم شحن الطلب رقم {number}.', 'Order {number} was shipped.'),
    ('vendor.order.delivered', 'orders', 'order', false, false, false, true,
        'تم تسليم الطلب', 'Order delivered',
        'تم تسليم الطلب رقم {number}.', 'Order {number} was delivered.'),
    ('vendor.order.cancelled', 'orders', 'order', true, true, false, true,
        'تم إلغاء الطلب', 'Order cancelled',
        'تم إلغاء الطلب رقم {number}.', 'Order {number} was cancelled.'),
    ('vendor.return.new', 'customers', 'return', false, true, false, true,
        'طلب إرجاع جديد', 'New return request',
        'طلب عميل الإرجاع من الطلب رقم {number}.', 'A customer asked to return items from order {number}.'),
    ('vendor.review.new', 'customers', 'review', false, false, false, true,
        'تقييم أو مراجعة جديدة', 'New rating or review',
        'أضاف عميل تقييمًا جديدًا.', 'A customer left a new review.'),
    ('vendor.message.new', 'customers', 'conversation', false, true, false, true,
        'رسالة من عميل', 'Message from a customer',
        'وصلك استفسار جديد من عميل.', 'A customer sent you a new message.'),
    ('vendor.payment.received', 'payments', 'order', true, true, true, false,
        'تم استلام دفعة', 'Payment received',
        'تم استلام دفعة بقيمة {amount}.', 'A payment of {amount} was received.'),
    ('vendor.payment.failed', 'payments', 'order', false, true, false, true,
        'فشل عملية الدفع', 'Payment failed',
        'لم تكتمل عملية الدفع للطلب رقم {number}.', 'The payment for order {number} did not go through.'),
    ('vendor.refund.sent', 'payments', 'order', false, true, false, true,
        'تم رد مبلغ إلى عميل', 'Refund sent to a customer',
        'تم رد {amount} عن الطلب رقم {number}.', '{amount} was refunded for order {number}.'),
    ('vendor.payout.sent', 'payments', 'payout', false, true, false, true,
        'تحويل الأرباح إلى حسابك', 'Earnings sent to your account',
        'تم تحويل {amount} إلى حسابك.', '{amount} was sent to your account.'),
    ('vendor.payout.failed', 'payments', 'payout', true, true, false, true,
        'لم تصل الأرباح إلى حسابك', 'Earnings not sent',
        'لم يكتمل تحويل {amount} إلى حسابك.', '{amount} could not be sent to your account.'),
    ('vendor.quote.received', 'quotes', 'quote', true, true, false, true,
        'وصل عرض سعر', 'Quote received',
        'أرسل مورد عرض سعر جديدًا.', 'A supplier sent you a new quote.'),
    ('vendor.quote.revised', 'quotes', 'quote', false, true, false, true,
        'تم تحديث عرض السعر', 'Quote updated',
        'حدّث المورد عرض السعر.', 'The supplier updated the quote.'),
    ('vendor.quote.declined', 'quotes', 'quote', false, true, false, true,
        'اعتذر المورد', 'Quote request declined',
        'اعتذر المورد عن تقديم عرض سعر.', 'The supplier declined to send a quote.'),
    ('vendor.purchase.confirmed', 'orders', 'purchase', false, true, false, true,
        'أكّد المورد طلبك', 'Supplier order confirmed',
        'أكّد المورد طلبك رقم {number}.', 'The supplier confirmed your order {number}.'),
    ('vendor.purchase.declined', 'orders', 'purchase', true, true, false, true,
        'لم يقبل المورد طلبك', 'Supplier order declined',
        'لم يقبل المورد طلبك رقم {number}.', 'The supplier declined your order {number}.'),
    ('vendor.purchase.shipped', 'orders', 'purchase', false, true, false, true,
        'شحن المورد طلبك', 'Supplier order shipped',
        'شحن المورد طلبك رقم {number}.', 'The supplier shipped your order {number}.'),
    ('vendor.stock.low', 'stock', 'product', true, true, false, true,
        'مخزون منخفض', 'Low stock',
        'الكمية المتبقية من أحد منتجاتك: {count}.', 'Quantity left of one of your products: {count}.'),
    ('vendor.team.joined', 'team', 'team', false, false, false, true,
        'عضو جديد في الفريق', 'New team member',
        'انضم عضو جديد إلى فريق المتجر.', 'A new member joined the store team.'),
    ('vendor.investor.enquiry', 'messages', 'conversation', false, true, false, true,
        'استفسار من مستثمر', 'Enquiry from an investor',
        'أرسل مستثمر استفسارًا عن متجرك.', 'An investor asked about your store.'),

    -- To the members of a supplier. 'production' is what they ordered from a factory.
    ('supplier.quote.requested', 'quotes', 'quote', true, true, false, true,
        'طلب عرض سعر جديد', 'New quote request',
        'أرسل تاجر طلب عرض سعر جديدًا.', 'A trader asked you for a quote.'),
    ('supplier.quote.accepted', 'quotes', 'quote', true, true, false, true,
        'تم قبول عرض السعر', 'Quote accepted',
        'قبل التاجر عرض السعر.', 'The trader accepted your quote.'),
    ('supplier.quote.declined', 'quotes', 'quote', false, true, false, true,
        'لم يُقبل عرض السعر', 'Quote declined',
        'لم يقبل التاجر عرض السعر.', 'The trader declined your quote.'),
    ('supplier.order.new', 'orders', 'order', true, true, true, true,
        'طلب جديد', 'New order',
        'تم استلام طلب جديد رقم {number}.', 'A new order was received: {number}.'),
    ('supplier.order.cancelled', 'orders', 'order', true, true, false, true,
        'تم إلغاء الطلب', 'Order cancelled',
        'تم إلغاء الطلب رقم {number}.', 'Order {number} was cancelled.'),
    ('supplier.message.new', 'messages', 'conversation', false, true, false, true,
        'رسالة جديدة', 'New message',
        'وصلتك رسالة جديدة.', 'You have a new message.'),
    ('supplier.payment.received', 'payments', 'order', true, true, true, false,
        'تم استلام دفعة', 'Payment received',
        'تم استلام دفعة بقيمة {amount}.', 'A payment of {amount} was received.'),
    ('supplier.payout.sent', 'payments', 'payout', false, true, false, true,
        'تحويل الأرباح إلى حسابك', 'Earnings sent to your account',
        'تم تحويل {amount} إلى حسابك.', '{amount} was sent to your account.'),
    ('supplier.payout.failed', 'payments', 'payout', true, true, false, true,
        'لم تصل الأرباح إلى حسابك', 'Earnings not sent',
        'لم يكتمل تحويل {amount} إلى حسابك.', '{amount} could not be sent to your account.'),
    ('supplier.stock.low', 'stock', 'product', true, true, false, true,
        'مخزون منخفض', 'Low stock',
        'الكمية المتبقية من أحد منتجاتك: {count}.', 'Quantity left of one of your products: {count}.'),
    ('supplier.production.quoted', 'production', 'manufacturing', true, true, false, true,
        'عرض سعر من مصنع', 'Quote from a factory',
        'أرسل المصنع عرض سعر لطلب التصنيع رقم {number}.', 'The factory sent a quote for request {number}.'),
    ('supplier.production.declined', 'production', 'manufacturing', true, true, false, true,
        'لم يقبل المصنع الطلب', 'Request declined by the factory',
        'لم يقبل المصنع طلب التصنيع رقم {number}.', 'The factory declined request {number}.'),
    ('supplier.production.started', 'production', 'manufacturing', false, false, false, true,
        'بدأ التصنيع', 'Production started',
        'بدأ المصنع العمل على الطلب رقم {number}.', 'The factory started work on request {number}.'),
    ('supplier.production.progress', 'production', 'manufacturing', false, false, false, true,
        'تقدّم التصنيع', 'Production progress',
        'اكتمل {percent} من الطلب رقم {number}.', '{percent} of request {number} is complete.'),
    ('supplier.production.handed-over', 'production', 'manufacturing', true, true, false, true,
        'سلّم المصنع دفعة', 'Batch handed over',
        'سلّم المصنع دفعة من الطلب رقم {number}. أكّد الاستلام بعد فحصها.',
        'The factory handed over a batch of request {number}. Confirm it after checking.'),

    -- To the members of a factory.
    ('factory.request.new', 'production', 'manufacturing', true, true, false, true,
        'طلب تصنيع جديد', 'New manufacturing request',
        'وصل طلب تصنيع جديد رقم {number}.', 'A new manufacturing request arrived: {number}.'),
    ('factory.request.cancelled', 'production', 'manufacturing', true, true, false, true,
        'تم إلغاء طلب التصنيع', 'Manufacturing request cancelled',
        'تم إلغاء طلب التصنيع رقم {number}.', 'Manufacturing request {number} was cancelled.'),
    ('factory.quote.accepted', 'quotes', 'manufacturing', true, true, false, true,
        'تم قبول عرض السعر', 'Quote accepted',
        'قُبل عرض السعر لطلب التصنيع رقم {number}.', 'Your quote for request {number} was accepted.'),
    ('factory.quote.declined', 'quotes', 'manufacturing', false, true, false, true,
        'لم يُقبل عرض السعر', 'Quote declined',
        'لم يُقبل عرض السعر لطلب التصنيع رقم {number}.', 'Your quote for request {number} was declined.'),
    ('factory.production.started', 'production', 'manufacturing', false, false, false, true,
        'طلب قيد التصنيع', 'Request in production',
        'بدأ تصنيع الطلب رقم {number}.', 'Production of request {number} started.'),
    ('factory.production.finished', 'production', 'manufacturing', false, false, false, true,
        'طلب مكتمل', 'Request complete',
        'اكتمل تصنيع الطلب رقم {number}.', 'Production of request {number} is complete.'),
    ('factory.batch.received', 'production', 'manufacturing', false, true, false, true,
        'تم تأكيد الاستلام', 'Receipt confirmed',
        'تم تأكيد استلام دفعة من الطلب رقم {number}.', 'A batch of request {number} was confirmed as received.'),
    ('factory.message.new', 'messages', 'conversation', false, true, false, true,
        'رسالة جديدة', 'New message',
        'وصلتك رسالة جديدة.', 'You have a new message.'),
    ('factory.payment.received', 'payments', 'manufacturing', true, true, true, false,
        'تم استلام دفعة', 'Payment received',
        'تم استلام دفعة بقيمة {amount}.', 'A payment of {amount} was received.'),
    ('factory.stock.low', 'stock', 'product', true, true, false, true,
        'مخزون منخفض', 'Low stock',
        'الكمية المتبقية من أحد منتجاتك: {count}.', 'Quantity left of one of your products: {count}.'),

    -- To the members of an investor.
    ('investor.store.growth', 'stores', 'store', false, false, false, true,
        'ارتفع نمو متجر', 'Store growth is up',
        'ارتفع نمو متجر في قائمتك بنسبة {percent}.', 'A store on your list grew by {percent}.'),
    ('investor.store.added', 'stores', 'store', false, false, false, true,
        'متجر جديد', 'New store',
        'تمت إضافة متجر جديد إلى قائمتك.', 'A store was added to your list.'),
    ('investor.store.removed', 'stores', 'store', false, true, false, true,
        'متجر لم يعد معروضًا', 'Store no longer listed',
        'لم يعد أحد المتاجر في قائمتك معروضًا للمستثمرين.', 'A store on your list is no longer shown to investors.'),
    ('investor.opportunity.new', 'stores', 'store', false, false, false, true,
        'فرصة جديدة', 'New opportunity',
        'أضيف متجر جديد إلى الفرص.', 'A new store was added to the opportunities.'),
    ('investor.message.new', 'messages', 'conversation', false, true, false, true,
        'رسالة جديدة', 'New message',
        'وصلتك رسالة جديدة من متجر.', 'You have a new message from a store.'),
    ('investor.report.ready', 'reports', 'report', false, true, false, true,
        'تقرير جديد', 'New report',
        'تقرير الأداء الأسبوعي جاهز.', 'Your weekly performance report is ready.');

-- One row for each person who is told, so that each has an own read state.
CREATE TABLE souqak.notifications (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    -- The order of the list. It stays inside: it would tell how many notices Souqak sends.
    seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
    person_id text NOT NULL REFERENCES souqak.identities,
    -- Told as a member of this business, for as long as they hold this permission there.
    -- Both are empty when it is about the person's own account or shopping.
    merchant_id text REFERENCES souqak.stores,
    permission text REFERENCES souqak.permissions,
    kind text NOT NULL REFERENCES souqak.notification_kinds,
    subject_id text NOT NULL CHECK (subject_id COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$'),
    vals jsonb NOT NULL,
    step text NOT NULL CHECK (step COLLATE "C" ~ '^[A-Za-z0-9:._-]{0,128}$'),
    caused_by text NOT NULL,
    at timestamptz NOT NULL,
    read_at timestamptz,
    CHECK ((merchant_id IS NULL) = (permission IS NULL)),
    -- The same step saves a notice once, however often it runs.
    UNIQUE NULLS NOT DISTINCT (person_id, merchant_id, kind, subject_id, step)
)
-- Marking changes only read_at, which no index names. With room left in each page PostgreSQL then
-- rewrites no index: marking 20,000 took a fifth of the time (embedded database, 23 December 2026).
WITH (fillfactor = 50);
CREATE INDEX notifications_by_person ON souqak.notifications (person_id, seq DESC);

CREATE TABLE souqak.notification_settings (
    person_id text PRIMARY KEY REFERENCES souqak.identities,
    revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
    -- Do not disturb, on the clock of Riyadh.
    quiet boolean NOT NULL DEFAULT false,
    quiet_from time NOT NULL DEFAULT '22:00',
    quiet_to time NOT NULL DEFAULT '07:00',
    CHECK (quiet_from <> quiet_to)
);
CREATE TABLE souqak.notification_choices (
    person_id text NOT NULL REFERENCES souqak.notification_settings,
    kind text NOT NULL REFERENCES souqak.notification_kinds,
    -- Empty: the person did not choose, so the starting value counts.
    enabled boolean,
    email boolean,
    sms boolean,
    push boolean,
    PRIMARY KEY (person_id, kind)
);

-- SIMULATED. It stands in for the email, SMS and push companies. A real sender would read the rows
-- that are due and look the address up, because accounts keep only a digest of it.
CREATE TABLE souqak.simulated_outbox (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    notification_id uuid NOT NULL REFERENCES souqak.notifications,
    channel text NOT NULL CHECK (channel IN ('email', 'sms', 'push')),
    person_id text NOT NULL REFERENCES souqak.identities,
    title_ar text NOT NULL,
    title_en text NOT NULL,
    text_ar text NOT NULL,
    text_en text NOT NULL,
    at timestamptz NOT NULL,
    -- Later than `at` when the person is not to be disturbed.
    send_after timestamptz NOT NULL,
    UNIQUE (notification_id, channel)
);

ALTER TABLE souqak.notification_kinds ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.notification_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.notification_choices ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.simulated_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.notification_kinds, souqak.notifications, souqak.notification_settings,
    souqak.notification_choices, souqak.simulated_outbox
    FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;

-- What counts for one person: their choice, else the starting value. What is fixed stays on.
CREATE FUNCTION souqak.notification_choices_of(person text)
RETURNS TABLE (kind text, enabled boolean, email boolean, sms boolean, push boolean)
LANGUAGE sql STABLE AS $$
    SELECT k.kind, 'on' = ANY(k.fixed) OR coalesce(c.enabled, true),
        'email' = ANY(k.fixed) OR coalesce(c.email, k.email), coalesce(c.sms, k.sms), coalesce(c.push, k.push)
    FROM souqak.notification_kinds k
    LEFT JOIN souqak.notification_choices c ON c.kind = k.kind AND c.person_id = person
$$;

-- A notice raised in the quiet hours waits until they end.
CREATE FUNCTION souqak.after_quiet_hours(moment timestamptz, starts time, ends time) RETURNS timestamptz
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE
        WHEN starts < ends AND l.clock >= starts AND l.clock < ends
            OR starts > ends AND l.clock < ends THEN (l.day + ends) AT TIME ZONE 'Asia/Riyadh'
        WHEN starts > ends AND l.clock >= starts THEN (l.day + 1 + ends) AT TIME ZONE 'Asia/Riyadh'
        ELSE moment END
    FROM (SELECT (moment AT TIME ZONE 'Asia/Riyadh')::date AS day,
                 (moment AT TIME ZONE 'Asia/Riyadh')::time AS clock) l
$$;

-- Arabic text isolates each value, so that 12% or A-12 is not shown the wrong way round.
CREATE FUNCTION souqak.notice_text(template text, vals jsonb, arabic boolean) RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT replace(replace(replace(replace(template,
        '{number}', opening || coalesce(vals->>'number', '') || closing),
        '{count}', opening || coalesce(vals->>'count', '') || closing),
        '{percent}', opening || coalesce(vals->>'percent', '') || '%' || closing),
        '{amount}', CASE WHEN arabic THEN opening || money || closing || ' ر.س' ELSE 'SAR ' || money END)
    FROM (SELECT CASE WHEN arabic THEN chr(8294) ELSE '' END AS opening,
                 CASE WHEN arabic THEN chr(8297) ELSE '' END AS closing,
                 coalesce(to_char((vals #>> '{amount,minor}')::bigint / 100.0,
                     'FM99,999,999,999,999,990.00'), '') AS money) v
$$;

-- Saves one notice for a person, or for each active member of a business who holds the permission,
-- and returns how many were new. It is part of the step that calls it: both are saved or neither is.
--   subject   the id of what opening it leads to. The kind says whether that is an order, a quote...
--   person    who is told, for the kinds 'account.' and 'shop.'
--   business, permission
--             for the other kinds: everyone there who holds the permission now, or only `person`
--             among them. They must still hold it to see the notice.
--   vals      exactly the values that the text of this kind has a place for:
--             number '1243' · amount {"minor":12000,"currency":"SAR"} · count 3 · percent 12
--   step      only when the same kind can happen again to the same subject: a message id or a revision
-- A mistake in the call raises, so that the test of the calling piece finds it.
CREATE FUNCTION souqak.notify(
    kind text, subject text, person text DEFAULT NULL, business text DEFAULT NULL,
    permission text DEFAULT NULL, vals jsonb DEFAULT '{}', step text DEFAULT ''
) RETURNS integer
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    k souqak.notification_kinds%ROWTYPE;
    moment timestamptz := clock_timestamp();
    saved integer;
BEGIN
    SELECT * INTO k FROM souqak.notification_kinds x WHERE x.kind = notify.kind;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Unknown notification kind: %', kind USING ERRCODE = '22023';
    END IF;
    IF (CASE WHEN k.area IN ('account', 'shop')
            THEN person IS NOT NULL AND business IS NULL AND permission IS NULL
            ELSE EXISTS (SELECT FROM souqak.stores s, souqak.permissions p
                WHERE s.id = business AND p.name = notify.permission AND p.kind = 'business')
        END) IS NOT TRUE THEN
        RAISE EXCEPTION 'Notification % needs %', kind, CASE WHEN k.area IN ('account', 'shop')
            THEN 'one person' ELSE 'a known business and business permission' END USING ERRCODE = '22023';
    END IF;
    IF ARRAY(SELECT v.name COLLATE "C" FROM jsonb_object_keys(vals) AS v(name) ORDER BY 1)
        <> souqak.notice_slots(k.text_en) THEN
        RAISE EXCEPTION 'Notification % needs exactly these values: %', kind, souqak.notice_slots(k.text_en)
            USING ERRCODE = '22023';
    END IF;
    IF ((NOT vals ? 'number' OR vals->>'number' COLLATE "C" ~ '^[A-Za-z0-9-]{1,40}$')
        AND (NOT vals ? 'count' OR vals->>'count' ~ '^[0-9]{1,9}$')
        AND (NOT vals ? 'percent' OR vals->>'percent' ~ '^-?[0-9]{1,6}$')
        AND (NOT vals ? 'amount' OR vals #>> '{amount,minor}' ~ '^[0-9]{1,16}$' AND vals->'amount'
            = jsonb_build_object('minor', vals #> '{amount,minor}', 'currency', 'SAR'))) IS NOT TRUE THEN
        RAISE EXCEPTION 'Notification % has a wrong value', kind USING ERRCODE = '22023';
    END IF;

    WITH receivers AS (
        SELECT notify.person AS id WHERE business IS NULL
        UNION ALL
        SELECT m.user_id FROM souqak.memberships m
        WHERE m.merchant_id = business AND m.active AND notify.permission = ANY(m.permissions)
          AND (notify.person IS NULL OR m.user_id = notify.person)
    ), told AS (
        INSERT INTO souqak.notifications AS n
            (person_id, merchant_id, permission, kind, subject_id, vals, step, caused_by, at)
        SELECT r.id, business, notify.permission, k.kind, subject, notify.vals, notify.step,
            coalesce(souqak.request_user(), session_user::text), moment
        FROM receivers r JOIN LATERAL souqak.notification_choices_of(r.id) c ON c.kind = k.kind
        WHERE c.enabled
        -- One order for everybody, so that two runs of the same step cannot block each other.
        ORDER BY r.id
        ON CONFLICT DO NOTHING
        RETURNING n.id, n.person_id
    ), queued AS (
        INSERT INTO souqak.simulated_outbox
            (notification_id, channel, person_id, title_ar, title_en, text_ar, text_en, at, send_after)
        SELECT t.id, w.channel, t.person_id, k.title_ar, k.title_en,
            souqak.notice_text(k.text_ar, notify.vals, true), souqak.notice_text(k.text_en, notify.vals, false),
            moment,
            -- Safety does not wait.
            CASE WHEN q.quiet AND k.topic <> 'security'
                THEN souqak.after_quiet_hours(moment, q.quiet_from, q.quiet_to) ELSE moment END
        FROM told t JOIN LATERAL souqak.notification_choices_of(t.person_id) c ON c.kind = k.kind
        LEFT JOIN souqak.notification_settings q ON q.person_id = t.person_id
        CROSS JOIN LATERAL (VALUES ('email', c.email), ('sms', c.sms), ('push', c.push)) AS w(channel, wanted)
        WHERE w.wanted
    )
    SELECT count(*) INTO saved FROM told;
    RETURN saved;
END
$$;

-- No grant on these. With one on notify, any route could tell any person anything from the list.
REVOKE ALL ON FUNCTION souqak.notification_choices_of(text), souqak.after_quiet_hours(timestamptz, time, time),
    souqak.notice_text(text, jsonb, boolean), souqak.notify(text, text, text, text, text, jsonb, text) FROM PUBLIC;

-- Reading and settings.
--
-- There is one bell without a business (the shop) and one for each business. A business bell shows
-- the notices whose permission the person still holds there, and the notices of their own account.

CREATE TABLE souqak.notification_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    person_id text NOT NULL REFERENCES souqak.identities,
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    -- What the person asked to change.
    changes jsonb NOT NULL
);
ALTER TABLE souqak.notification_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.notification_history FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;

-- The names the person holds in this business now. Null: a business where they hold none, so the
-- bell is refused. souqak.allowed() is true only for the business the request acts for.
CREATE FUNCTION souqak.bell_rights(business text) RETURNS text[]
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    held text[];
BEGIN
    IF business IS NULL THEN
        RETURN '{}';
    END IF;
    SELECT array_agg(n.name) INTO held
    FROM souqak.memberships m CROSS JOIN LATERAL unnest(m.permissions) AS n(name)
    WHERE m.user_id = souqak.request_user() AND m.merchant_id = business
        AND souqak.allowed(business, n.name);
    RETURN held;
END
$$;

-- The notices of one bell. Without a SET clause, so that the planner can use the indexes.
CREATE FUNCTION souqak.bell(business text, rights text[]) RETURNS SETOF souqak.notifications
LANGUAGE sql STABLE AS $$
    SELECT n.* FROM souqak.notifications n
    WHERE n.person_id = (SELECT souqak.request_user()) AND CASE
        WHEN business IS NULL THEN n.merchant_id IS NULL
        ELSE n.merchant_id = business AND n.permission = ANY(rights)
            OR n.merchant_id IS NULL AND n.kind LIKE 'account.%' END
$$;

CREATE FUNCTION souqak.unread_count(business text, rights text[]) RETURNS bigint
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT count(*) FROM souqak.bell(business, rights) b WHERE b.read_at IS NULL
$$;

CREATE FUNCTION souqak.list_notifications(
    business text, wanted_topic text, wanted_state text, since timestamptz, before_id uuid, most integer
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    rights text[];
    edge bigint;
    size integer := least(greatest(coalesce(most, 20), 1), 50);
    answer jsonb;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.notification.read') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    rights := souqak.bell_rights(business);
    IF rights IS NULL THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    IF before_id IS NOT NULL THEN
        SELECT b.seq INTO edge FROM souqak.bell(business, rights) b WHERE b.id = before_id;
        IF NOT FOUND THEN
            RETURN '{"outcome":"missing"}';
        END IF;
    END IF;
    -- The page is picked first. The texts are written for its rows only, not for every notice.
    WITH page AS (
        SELECT b.* FROM souqak.bell(business, rights) b
        WHERE (edge IS NULL OR b.seq < edge)
            AND (wanted_topic IS NULL
                OR b.kind IN (SELECT t.kind FROM souqak.notification_kinds t WHERE t.topic = wanted_topic))
            AND (wanted_state IS NULL OR (b.read_at IS NULL) = (wanted_state = 'unread'))
            AND (since IS NULL OR b.at >= since)
        ORDER BY b.seq DESC LIMIT size + 1
    ), numbered AS (
        SELECT row_number() OVER (ORDER BY p.seq DESC) AS place, p.* FROM page p
    )
    SELECT jsonb_build_object('outcome', 'ok',
        'items', coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'topic', k.topic,
            'important', k.important, 'titleAr', k.title_ar, 'titleEn', k.title_en,
            'textAr', souqak.notice_text(k.text_ar, p.vals, true),
            'textEn', souqak.notice_text(k.text_en, p.vals, false),
            'at', to_char(p.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'read', p.read_at IS NOT NULL) ORDER BY p.place) FILTER (WHERE p.place <= size), '[]'),
        -- Given back as "before" for the next page. Null on the last one.
        'next', CASE WHEN count(*) > size THEN (array_agg(p.id ORDER BY p.place))[size] END,
        'unread', souqak.unread_count(business, rights))
    INTO answer FROM numbered p JOIN souqak.notification_kinds k ON k.kind = p.kind;
    RETURN answer;
END
$$;

CREATE FUNCTION souqak.count_notifications(business text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    rights text[];
BEGIN
    IF NOT souqak.shopper_allowed('shopper.notification.read') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    rights := souqak.bell_rights(business);
    IF rights IS NULL THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'unread', souqak.unread_count(business, rights));
END
$$;

-- Either the notices named, or everything up to the newest one on the screen, so that one that
-- arrived since stays unread. Marking again changes nothing.
CREATE FUNCTION souqak.mark_notifications(business text, ids uuid[], through uuid, wanted_topic text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    rights text[];
    edge bigint;
    marked integer;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.notification.write') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    rights := souqak.bell_rights(business);
    IF rights IS NULL THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    IF through IS NULL THEN
        IF coalesce(cardinality(ids), 0) NOT BETWEEN 1 AND 100
            OR NOT EXISTS (SELECT FROM souqak.bell(business, rights) b WHERE b.id = ANY(ids)) THEN
            RETURN '{"outcome":"missing"}';
        END IF;
        UPDATE souqak.notifications n SET read_at = clock_timestamp()
        FROM souqak.bell(business, rights) b
        WHERE n.id = b.id AND b.id = ANY(ids) AND n.read_at IS NULL;
    ELSE
        SELECT b.seq INTO edge FROM souqak.bell(business, rights) b WHERE b.id = through;
        IF NOT FOUND THEN
            RETURN '{"outcome":"missing"}';
        END IF;
        UPDATE souqak.notifications n SET read_at = clock_timestamp()
        FROM souqak.bell(business, rights) b
        WHERE n.id = b.id AND n.read_at IS NULL AND b.read_at IS NULL AND b.seq <= edge
            AND (wanted_topic IS NULL
                OR b.kind IN (SELECT t.kind FROM souqak.notification_kinds t WHERE t.topic = wanted_topic));
    END IF;
    GET DIAGNOSTICS marked = ROW_COUNT;
    RETURN jsonb_build_object('outcome', 'ok', 'marked', marked,
        'unread', souqak.unread_count(business, rights));
END
$$;

-- What the notice leads to. The server then asks the piece that owns the subject whether this
-- person may still see it. Opening does not mark it as read.
CREATE FUNCTION souqak.open_notification(target uuid, business text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    rights text[];
    answer jsonb;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.notification.read') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    rights := souqak.bell_rights(business);
    IF rights IS NULL THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    SELECT jsonb_build_object('outcome', 'ok', 'subject', jsonb_build_object('type', k.subject, 'id', b.subject_id))
    INTO answer
    FROM souqak.bell(business, rights) b JOIN souqak.notification_kinds k ON k.kind = b.kind
    WHERE b.id = target;
    RETURN coalesce(answer, '{"outcome":"missing"}');
END
$$;

CREATE FUNCTION souqak.notification_settings_view(person text) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('revision', coalesce(s.revision, 0)::text, 'quiet', coalesce(s.quiet, false),
        'quietFrom', to_char(coalesce(s.quiet_from, '22:00'), 'HH24:MI'),
        'quietTo', to_char(coalesce(s.quiet_to, '07:00'), 'HH24:MI'),
        'kinds', (SELECT jsonb_agg(jsonb_build_object('kind', k.kind, 'area', k.area, 'topic', k.topic,
                'titleAr', k.title_ar, 'titleEn', k.title_en, 'important', k.important, 'fixed', k.fixed,
                'on', c.enabled, 'email', c.email, 'sms', c.sms, 'push', c.push) ORDER BY k.kind)
            FROM souqak.notification_choices_of(person) c JOIN souqak.notification_kinds k ON k.kind = c.kind))
    FROM (VALUES (1)) AS one(x) LEFT JOIN souqak.notification_settings s ON s.person_id = person
$$;

CREATE FUNCTION souqak.read_notification_settings() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.shopper_allowed('shopper.notification.read') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok',
        'settings', souqak.notification_settings_view(souqak.request_user()));
END
$$;

-- `entered` has any of quiet, quietFrom, quietTo and choices: {"<kind>": {"on", "email", "sms", "push"}}.
-- `expected` is the revision the person was looking at.
CREATE FUNCTION souqak.change_notification_settings(expected bigint, entered jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    saved souqak.notification_settings%ROWTYPE;
    choices jsonb := coalesce(entered->'choices', '{}');
    errors jsonb;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.notification.write') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    SELECT jsonb_object_agg(w.field, w.error) INTO errors FROM (
        SELECT 'choices.' || c.key AS field, 'unknown' AS error
        FROM jsonb_each(choices) c
        WHERE NOT EXISTS (SELECT FROM souqak.notification_kinds k WHERE k.kind = c.key)
        UNION ALL
        SELECT 'choices.' || c.key || '.' || v.key,
            CASE WHEN v.key NOT IN ('on', 'email', 'sms', 'push') OR jsonb_typeof(v.value) <> 'boolean'
                THEN 'invalid' ELSE 'locked' END
        FROM jsonb_each(choices) c JOIN souqak.notification_kinds k ON k.kind = c.key
        CROSS JOIN LATERAL jsonb_each(c.value) v
        WHERE v.key NOT IN ('on', 'email', 'sms', 'push') OR jsonb_typeof(v.value) <> 'boolean'
            OR v.key = ANY(k.fixed) AND v.value = 'false'
    ) w;
    IF errors IS NOT NULL THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'errors', errors);
    END IF;

    -- A first change makes the row. The lock then lets two changes of one person pass in turn.
    INSERT INTO souqak.notification_settings (person_id) VALUES (person) ON CONFLICT DO NOTHING;
    SELECT * INTO saved FROM souqak.notification_settings s WHERE s.person_id = person FOR UPDATE;
    IF saved.revision <> expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', saved.revision::text);
    END IF;
    saved.quiet := coalesce((entered->>'quiet')::boolean, saved.quiet);
    saved.quiet_from := coalesce((entered->>'quietFrom')::time, saved.quiet_from);
    saved.quiet_to := coalesce((entered->>'quietTo')::time, saved.quiet_to);
    IF saved.quiet_from = saved.quiet_to THEN
        RETURN '{"outcome":"invalid","errors":{"quietTo":"invalid"}}';
    END IF;
    UPDATE souqak.notification_settings s SET revision = saved.revision + 1, quiet = saved.quiet,
        quiet_from = saved.quiet_from, quiet_to = saved.quiet_to
    WHERE s.person_id = person;
    INSERT INTO souqak.notification_choices AS o (person_id, kind, enabled, email, sms, push)
    SELECT person, c.key, (c.value->>'on')::boolean, (c.value->>'email')::boolean,
        (c.value->>'sms')::boolean, (c.value->>'push')::boolean
    FROM jsonb_each(choices) c
    ON CONFLICT (person_id, kind) DO UPDATE SET enabled = coalesce(excluded.enabled, o.enabled),
        email = coalesce(excluded.email, o.email), sms = coalesce(excluded.sms, o.sms),
        push = coalesce(excluded.push, o.push);
    INSERT INTO souqak.notification_history (person_id, changes) VALUES (person, entered);
    RETURN jsonb_build_object('outcome', 'ok', 'settings', souqak.notification_settings_view(person));
END
$$;

REVOKE ALL ON FUNCTION souqak.bell_rights(text), souqak.bell(text, text[]), souqak.unread_count(text, text[]),
    souqak.notification_settings_view(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION souqak.list_notifications(text, text, text, timestamptz, uuid, integer),
    souqak.count_notifications(text), souqak.mark_notifications(text, uuid[], uuid, text),
    souqak.open_notification(uuid, text), souqak.read_notification_settings(),
    souqak.change_notification_settings(bigint, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.list_notifications(text, text, text, timestamptz, uuid, integer),
    souqak.count_notifications(text), souqak.mark_notifications(text, uuid[], uuid, text),
    souqak.open_notification(uuid, text), souqak.read_notification_settings(),
    souqak.change_notification_settings(bigint, jsonb) TO sq_shopper;

COMMIT;
