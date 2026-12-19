const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');

function roundIQD(val) {
  return Math.max(250, Math.round(val / 250) * 250);
}

// Comprehensive catalog definitions tailored to Iraqi supermarkets & markets (2025-2026 IQD pricing)
const CATALOG_DEFS = [
  {
    category: 'المشروبات الغازية والطاقة',
    perishable: true,
    brands: ['بيبسي', 'كوكاكولا', 'سفن أب', 'ميرندا', 'شاني', 'ماونتن ديو', 'فانتا', 'سبرايت', 'ريد بول', 'تايجر', 'مونستر', 'بايسن', 'باور هورس', 'كود رد', 'بربيكان', 'هولستن', 'مياه الواحة', 'مياه الريان', 'مياه الحياة', 'مياه أروى', 'مياه نستله', 'مياه الفرات', 'مياه دجلة', 'مياه الكفيل'],
    types: ['مشروب غازي', 'مشروب طاقة', 'مشروب شعير', 'مياه معدنية', 'مياه فوارة'],
    flavors: ['كلاسيك', 'دايت', 'زيرو سكر', 'برتقال', 'ليمون', 'تفاح', 'فراولة', 'رمان', 'توت', 'أناناس', 'نعناع', 'خوخ', 'مانجو'],
    sizes: [
      { label: '250مل', mult: 1.0 },
      { label: '330مل', mult: 1.2 },
      { label: '500مل', mult: 1.5 },
      { label: '1 لتر', mult: 2.2 },
      { label: '1.5 لتر', mult: 2.8 },
      { label: '2.25 لتر', mult: 3.5 },
      { label: 'عبوة 6 قطع', mult: 6.5 },
      { label: 'كرتون 24 عبوة', mult: 22.0 }
    ],
    basePrice: 500
  },
  {
    category: 'العصائر والمشروبات',
    perishable: true,
    brands: ['راني', 'سن توب', 'سيزر', 'المراعي', 'الربيع', 'تانج', 'فيمتو', 'الطائي', 'الكفيل', 'كابي', 'تروبيكانا', 'نادك', 'دينا', 'الواحة', 'لاكنور', 'ألتونسا'],
    types: ['عصير طبيعي', 'نكتار فواكه', 'شراب مركز', 'عصير حبيبات', 'مسحوق عصير'],
    flavors: ['برتقال', 'مانجو', 'تفاح', 'جوافة', 'كوكتيل', 'أناناس', 'فراولة', 'رمان', 'خوخ', 'ليمون ونعناع', 'توت مشكل', 'عنب أحمر', 'كيوي'],
    sizes: [
      { label: '200مل', mult: 1.0 },
      { label: '240مل', mult: 1.2 },
      { label: '330مل', mult: 1.5 },
      { label: '1 لتر', mult: 3.5 },
      { label: '1.5 لتر', mult: 4.5 },
      { label: '750غم', mult: 9.0 },
      { label: 'شدة 6 عبوات', mult: 6.0 }
    ],
    basePrice: 500
  },
  {
    category: 'الألبان والأجبان والبيض',
    perishable: true,
    brands: ['المراعي', 'نادك', 'الصافي', 'كيري', 'بوك', 'أبو قوس', 'لونا', 'البقرة الضاحكة', 'بريزيدن', 'أربيل', 'السدة', 'نيدو', 'ألتونسا', 'المدهش', 'الكفيل', 'بينار', 'كاله', 'سوتاش'],
    types: ['حليب سائل', 'حليب مجفف', 'لبن زبادي', 'شنينة', 'جبن مثلثات', 'جبن كريمي', 'جبن شيدر', 'جبن موزاريلا', 'جبن عرب', 'قيمر', 'قشطة', 'زبدة', 'بيض مائدة'],
    flavors: ['كامل الدسم', 'قليل الدسم', 'خالي الدسم', 'طبيعي', 'بالقشطة', 'بالفراولة', 'بالشوكولاتة', 'بالموز', 'مملح', 'غير مملح', 'بالحبة السوداء'],
    sizes: [
      { label: '180غم', mult: 1.0 },
      { label: '250غم', mult: 1.3 },
      { label: '400غم', mult: 1.8 },
      { label: '500غم', mult: 2.2 },
      { label: '900غم', mult: 4.5 },
      { label: '1 لتر', mult: 1.6 },
      { label: '1 كغم', mult: 3.8 },
      { label: '2.5 كغم', mult: 11.0 },
      { label: 'طبق 30 بيضة', mult: 4.5 }
    ],
    basePrice: 1250
  },
  {
    category: 'الرز والحبوب والبقوليات',
    perishable: false,
    brands: ['محمود', 'أبو كاس', 'البوابة', 'الوزة', 'ألتونسا', 'الدار', 'الفرات', 'الرشيد', 'الكفيل', 'المهيدب', 'الشعلان', 'العائلة', 'بنجابي', 'السنبلة', 'الوفاء', 'تات'],
    types: ['رز بسمتي', 'رز عنبر عراقي', 'رز هندي', 'عدس أحمر', 'عدس أخضر', 'حمص مجروش', 'حمص حب', 'فاصوليا بيضاء', 'فاصوليا حمراء', 'ماش أخضر', 'برغل خشن', 'برغل ناعم', 'جريش', 'طحين فاخر', 'طحين صفر', 'سميد', 'سكر أبيض', 'معكرونة', 'شعيرية', 'سباغيتي'],
    flavors: ['درجة أولى', 'حبة طويلة', 'فاخر', 'عضوي', 'عراقي', 'مستورد', 'ممتاز'],
    sizes: [
      { label: '400غم', mult: 0.7 },
      { label: '500غم', mult: 0.9 },
      { label: '1 كغم', mult: 1.5 },
      { label: '2 كغم', mult: 2.9 },
      { label: '5 كغم', mult: 7.0 },
      { label: '10 كغم', mult: 13.5 },
      { label: 'كيس 25 كغم', mult: 31.0 }
    ],
    basePrice: 1500
  },
  {
    category: 'الزيوت والسمن',
    perishable: true,
    brands: ['الزير', 'عافية', 'نور', 'ألتونسا', 'الدار', 'زهرة', 'شمس', 'دلال', 'كريستال', 'الغزال', 'لورباك', 'المراعي', 'سيرما', 'يودوم', 'أوركيد', 'النخيل'],
    types: ['زيت ذرة', 'زيت عباد الشمس', 'زيت نباتي', 'زيت زيتون بكر', 'زيت كانولا', 'دهن حر', 'سمن نباتي', 'سمن حيواني'],
    flavors: ['نقي', 'عصرة أولى', 'خفيف', 'للقلي', 'للطبخ', 'بكر ممتاز'],
    sizes: [
      { label: '500مل', mult: 1.0 },
      { label: '750مل', mult: 1.3 },
      { label: '1 لتر', mult: 1.6 },
      { label: '1.5 لتر', mult: 2.3 },
      { label: '1.8 لتر', mult: 2.8 },
      { label: '3 لتر', mult: 4.8 },
      { label: '4 لتر', mult: 6.2 },
      { label: '5 لتر', mult: 7.5 },
      { label: 'تنكة 16 لتر', mult: 24.0 }
    ],
    basePrice: 1500
  },
  {
    category: 'الشاي والقهوة',
    perishable: false,
    brands: ['محمود', 'الوزة', 'أحمد', 'ليبتون', 'أبو الهيل', 'جيهان', 'ربيع', 'العميد', 'البرازيلي', 'نيسكافيه', 'ألتونسا', 'توريكو', 'ستاربكس', 'دافيدوف', 'موكا', 'نسكويك', 'الرفاعي'],
    types: ['شاي أسود خشن', 'شاي أسود ناعم', 'شاي أكياس', 'شاي أخضر', 'شاي معطر بالهيل', 'قهوة عربية', 'قهوة تركية', 'قهوة سريعة الذوبان', 'كابتشينو', 'لاتيه 3 في 1', 'كاكاو بودرة', 'سحلب'],
    flavors: ['سيلاني فاخر', 'بالهيل', 'بالقرنفل', 'سادة', 'تحميص وسط', 'تحميص غامق', 'بالبندق', 'بالفانيلا', 'بالكراميل', 'كلاسيك', 'جولد'],
    sizes: [
      { label: '100غم', mult: 1.0 },
      { label: '200غم', mult: 1.8 },
      { label: '250غم', mult: 2.2 },
      { label: '400غم', mult: 3.3 },
      { label: '500غم', mult: 4.0 },
      { label: '900غم', mult: 7.0 },
      { label: '1 كغم', mult: 7.8 },
      { label: '25 ظرف', mult: 1.5 },
      { label: '100 ظرف', mult: 4.5 }
    ],
    basePrice: 1500
  },
  {
    category: 'المعلبات والصلصات',
    perishable: true,
    brands: ['ألتونسا', 'الطائي', 'الدار', 'كرستال', 'حدائق كاليفورنيا', 'قودي', 'العلالي', 'هينز', 'ماجي', 'كنور', 'بيدر', 'أمريكانا', 'الريف', 'تات', 'أونكا', 'الكفيل'],
    types: ['معجون طماطم', 'فول مدمس', 'حمص بالطحينة', 'تونة معلبة', 'سردين', 'ذرة حلوة', 'فطر مقطع', 'ورق عنب', 'طرشي نجفي', 'مخلل خيار', 'كاتشب', 'مايونيز', 'خردل', 'صلصة باربكيو', 'دبس رمان', 'راشي طحينة', 'دبس تمر', 'مربى'],
    flavors: ['أصلي', 'حار', 'بالزيت النباتي', 'بالماء والملح', 'بالخلطة العراقية', 'بالفراولة', 'بالمشمش', 'بالتين', 'بالعسل', 'بالليمون'],
    sizes: [
      { label: '170غم', mult: 0.8 },
      { label: '200غم', mult: 1.0 },
      { label: '340غم', mult: 1.4 },
      { label: '400غم', mult: 1.6 },
      { label: '500غم', mult: 2.0 },
      { label: '750غم', mult: 2.8 },
      { label: '830غم', mult: 3.0 },
      { label: '1 كغم', mult: 3.5 }
    ],
    basePrice: 1250
  },
  {
    category: 'الشيبس والمقرمشات',
    perishable: true,
    brands: ['لييز', 'دوريتوس', 'شيتوس', 'برنجلز', 'تسالي', 'مزمز', 'كريسبي', 'فرفشة', 'ألتونسا', 'بفك', 'ماستر', 'سناكس', 'شيبس بغداد', 'كرانشيز'],
    types: ['شيبس بطاطا', 'رقائق ذرة', 'بفك ذرة', 'مقرمشات قمح', 'بطاطا أعواد', 'فشار جاهز'],
    flavors: ['ملح طبيعي', 'ملح وخل', 'جبنة ناتشو', 'جبنة فرنسية', 'فلفل حار وليمون', 'باربكيو', 'كاتشب', 'بيتزا', 'كريمة وبصل', 'فلفل حلو', 'دجاج مشوي', 'بابريكا'],
    sizes: [
      { label: '25غم', mult: 0.5 },
      { label: '45غم', mult: 0.8 },
      { label: '75غم', mult: 1.2 },
      { label: '110غم', mult: 1.8 },
      { label: '165غم', mult: 2.8 },
      { label: 'حجم عائلي 200غم', mult: 3.2 }
    ],
    basePrice: 1000
  },
  {
    category: 'الشوكولاتة والحلويات',
    perishable: true,
    brands: ['جالكسي', 'سنيكرز', 'مارس', 'تويكس', 'باونتي', 'كيت كات', 'كندر', 'نوتيلا', 'فيريرو روشيه', 'رافايلو', 'أولكر', 'إيتي', 'توداي', 'ملكا', 'ليندت', 'إكسترا', 'هولز', 'هاريبو'],
    types: ['شوكولاتة بار', 'شوكولاتة دهن', 'شوكولاتة محشوة', 'حلاوة طحينية', 'راحة حلقوم', 'علكة', 'حلوى جيلي', 'سكاكر نعناع', 'مصاصات'],
    flavors: ['بالحليب', 'داكنة', 'بالبندق', 'بالكراميل', 'بالفول السوداني', 'بجوز الهند', 'بالفستق الحلبي', 'بالفراولة', 'بالنعناع', 'بالبطيخ', 'بيضاء'],
    sizes: [
      { label: 'قطعة 35غم', mult: 0.8 },
      { label: 'قطعة 50غم', mult: 1.0 },
      { label: 'لوح 90غم', mult: 2.0 },
      { label: 'علبة 200غم', mult: 4.5 },
      { label: 'عبوة 350غم', mult: 6.5 },
      { label: 'عبوة 750غم', mult: 11.0 },
      { label: 'باكيت 12 قطعة', mult: 9.0 }
    ],
    basePrice: 1000
  },
  {
    category: 'البسكويت والكيك',
    perishable: true,
    brands: ['أوريو', 'دايجستف', 'لوتس', 'أولكر', 'لوكر', 'بارني', 'سفن دايز', 'توداي', 'إيتي', 'أمريكانا', 'السنبلة', 'الكرامة', 'ديمة', 'غندور'],
    types: ['بسكويت محشي', 'بسكويت شاي', 'بسكويت قمح', 'ويفر مقرمش', 'كيك محشي', 'كرواسون', 'معمول تمر', 'كليجة عراقية', 'كوكيز'],
    flavors: ['فانيلا', 'شوكولاتة', 'كراميل', 'فراولة', 'تمر', 'جوز وهيل', 'بندق', 'كاكاو', 'عسل', 'قرفة'],
    sizes: [
      { label: 'قطعة 40غم', mult: 0.5 },
      { label: 'باكيت 80غم', mult: 0.9 },
      { label: 'باكيت 150غم', mult: 1.5 },
      { label: 'عبوة 250غم', mult: 2.5 },
      { label: 'علبة 400غم', mult: 3.8 },
      { label: 'كرتون 12 قطعة', mult: 6.0 }
    ],
    basePrice: 1000
  },
  {
    category: 'اللحوم والدواجن والمجمدات',
    perishable: true,
    brands: ['ساديا', 'دو', 'الكفيل', 'الوطنية', 'أمريكانا', 'الكبير', 'السنبلة', 'نبيل', 'الرضوان', 'الدار', 'السلطان', 'برافو'],
    types: ['دجاج مجمد', 'صدور دجاج', 'أفخاذ دجاج', 'برجر دجاج', 'برجر لحم', 'ناغتس دجاج', 'ستربس دجاج', 'كبة برغل', 'كبة حلب', 'سمبوسة', 'بطاطا مقلية مجمدة', 'نقانق دجاج', 'مرتديلا', 'لانشون'],
    flavors: ['كلاسيك', 'حار سبايسي', 'بالجبن', 'بالفلفل الأسود', 'بالزيتون', 'متبل', 'مشوي'],
    sizes: [
      { label: '400غم', mult: 1.0 },
      { label: '500غم', mult: 1.2 },
      { label: '750غم', mult: 1.7 },
      { label: '900غم', mult: 1.9 },
      { label: '1 كغم', mult: 2.2 },
      { label: '1.2 كغم', mult: 2.6 },
      { label: '2.5 كغم', mult: 4.5 }
    ],
    basePrice: 2500
  },
  {
    category: 'الخضار والفواكه الطازجة',
    perishable: true,
    brands: ['مزارع العراق', 'إنتاج محلي', 'مزارع ديالى', 'مزارع البصرة', 'مزارع كربلاء', 'مزارع أربيل', 'مستورد فاخر'],
    types: ['طماطم', 'بطاطا', 'بصل أحمر', 'بصل أبيض', 'خيار', 'باذنجان', 'فلفل أخضر', 'كوسا', 'جزر', 'ثوم', 'تفاح أحمر', 'تفاح أخضر', 'برتقال', 'موز', 'عنب', 'رمان', 'تمر خستاوي', 'تمر زهدي', 'ليمون حامض', 'فراولة'],
    flavors: ['طازج', 'درجة أولى', 'عضوي', 'منتقى'],
    sizes: [
      { label: '500غم', mult: 0.6 },
      { label: '1 كغم', mult: 1.0 },
      { label: '2 كغم', mult: 1.9 },
      { label: 'صندوق 5 كغم', mult: 4.5 }
    ],
    basePrice: 1250
  },
  {
    category: 'المخبوزات والمعجنات',
    perishable: true,
    brands: ['مخبز بغداد', 'أفران السنبلة', 'لوزين', 'الراشد', 'أفران النخيل', 'مخابز الكفيل', 'المراعي'],
    types: ['صمون عراقي', 'خبز تنور', 'توست شرائح', 'صمون برجر', 'صمون فرنسي', 'كعك أبو السمسم', 'خبز تورتيلا', 'خبز صاج', 'بقسماط'],
    flavors: ['أبيض', 'أسمر بر', 'بالشوفان', 'بالسمسم', 'بالحليب', 'بالنخالة', 'عادي'],
    sizes: [
      { label: '4 قطع', mult: 0.8 },
      { label: '6 قطع', mult: 1.1 },
      { label: '10 قطع', mult: 1.6 },
      { label: '300غم', mult: 1.2 },
      { label: '500غم', mult: 1.8 }
    ],
    basePrice: 1000
  },
  {
    category: 'البهارات والتوابل',
    perishable: false,
    brands: ['العلالي', 'مجدي', 'إسناد', 'مهران', 'الشرق', 'أبو صالح', 'ماجي', 'كنور', 'الشورجة', 'الدار', 'ألتونسا'],
    types: ['بهارات برياني', 'بهارات دولمة', 'بهارات كبة', 'بهارات دجاج', 'بهارات لحم', 'كاري هندي', 'كركم', 'فلفل أسود', 'كمون', 'سماق', 'نومي بصرة', 'هيل أخضر', 'دارسين', 'زعتر بري', 'ملح طعام', 'مرقة دجاج', 'بابريكا'],
    flavors: ['مطحون', 'حب', 'خلطة خاصة', 'فاخر', 'يودي', 'حار', 'بارد'],
    sizes: [
      { label: '50غم', mult: 0.8 },
      { label: '100غم', mult: 1.3 },
      { label: '200غم', mult: 2.3 },
      { label: '250غم', mult: 2.8 },
      { label: '500غم', mult: 5.0 },
      { label: 'علبة 24 مكعب', mult: 2.5 }
    ],
    basePrice: 1000
  },
  {
    category: 'المكسرات والتسالي',
    perishable: true,
    brands: ['الرفاعي', 'محمصة بغداد', 'كرزات المنصور', 'السلطان', 'أبو عوف', 'النور', 'الشام'],
    types: ['فستق حلبي', 'جوز قلب', 'لوز', 'كاجو', 'بندق', 'حب شمس', 'حب قرع', 'كرزات مشكلة', 'زبيب', 'تين مجفف', 'فول سوداني'],
    flavors: ['محمص ومملح', 'نيء', 'بالليمون', 'مدخن', 'بالجبن', 'بالعسل', 'سادة'],
    sizes: [
      { label: '100غم', mult: 1.0 },
      { label: '250غم', mult: 2.3 },
      { label: '500غم', mult: 4.4 },
      { label: '1 كغم', mult: 8.5 }
    ],
    basePrice: 2000
  },
  {
    category: 'المنظفات ومساحيق الغسيل',
    perishable: false,
    brands: ['تايد', 'أريال', 'أومو', 'برسيل', 'بريل', 'فيري', 'كلوركس', 'فلاش', 'ديتول', 'داوني', 'كومفورت', 'هاربيك', 'مستر ماسل', 'العملاق', 'ألتونسا', 'جيف'],
    types: ['مسحوق غسيل', 'جل غسيل أوتوماتيك', 'سائل جلي صحون', 'مبيض ملابس', 'معقم ومطهر', 'منعم أقمشة', 'منظف أرضيات', 'منظف زجاج', 'منظف حمامات', 'أكياس نفايات', 'إسفنج جلي'],
    flavors: ['بالليمون', 'باللافندر', 'بنسيم البحر', 'بالتفاح', 'بالصنوبر', 'بالورد', 'للملابس الملونة', 'للملابس البيضاء', 'أصلي'],
    sizes: [
      { label: '500مل', mult: 1.0 },
      { label: '750مل', mult: 1.3 },
      { label: '1 لتر', mult: 1.6 },
      { label: '1.5 لتر', mult: 2.3 },
      { label: '2.5 كغم', mult: 4.5 },
      { label: '3 لتر', mult: 4.2 },
      { label: '5 كغم', mult: 7.5 },
      { label: '7 كغم', mult: 10.0 }
    ],
    basePrice: 1750
  },
  {
    category: 'العناية الشخصية والشامبو',
    perishable: true,
    brands: ['بانتين', 'هيد أند شولدرز', 'دوف', 'صانسيلك', 'لوريال', 'غارنييه', 'لوكس', 'لايفبوي', 'ديتول', 'سيجنال', 'كولجيت', 'سنسوداين', 'أورال بي', 'ريكسونا', 'نيفيا', 'أكس', 'جونسون', 'فاتيكا'],
    types: ['شامبو شعر', 'بلسم شعر', 'صابون استحمام', 'غسول جسم', 'معجون أسنان', 'فرشاة أسنان', 'مزيل عرق بخاخ', 'مزيل عرق رول', 'كريم مرطب', 'غسول وجه', 'زيت شعر', 'شفرات حلاقة'],
    flavors: ['ضد القشرة', 'للشعر الجاف', 'للشعر الدهني', 'بالأرغان', 'بالصبار', 'بالنعناع', 'تبييض', 'للأسنان الحساسة', 'نسائي', 'رجالي', 'بالمسك'],
    sizes: [
      { label: '75مل', mult: 0.9 },
      { label: '100مل', mult: 1.1 },
      { label: '150مل', mult: 1.5 },
      { label: '200مل', mult: 1.8 },
      { label: '400مل', mult: 2.8 },
      { label: '600مل', mult: 3.8 },
      { label: 'عبوة 4 قطع', mult: 2.2 }
    ],
    basePrice: 2000
  },
  {
    category: 'مستلزمات الأطفال',
    perishable: true,
    brands: ['بامبرز', 'هاجيز', 'بيبي جوي', 'مولفيكس', 'جونسون', 'سيباميد', 'نان', 'سيميلاك', 'أبتاميل', 'سيريلاك', 'بيبيلاك', 'شيكو'],
    types: ['حفاضات أطفال', 'مناديل مبللة', 'حليب أطفال', 'طعام أطفال سيريلاك', 'شامبو أطفال', 'بودرة أطفال', 'لوشن أطفال', 'زجاجة رضاعة'],
    flavors: ['مقاس 1', 'مقاس 2', 'مقاس 3', 'مقاس 4', 'مقاس 5', 'مقاس 6', 'مرحلة 1', 'مرحلة 2', 'مرحلة 3', 'بالقمح والحليب', 'بالفواكه', 'بالعسل', 'خالي من العطور'],
    sizes: [
      { label: 'عبوة صغيرة', mult: 1.0 },
      { label: 'عبوة وسط', mult: 2.0 },
      { label: 'عبوة جامبو', mult: 3.8 },
      { label: '400غم', mult: 2.6 },
      { label: '900غم', mult: 5.5 },
      { label: '72 منديل', mult: 0.9 }
    ],
    basePrice: 3500
  },
  {
    category: 'الورقيات والمناديل',
    perishable: false,
    brands: ['فاين', 'كلينكس', 'سيلباك', 'بابيا', 'نورس', 'الدار', 'سانيتا', 'سمايل', 'ألتونسا'],
    types: ['مناديل وجه', 'ورق مطبخ رول', 'ورق تواليت', 'ورق قصدير ألمنيوم', 'نايلون تغليف طعام', 'ورق زبدة', 'أكواب ورقية', 'صحون سفري', 'ملاعق بلاستيك'],
    flavors: ['طبقتين', 'ثلاث طبقات', 'معطر', 'سادة', 'متين', 'للحرارة'],
    sizes: [
      { label: '150 منديل', mult: 0.7 },
      { label: '200 منديل', mult: 0.9 },
      { label: '5 علب', mult: 3.5 },
      { label: '6 رولات', mult: 2.5 },
      { label: '12 رول', mult: 4.5 },
      { label: '50 قطعة', mult: 1.5 },
      { label: '30 متر', mult: 2.0 }
    ],
    basePrice: 1500
  },
  {
    category: 'المستلزمات المنزلية والقرطاسية',
    perishable: false,
    brands: ['دوراسيل', 'إنرجايزر', 'فيليبس', 'أوسرام', 'بيك', 'فابر كاستل', 'ستادلر', 'روكو', 'العراقية'],
    types: ['بطاريات AA', 'بطاريات AAA', 'لمبة LED', 'قداحة غاز', 'فحم شواء', 'شموع إنارة', 'قلم جاف', 'دفتر مدرسي', 'شريط لاصق', 'مقص منزلي', 'حافظة طعام'],
    flavors: ['أبيض', 'أصفر', 'أزرق', 'أسود', 'أحمر', '9 واط', '12 واط', '18 واط', 'عادي', 'ممتاز'],
    sizes: [
      { label: 'قطعة واحدة', mult: 0.8 },
      { label: 'عبوة 2 قطعة', mult: 1.4 },
      { label: 'عبوة 4 قطع', mult: 2.4 },
      { label: '100 ورقة', mult: 1.0 },
      { label: '2 كغم', mult: 3.0 }
    ],
    basePrice: 1250
  }
];

