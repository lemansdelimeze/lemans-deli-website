# Leman's Deli — Ön sipariş kurulumu

## Güvenli devreye alma

1. Güncel Supabase yedeğini alın. Önce ayrı test/staging projesinde, mevcut POS şeması ve stok RPC fonksiyonu ile birlikte `preorder-migration.sql` dosyasını SQL Editor'de çalıştırın. Migration doğrudan günlük menü/stoğu değiştirmez. Kampanya **kapalı** olarak başlar.
2. Web projesinde mevcut `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` ayarları kullanılmaktadır. Yeni anahtara gerek yok. Personelin `staff_profiles` tablosunda aktif cashier/admin/owner rolü olmalı.
3. `node --test tests/preorder.test.mjs` ve `npm run build` çalıştırın. Sunucuda mevcut normal deploy akışını kullanın; örneğin `npm run build && pm2 restart lemans-deli --update-env`.
4. POS > Ön Siparişler > **Kampanya ve ürünler** ekranını açın. Kampanya varsayılanları: 25 Aralık başlangıç, 30 Aralık 18:00 son sipariş, 31 Aralık teslim, 1000 TL ve üzeri %10, 2000 TL ve üzeri %15. Tüm saatler Türkiye saati.
5. Yalnızca gerçekten üretilecek meze/zeytinyağlıları seçin (günlük menüde kapalı ürünler de listelenir), teslimat saatlerini düzenleyin, kampanyayı kaydedin. Kampanyayı açmadan önce fiyatları ve teslimat bölgelerini kontrol edin. **Yayında** kutucuğunu etkinleştirip kaydedince giriş ekranı, ana sayfa ve menüde duyuru otomatik görünür; müşteri sayfası `/preorder`.
6. Test/staging'de aşağıdaki kontrolleri yapın. Canlıda test siparişi oluşturmak gerekiyorsa gerçek satışa çevirmeden iptal edin. Gerçek müşteri siparişi almaya hazır olunca kampanyayı açın.

## Kontrol listesi

- Ürün seçimi yalnızca meze/zeytinyağlı; kapalı günlük ürün kampanya menüsünde görünür ama günlük menüde açılmaz.
- 999,99 TL alt eşik dışı; 1000 TL → 900 TL, 2000 TL → 1700 TL. Teslimat ücreti ayrıca ve bölge minimumu da kontrol edilir. İndirim tutarı ve birim fiyatlar SQL tarafında hesaplanır.
- Sepette değiştirilen/silinen ürün, fiyat, saat, tarihi geçmiş ya da kapalı kampanya reddedilir. Aynı gönderim anahtarıyla tekrar denemede aynı sipariş referansı dönmeli.
- Üye indirimi kullanılmaz. Teslimat/gel-al, telefon, adres, saat, not ve isteğe bağlı e-posta toplanır. Yeni sipariş onay bekler. Mevcut web push yapılandırılmışsa personel bildirimi gider; bildirim gelmese bile sipariş POS'taki ayrı listede vardır.
- Yetkisiz kullanıcı, üye hesabı ve anonim ziyaretçi `/api/pos/preorders` verisini okuyamaz veya değiştiremez.
- Onaylama/iptal günlük satış/stoğa dokunmaz. Mutfak listesi aynı tarihli onaylı ve henüz teslim edilmemiş siparişleri toplar. Teslim gününde, tahsilat seçilerek kapatılan siparişin POS satışları ve stok hareketleri oluşur. Tekrar teslim işlemi aynı POS kaydını döndürür. **Staging'de gerçek POS şeması ve stok RPC'si ile özellikle bu adımı test edin.**
- Kampanya kapanışında banner otomatik kaybolur, yeni istekler veritabanında da reddedilir; mevcut siparişler POS'tan yönetilmeye devam eder.

## Kullanım kararları / sınırlar

- Bir seferde tek kampanya yönetilir; aynı ayarlar daha sonra başka tarihlerde tekrar kullanılabilir. Siparişin ilk fiyatı, indirim, ürün adları, tarih ve saat saklanır.
- Hazır paket yerine mevcut tam porsiyonun katları seçilir. Üretim listesi porsiyon etiketi (örn. 200 g, 1 adet) ölçü birimi uygun olduğunda toplam gram/adedi gösterir.
- Saat ve ürün bazında otomatik kapasite kotası henüz yoktur; siparişler manuel teyit edilir.
- Telefon/WhatsApp siparişi personel tarafından aynı müşteri formuna girilebilir. Form, kampanya süresi ve minimumlarına uyar. Müşteri iletişim/onay ve fiş/fatura işlemleri mevcut operasyonla manuel yapılır.
- Satış teslimatta ve tahsilat seçilince kapatılır. Yazar kasa fişi ve e-fatura/e-arşiv işlemleri mevcut kapanan adisyonlar üzerinden yürütülür; yeni otomatik fatura tetiklenmez.
- Acil durdurma: POS kampanya ayarlarından Yayında kutusunu kaldırın. SQL tablosunu silmeyin; sipariş geçmişi korunur.

## E-posta bildirimleri

- Var olan ön sipariş migration'ından sonra **`preorder-email-migration.sql`** dosyasını Supabase SQL Editor'de çalıştırın. Bu migration mevcut kampanya, ürünler veya siparişleri değiştirmez.
- Mevcut `RESEND_API_KEY` ve doğrulanmış `no-reply@lemansdeli.com` göndericisi kullanılır. İşletme bildirimi varsayılan olarak mevcut iletişim adresi `info@lemansdeli.com` adresine gider. Başka bir işletme posta kutusu için sunucuda `PREORDER_NOTIFICATION_EMAIL` ayarlanabilir.
- Yeni talep: müşteri e-posta yazdıysa, henüz onaylanmadığı açıkça belirtilen alındı e-postası; ayrıca işletmeye yeni ön sipariş bildirimi. Onay ve iptal: müşteriye güncel durum e-postası (TR/EN/RU).
- POS sipariş kartında her bildirimin gönderim kaydı gösterilir. Daha önce gönderilmemiş mevcut onaylı siparişlerde **Onay e-postasını gönder** ve **İşletmeye bildir** düğmeleri kullanılabilir. Başarısız gönderimler buradan yeniden denenebilir. Resend'in kabulü, alıcının gelen kutusuna ulaştığının garantisi değildir.
- Bildirim hatası siparişi iptal etmez/geri almaz. Ayrı e-posta tablosu ve sağlayıcı idempotency anahtarı tekrarlı normal gönderimleri engeller. E-posta adresi müşteri formunda isteğe bağlı kalır; adres verilmediyse telefonla iletişim sürer. Otomatik cron yeniden gönderimi yoktur.
