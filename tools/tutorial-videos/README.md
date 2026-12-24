# فيديوهات الشرح (Tutorial videos)

سكربت يسجّل فيديوهات شرح عربية قصيرة من البرنامج الحقيقي: متصفح يشغّل الواجهة، مع شرح مكتوب على الشاشة، ومؤشر ظاهر، وتحديد للزر قبل الضغط عليه. يبني محلاً تجريبياً ("أسواق النخيل": 3,000 منتج، شهر مبيعات، ورديات، مصاريف، موظفين).

| # | الفيديو |
|---|---|
| 01 | البداية: الدخول والتعرف على الواجهة |
| 02 | البيع السريع (بحث، باركود، كمية، خصم، باقي، بيع F8 / بيع وطباعة F9) |
| 03 | تعليق الفواتير والعمل على أكثر من زبون |
| 04 | البيع بالوزن والميزان |
| 05 | المنتجات والأقسام والمخزون والباركود |
| 06 | الاستيراد من Excel والموردين |
| 07 | الورديات وتقرير X و Z |
| 08 | المصاريف |
| 09 | التقارير والأرباح |
| 10 | إرجاع البضاعة |
| 11 | المستخدمون والصلاحيات |
| 12 | الإعدادات والطابعة والنسخ الاحتياطي |
| 13 | الترخيص والتفعيل |
| 14 | ربط حاسبتين بالشبكة |
| 15 | إضافة مادة جديدة بسرعة (باركود غير موجود وقت البيع، حفظ وإضافة غيره) |

## التشغيل (Linux)
```bash
SPARDEX_PRIVATE_KEY=/path/to/spardex-license-PRIVATE.pem bash tools/tutorial-videos/make-videos.sh        # all
SPARDEX_PRIVATE_KEY=... bash tools/tutorial-videos/make-videos.sh 04 07                                    # some
```
Needs Node 22+, Playwright + Chromium, ffmpeg. Output: `$TUT_WORK/out` (default `/tmp/spardex-tutorials/out`), one MP4 per topic + `00-الشرح-الكامل.mp4` (all joined).

- The private key is only used to issue demo license keys for the demo shop; it is never written to the videos or the repo.
- Desktop-only screens (printer, network, setup wizard) use a stub of `window.spardexDesktop` (see `DESKTOP` in `lib.js`).
- Use ASCII file names for `setInputFiles` (Playwright drops files with Arabic names).
- The recorder starts its own server on port 3990: don't run another one on that port meanwhile.
- After changing the UI, re-record only the affected videos and re-run the join step.
