# Home speed test kit

Purpose: find out which speed test gives realistic results in Istanbul, without visiting venues.

**Who to ask:** 3 to 5 people in Istanbul. Different providers matter more than headcount. Most useful: Türk Telekom, Superonline, TurkNet, Türksat, Vodafone.

## Message to send (Turkish)

> Merhaba! İstanbul'da uzaktan çalışmaya uygun mekânları ve internet hızlarını gösteren açık kaynaklı bir harita hazırlıyorum. Hangi hız testini kullanacağıma karar vermek için yardımını rica ediyorum. Evden yapılıyor ve yaklaşık 10 dakika sürüyor.
>
> **Başlamadan önce**
> - Ev Wi-Fi'ına bağlan. VPN ve mobil veri kapalı olsun.
> - Video, indirme gibi interneti kullanan şeyleri durdur.
>
> **Testler**
> 1. Modeme yakın bir yerde şu üç testi sırayla yap:
>    - https://speed.measurementlab.net
>    - https://speed.cloudflare.com
>    - https://www.speedtest.net (İstanbul'daki bir sunucuyu seç)
> 2. Modemden uzak bir odada üçünü tekrarla.
>
> **Bana şunları yaz**
> - İnternet sağlayıcın
> - Her test için: yakın mı uzak mı, indirme, yükleme, gecikme (ping) ve görünüyorsa sunucunun şehri
>
> Ekran görüntüsü yerine rakamları yaz, çünkü bazı ekranlarda IP adresin görünebilir.
>
> **Bilmen gereken:** M-Lab, test sonuçlarını IP adresinle birlikte herkese açık yayımlar. İstemezsen o testi atla. Diğer iki site de kendi gizlilik politikalarına göre veri toplar.

## Same message in English

> Hi! I'm making an open-source map of places in Istanbul that suit remote work, including their internet speeds. I need help choosing which speed test to use. You do it from home and it takes about 10 minutes.
>
> **Before you start**
> - Connect to your home Wi-Fi. Turn off any VPN and mobile data.
> - Stop videos, downloads and anything else using the internet.
>
> **Tests**
> 1. Near your router, run these three one after another:
>    - https://speed.measurementlab.net
>    - https://speed.cloudflare.com
>    - https://www.speedtest.net (choose a server in Istanbul)
> 2. Repeat all three in a room far from the router.
>
> **Send me**
> - Your internet provider
> - For each test: near or far, download, upload, latency (ping), and the server's city if shown
>
> Please type the numbers instead of sending screenshots, because some screens show your IP address.
>
> **Please know:** M-Lab publishes test results together with your IP address. Skip that test if you'd rather not. The other two sites also collect data under their own privacy policies.

## Results

One row per spot, so two rows per person. Do not record names or IP addresses.

| Provider | Spot | M-Lab down/up/ping | M-Lab server | Cloudflare down/up/ping | Cloudflare server | Speedtest down/up/ping |
|---|---|---|---|---|---|---|
| | near | | | | | |
| | far | | | | | |

## How to decide

Speedtest with an Istanbul server is the reference. A method passes if both are true:

1. It puts at least 8 of every 10 spots in the same speed band as Speedtest: 50/15, 20/8, 8/3 Mbps or below (download/upload).
2. No single provider is consistently a band lower than the others.

| Result | Choice |
|---|---|
| Only Cloudflare passes | Host our own test endpoint on Cloudflare |
| Both pass | Cloudflare, because it does not publish venue IP addresses |
| Only M-Lab passes | M-Lab, after writing to them about the collector |
| Neither passes | Rethink the measurement before Stage 2 |

This proposed rule is a quick screen, not a study. If the results are close, collect more before choosing.

It tests Cloudflare's own speed site. Before Stage 2, repeat it against our own endpoint, since free-plan traffic may take a different route.
