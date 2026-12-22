# Gizlilik Politikası / Privacy Policy

> **TASLAK, henüz yürürlükte değil.** Köşeli parantezli yerler doldurulacak.
> **DRAFT, not in force yet.** The parts in square brackets still need an answer.

[Türkçe](#türkçe) · [English](#english)

## Türkçe

Son güncelleme: [TARİH]

Bu metin, [OpenSpot Atlas](https://nclalperen.github.io/openspot-atlas/) web sitesinin hangi kişisel verileri neden kullandığını anlatır. 6698 sayılı Kişisel Verilerin Korunması Kanunu'nun (KVKK) 10. maddesindeki aydınlatma metnidir.

### Kısaca

- Hesap, reklam, çerez ve ziyaretçi takibi yok.
- Haritada konum düğmesine basarsan konumun bize gönderilmez.
- Mekân sahibi formundaki iletişim bilgini yalnızca talebin için kullanırız, yayımlamayız ve sonra sileriz.
- Hız testleri henüz açık değil. Açılınca önce ayrıca iznini isteyeceğiz.

### 1. Verilerinden kim sorumlu?

Veri sorumlusu: **[AD SOYAD]**, [ŞEHİR, ÜLKE]. Bu projeyi bir şirket değil, bu kişi yürütüyor. Aşağıda "biz" dediğimiz odur.

İletişim: **[E-POSTA]**. GitHub'daki "issue" sayfaları herkese açıktır, oraya kişisel bilgi yazma.

### 2. Haritaya baktığında

| Veri | Kim görür? | Neden? | Ne kadar kalır? |
|---|---|---|---|
| IP adresin | GitHub (siteyi barındırır) | Siteyi göndermek ve güvenlik | GitHub'ın kurallarına göre. Biz göremeyiz. |
| IP adresin ve haritada baktığın bölge | OpenFreeMap (harita arka planı) | Haritayı göstermek | Normal kayıtlarda IP adresi yok. Hata ve güvenlik kayıtlarında olabilir. Kayıtlar 7 gün, bir güvenlik olayında en çok 30 gün sonra silinir. |
| Konumun, yalnızca konum düğmesine basarsan | Yalnızca tarayıcın | Haritayı bulunduğun yere getirmek | Saklanmaz. Harita oraya gidince OpenFreeMap o bölgenin istendiğini görür. |
| Dil seçimin | Yalnızca tarayıcın | Siteyi seçtiğin dilde açmak | Tarayıcı verilerini silene kadar |

Hukuki sebep: siteyi göstermek ve güvende tutmak için meşru menfaat (KVKK madde 5/2-f).

### 3. Mekân sahibi formunu gönderdiğinde

**Aldığımız bilgiler:** e-posta adresin veya telefon numaran, ne istediğin, mekân hakkında yazdıkların, mesajın ve gönderdiğin gün. Bunları formu doldurduğunda senden alırız.

**Neden:** mekânı senin işlettiğini doğrulamak, talebine karar vermek ve gerekirse sana ulaşmak için.

**Yayımlanan:** talebini onaylarsak mekânla ilgili bilgiler haritada "Mekân sahibinin bildirdikleri" başlığıyla görünür. İletişim bilgin ve mesajın yayımlanmaz. GitHub'da yalnızca bekleyen talep sayısı görünür.

**Mekânını kaldırırsak:** haritamızda artık görünmez. Adı ve konumu, kullandığımız açık veri kaynaklarında ve yayımladığımız veri dosyalarında kalır. Dosyalarımız onu gizli olarak işaretler.

**Ne kadar saklarız:** talebini, iletişim bilginle birlikte, kararımızdan 30 gün sonra sileriz. Karar vermemiş olsak bile, gönderdiğin günden 90 gün sonra silinir. Veritabanının geri yükleme kopyalarında 7 gün daha kalabilir. Seninle yazışmalarımızı da aynı sürede sileriz. Onaylanan mekân bilgileri haritada kaldığı sürece saklanır.

**IP adresin:** sunucumuzu çalıştıran Cloudflare, bağlandığında IP adresini görür ve çok sık gönderimi engellemek için kısa süre kullanır. Biz kaydetmeyiz.

Hukuki sebep: talepleri doğrulamak ve kötüye kullanımı önlemek için meşru menfaat (KVKK madde 5/2-f).

### 4. Hız testi yaptığında veya oy verdiğinde (henüz açık değil)

**İznin:** ilk testten veya oydan önce, bu metinden ayrı bir ekranda açık rızanı isteyeceğiz. Kabul etmezsen haritayı yine kullanabilirsin.

**Kaydettiğimiz bilgiler:**

- mekân, gün ve günün bölümü (hafta içi 06.00-13.00, hafta içi diğer saatler veya hafta sonu), tam saat değil
- testin siteden mi uygulamadan mı yapıldığı ve hangi test hizmetinin kullanıldığı
- indirme ve yükleme hızı, gecikme ve teste yanıt veren sunucunun şehir kodu
- internet sağlayıcını gösteren ağ numarası
- verdiğin oylar, örneğin priz sayısı
- rastgele üretilmiş bir kod

**Kod ne işe yarar:** bir mekânı kaç farklı kişinin test ettiğini saymamızı sağlar. Tarayıcındaki gizli bir sayıdan üretilir, her mekânda ve her ay değişir. Adını bilmeyiz, ama bu kod yine de kişisel veri sayılır.

**Konumun:** mekânda olduğunu kontrol etmek için sunucuya bir kez gönderilir, karşılaştırılır ve kaydedilmez.

**IP adresin:** testi Cloudflare taşır ve IP adresini görür. Biz kaydetmeyiz.

**Yayımlanan:** her mekân için özet sonuçlar ve son testin günü. Bir mekânı yalnızca bir kişi test ettiyse, görünen sonuç o kişinin sonucudur. Kodlar ve ağ numaraları yayımlanmaz.

**Hesaplama:** özetleri çıkarmak için testler, kodlarla birlikte ama IP adresi ve konum olmadan, 6 saatte bir GitHub'ın geçici bir bilgisayarına indirilir.

**Ne kadar saklarız:** testleri 180 gün, oyları 365 gün. Geri yükleme kopyalarında 7 gün daha kalabilir.

**Vazgeçersen:** [YAPILACAK: sitede "Testlerimi sil" düğmesi]. Testlerinin hangileri olduğunu yalnızca tarayıcın bilir. Tarayıcı verilerini silersen biz de onları sana bağlayamayız.

Hukuki sebep: açık rızan (KVKK madde 5/1).

### 5. Verilerin kimlere ve nereye gider?

| Kim | Ne için | Nerede |
|---|---|---|
| Cloudflare, Inc. (ABD) | Sunucu, veritabanı ve hız testi | Veritabanı: [AVRUPA BİRLİĞİ]. Bağlantıların Cloudflare'in başka ülkelerdeki merkezlerinden geçebilir. |
| GitHub, Inc. (ABD) | Siteyi barındırmak ve özetleri hesaplamak | ABD ve başka ülkeler |
| Hyperknot Software Kft. (Macaristan) | OpenFreeMap harita arka planı | Almanya ve Finlandiya |

Bu şirketler Türkiye dışında. Yurt dışına aktarımın dayanağı: [KVKK MADDE 9 DAYANAĞI, UZMAN DOLDURACAK].

Verilerini satmayız ve reklam için kimseyle paylaşmayız. Kanun gerektirirse yetkili kurumlara veririz.

### 6. Hakların

KVKK madde 11'e göre şunları isteyebilirsin:

- verilerini kullanıp kullanmadığımızı öğrenmek ve bilgi almak
- neden kullandığımızı ve amacına uygun kullanıp kullanmadığımızı öğrenmek
- yurt içinde veya yurt dışında kimlere aktarıldığını öğrenmek
- eksik veya yanlış verilerin düzeltilmesini istemek
- silinmesini veya yok edilmesini istemek
- düzeltme ve silmenin, verileri aktardığımız kişilere de bildirilmesini istemek
- yalnızca otomatik analizle aleyhine çıkan bir sonuca itiraz etmek
- kanuna aykırı kullanım yüzünden zarara uğrarsan zararının giderilmesini istemek

Bunun için **[E-POSTA]** adresine yaz. Mekân sahibi formunu gönderdiysen, formdaki adresten yazman seni tanımamıza yardımcı olur. Ücretsizdir ve en geç 30 gün içinde yanıtlarız.

Yanıtımız seni tatmin etmezse, yanıtı öğrendiğin günden itibaren 30 gün içinde [Kişisel Verileri Koruma Kurulu](https://www.kvkk.gov.tr/)'na şikâyet edebilirsin. Zamanında yanıt vermezsek süre, bize başvurduğun günden itibaren 60 gündür. Avrupa Birliği'ndeysen ülkendeki veri koruma kurumuna da başvurabilirsin.

### 7. Değişiklikler

Bu metni değiştirirsek tarihini de güncelleriz. Eski sürümlerin hepsi [GitHub'da](https://github.com/nclalperen/openspot-atlas/commits/main/PRIVACY_POLICY.md) duruyor. İki dil arasında fark olursa Türkçe metin geçerlidir.

## English

Last updated: [DATE]

This text explains which personal data the [OpenSpot Atlas](https://nclalperen.github.io/openspot-atlas/) website uses, and why. It is the privacy notice required by Article 10 of Türkiye's Personal Data Protection Law no. 6698 (KVKK).

### In short

- No accounts, ads, cookies or visitor tracking.
- If you press the location button on the map, your location is not sent to us.
- We use the contact details in the owner form only for your request. We do not publish them, and we delete them afterwards.
- Speed tests are not switched on yet. When they are, we will ask for your consent separately first.

### 1. Who is responsible for your data?

Data controller: **[FULL NAME]**, [CITY, COUNTRY]. This person runs the project, not a company. "We" below means them.

Contact: **[EMAIL]**. Issues on GitHub are public, so do not write personal details there.

### 2. When you look at the map

| Data | Who sees it? | Why? | How long is it kept? |
|---|---|---|---|
| Your IP address | GitHub (hosts the site) | To send you the site, and for security | By GitHub's rules. We cannot see it. |
| Your IP address and the part of the map you look at | OpenFreeMap (map background) | To show the map | Its normal logs hold no IP addresses. Error and security logs may. Logs are deleted after 7 days, or up to 30 days during a security incident. |
| Your location, only if you press the location button | Only your browser | To move the map to where you are | Not kept. Once the map moves there, OpenFreeMap sees that this area was requested. |
| Your choice of language | Only your browser | To open the site in that language | Until you clear your browser data |

Legal basis: legitimate interest in showing the site and keeping it safe (KVKK Article 5/2-f).

### 3. When you send the owner form

**What we receive:** your email address or phone number, what you ask for, what you write about the place, your message and the day you sent it. We get these from you, through the form.

**Why:** to check that you run the place, to decide your request and to reach you if needed.

**What is published:** if we approve your request, the facts about the place appear on the map under "Reported by the owner". Your contact details and message are not published. GitHub shows only the number of requests waiting.

**If we remove your place:** it no longer appears on our map. Its name and position stay in the open data sources we use and in the data files we publish. Our files mark it as hidden.

**How long we keep it:** we delete your request, with your contact details, 30 days after our decision. Even without a decision, it is deleted 90 days after you sent it. It can stay in the database's restore copies for 7 more days. We delete our messages with you by the same time. Approved facts are kept for as long as they are on the map.

**Your IP address:** Cloudflare, which runs our server, sees your IP address when you connect, and uses it briefly to stop too many requests. We do not save it.

Legal basis: legitimate interest in checking requests and preventing abuse (KVKK Article 5/2-f).

### 4. When you run a speed test or vote (not switched on yet)

**Your consent:** before your first test or vote, we will ask for your explicit consent on a screen separate from this text. If you say no, you can still use the map.

**What we save:**

- the place, the day and the part of the day (weekdays 06:00-13:00, other weekday hours, or weekend), not the exact time
- whether the test came from the website or the app, and which test service ran it
- download and upload speed, delay, and the city code of the server that answered the test
- the network number, which shows your internet provider
- your votes, for example on the number of power outlets
- a randomly generated code

**What the code is for:** it lets us count how many different people tested a place. It is made from a secret number in your browser, and it changes for every place and every month. We do not know your name, but this code still counts as personal data.

**Your location:** sent to the server once to check that you are at the place, compared, and not saved.

**Your IP address:** Cloudflare carries the test and sees your IP address. We do not save it.

**What is published:** summary results for each place, and the day of the latest test. If only one person has tested a place, the result shown is that person's result. Codes and network numbers are not published.

**How summaries are made:** every 6 hours the tests are downloaded to a temporary computer at GitHub, with their codes but without IP addresses or locations.

**How long we keep it:** tests for 180 days, votes for 365 days. They can stay in restore copies for 7 more days.

**If you change your mind:** [TO BUILD: a "Delete my tests" button on the site]. Only your browser knows which tests are yours. If you clear your browser data, we cannot link them to you either.

Legal basis: your explicit consent (KVKK Article 5/1).

### 5. Who receives your data, and where?

| Who | What for | Where |
|---|---|---|
| Cloudflare, Inc. (USA) | Server, database and speed test | Database: [EUROPEAN UNION]. Your connection may pass through Cloudflare's sites in other countries. |
| GitHub, Inc. (USA) | Hosting the site and calculating the summaries | USA and other countries |
| Hyperknot Software Kft. (Hungary) | OpenFreeMap map background | Germany and Finland |

These companies are outside Türkiye. Basis for the transfer abroad: [KVKK ARTICLE 9 BASIS, TO BE FILLED IN BY THE REVIEWER].

We do not sell your data or share it with anyone for advertising. We give it to the authorities if the law requires it.

### 6. Your rights

Under KVKK Article 11 you can ask:

- whether we use your data, and for information about it
- why we use it, and whether we use it for that purpose
- who has received it, in Türkiye or abroad
- to correct data that is incomplete or wrong
- to delete or destroy it
- to have corrections and deletions passed on to those who received the data
- to object to a result against you that comes only from automated analysis
- for compensation, if unlawful use of your data has harmed you

Write to **[EMAIL]**. If you sent the owner form, writing from the address you gave there helps us recognise you. It is free, and we answer within 30 days.

If our answer does not satisfy you, you can complain to Türkiye's [Personal Data Protection Board](https://www.kvkk.gov.tr/) within 30 days of learning of it. If we do not answer in time, you have 60 days from the day you wrote to us. If you are in the European Union, you can also contact the data protection authority in your country.

### 7. Changes

If we change this text, we also update its date. Every older version stays [on GitHub](https://github.com/nclalperen/openspot-atlas/commits/main/PRIVACY_POLICY.md). If the two languages differ, the Turkish text applies.