function generate10000Products() {
  const targetTotal = 10000;
  const perCategory = Math.ceil(targetTotal / CATALOG_DEFS.length); // 500 per category
  const products = [];
  const usedNames = new Set();
  let barcodeSeq = 629100000001;

  for (const def of CATALOG_DEFS) {
    let catCount = 0;
    outer:
    for (const brand of def.brands) {
      for (const type of def.types) {
        for (const flavor of def.flavors) {
          for (const size of def.sizes) {
            if (catCount >= perCategory || products.length >= targetTotal) break outer;
            const name = `${type} ${brand} ${flavor} ${size.label}`;
            if (usedNames.has(name)) continue;
            usedNames.add(name);

            // Deterministic price variation based on hash of name
            const hash = (barcodeSeq * 2654435761) % 1000;
            const jitter = 0.88 + (hash / 1000) * 0.28;
            const price = roundIQD(def.basePrice * size.mult * jitter);
            const cost = roundIQD(price * (0.78 + (hash % 8) * 0.01));
            const stock = 10 + (hash % 95);
            const minStock = 5;

            // Realistic expiry date in 2027-2028 for perishables (with a small % expiring soon for realistic alerts)
            let expiryDate = '';
            if (def.perishable) {
              const daysAhead = (hash % 40 === 0) ? (10 + (hash % 18)) : (180 + (hash % 540));
              const d = new Date();
              d.setDate(d.getDate() + daysAhead);
              const pad = (n) => String(n).padStart(2, '0');
              expiryDate = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
            }

            products.push({
              barcode: String(barcodeSeq++),
              name,
              category: def.category,
              price,
              cost: Math.min(cost, Math.max(250, price - 250)),
              stock,
              minStock,
              expiryDate
            });
            catCount++;
          }
        }
      }
    }
  }
  return products;
}

function seedDatabaseAt(dbPath, products) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  // Ensure schema is initialized using db/database.js helper logic
  process.env.SUPER_POS_DATA_DIR = path.resolve(path.dirname(dbPath), '..');
  delete require.cache[require.resolve('../db/database')];
  const { initDatabase, getDb, closeDb } = require('../db/database');
  initDatabase();
  const db = getDb();

  // Ensure IQD currency settings are active
  const upsertSet = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  upsertSet.run('currency_symbol', 'د.ع');
  upsertSet.run('hide_decimals', 'true');

  const insCat = db.prepare('INSERT OR IGNORE INTO categories (name) VALUES (?)');
  const getCat = db.prepare('SELECT id FROM categories WHERE name = ?');
  const insProd = db.prepare(`
    INSERT OR IGNORE INTO products (barcode, name, category_id, price, cost, stock, min_stock, expiry_date)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec('BEGIN');
  try {
    const catIds = new Map();
    for (const def of CATALOG_DEFS) {
      insCat.run(def.category);
      catIds.set(def.category, getCat.get(def.category).id);
    }

    let inserted = 0;
    for (const p of products) {
      const info = insProd.run(
        p.barcode, p.name, catIds.get(p.category),
        p.price, p.cost, p.stock, p.minStock, p.expiryDate
      );
      if (info.changes > 0) inserted++;
    }
    db.exec('COMMIT');
    const total = db.prepare('SELECT COUNT(*) AS cnt FROM products').get().cnt;
    const totalCats = db.prepare('SELECT COUNT(*) AS cnt FROM categories').get().cnt;
    closeDb();
    console.log(`Seeded ${dbPath}: +${inserted} new products | Total products: ${total} | Categories: ${totalCats}`);
  } catch (err) {
    db.exec('ROLLBACK');
    closeDb();
    throw err;
  }
}

const products = generate10000Products();
console.log(`Generated ${products.length} Iraqi market products.`);

// Target database:
//  - SUPER_POS_DATA_DIR set  -> <dir>/data/super_pos.db
//  - Windows (APPDATA)       -> the installed app database + the dev database (./data)
//  - otherwise               -> the dev database (./data)
const targets = [];
if (process.env.SUPER_POS_DATA_DIR) {
  targets.push(path.join(process.env.SUPER_POS_DATA_DIR, 'data', 'super_pos.db'));
} else {
  targets.push(path.join(__dirname, '..', 'data', 'super_pos.db'));
  if (process.env.APPDATA) {
    targets.push(path.join(process.env.APPDATA, 'super-pos', 'super_pos_data', 'data', 'super_pos.db'));
  }
}

for (const t of targets) {
  seedDatabaseAt(t, products);
}
