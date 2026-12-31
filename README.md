# Sahîh-i Buhârî — 3D Su Damlaları Hadis Ağı

**Sahîh-i Buhârî**’yi yüzen üç boyutlu su damlaları ağı olarak keşfetmeyi sağlayan açık kaynaklı, etkileşimli web uygulaması.

Uygulama; Three.js, TypeScript ve Vite ile geliştirilmiştir ve tüm hadis verisi statik JSON dosyaları olarak istemci tarafında hızlı ve çevrimdışı çalışmaya uygun biçimde yüklenir.

## Veri Kapsamı

| Özellik | Adet |
| --- | ---: |
| Kitap (*Kitâb*) | 97 |
| Türkçe Başlıklı Bâb | 4.049 |
| Hadis (Arapça + Türkçe) | 7.589 |
| Etkileşimli Sened Râvisi | 3.150 |
| Taktî‘ / Tekrar Bağlantısı | Kitap ve hadis düzeyinde etkileşimli geçiş |

## Görsel ve Teknik Özellikler

- **3B Sıvı Yüzey Deformasyonu (Vertex Displacement):** Ashima/Gustavson tabanlı 3 oktavlı 3D Simplex/FBM gürültüsü, teğet uzayında sonlu fark normal hesaplaması ve tıklama/üzerine gelme dalga tepkisi.
- **3 Kademeli LOD Geometrisi:** Ana damla, kitap damlaları ve bâb damlaları için optimize edilmiş paylaşımlı küre geometrileri.
- **4 Katmanlı GPU Parçacık Sistemi:** Yükselen parlak kabarcıklar, parıldayan ışık tozları, havuzlanmış sıçrama/sis yayıcıları ve Taktî‘/akış akıntı parçacıkları.
- **Seçici HDR Bloom:** `HalfFloatType` 4× MSAA render target üzerinde `UnrealBloomPass` ve `ACESFilmic` ton eşleme.
- **Atmosferik Saçılma ve Perspektif:** Rayleigh / Henyey-Greenstein Mie faz fonksiyonları, Beer-Lambert soğurulması, güneş tacı, gök kubbe ve 3B hacimsel ışık demetleri (*god rays*).
- **Tamamen Statik ve Taşınabilir Yapı:** `base: './'` ve `import.meta.env.BASE_URL` ile hem kök alan adlarında hem de GitHub Pages alt dizinlerinde (`/repo-adi/`) tek derleme ile çalışır.

## Kullanım ve Kontroller

- **Buhârî → Kitaplar → Bâblar:** Merkez damlaya tıklayarak 97 kitaba, bir kitap damlasına tıklayarak o kitabın tüm bâblarına inebilirsiniz.
- **Sürükle / Kaydır:** Kamerayı döndürmek için sürükleyin, yakınlaşmak için fare tekerleğini kullanın.
- **Kategori Filtresi:** Üst çubuktaki tema sekmeleriyle kitapları konularına göre süzün.
- **Arama:** Hadis numarası, Arapça veya Türkçe metin aramak için arama penceresini açın.
- **Okuyucu Paneli:** Herhangi bir bâb damlasına tıkladığınızda Arapça/Türkçe metin, yazı boyutu (`A-`/`A+`), Arapça aç/kapa, Taktî‘/tekrar bağlantıları ve sayfa referansı açılır.
- **Sened Râvisi Bilgi Kartı:** Okuyucu panelindeki sened halkalarından herhangi bir râviye tıklayarak Buhârî’deki rivayet sayısını, öne çıkan kitaplarını, hoca/talebe ağını ve **TDV İslâm Ansiklopedisi (DİA)** dış arama bağlantısını görüntüleyebilirsiniz.
- **Klavye:** `ESC` tuşu açık paneli kapatır veya bir üst seviyeye döner.

## Yerel Kurulum

Gereksinim: **Node.js 20+** (önerilen: 22 LTS)

```bash
npm install
npm run dev
```

Varsayılan geliştirme adresi: `http://localhost:5174`

Üretim derlemesi ve yerel önizleme:

```bash
npm run build
npm run preview
```

## Yayınlama

### GitHub Pages (Otomatik — Önerilen)

Bu depo [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) iş akışını içerir.

1. Projeyi GitHub’a `main` dalına gönderin.
2. GitHub deposunda **Settings → Pages** bölümüne gidin.
3. **Build and deployment → Source** seçeneğini **GitHub Actions** olarak ayarlayın.
4. `main` dalına her gönderimde site otomatik olarak derlenip yayınlanır.

### Cloudflare Pages / Vercel / Netlify

- **Build command:** `npm run build`
- **Output directory:** `dist`
- **Root directory:** Depo kökü (`.`)

## İsteğe Bağlı Yerel PDF Desteği

Telif hakları nedeniyle taranmış *Dâr İbn Kesîr* (2002) baskısı PDF kitapları bu depoda yer **almaz**. Kamu derlemelerinde PDF düğmeleri yerine kırık bağlantı oluşturmayan sayfa referansı etiketi gösterilir.

Kendi ortamınızda PDF önizlemelerini açmak isterseniz `kitap-001.pdf` .. `kitap-097.pdf` dosyalarını `public/pdf/` klasörüne ekleyip `npm run build` çalıştırmanız yeterlidir (`public/pdf/` `.gitignore` ile git dışında tutulur). İsterseniz `VITE_ENABLE_PDF=true` ortam değişkeniyle de derleme bayrağını açabilirsiniz.

## Veri Kaynakları ve Atıflar

- **Arapça metin & sayfa referansları:** *Sahîh-i Buhârî* (Dâr İbn Kesîr, 2002 baskısı sayfa numaraları; `79565.pdf` referansları).
- **Türkçe hadis metinleri:** [`fawazahmed0/hadith-api`](https://github.com/fawazahmed0/hadith-api) (`tur-bukhari`) tabanlı doğrulanmış yerel veri seti.
- **Türkçe bâb başlıkları:** **Kaynak: Sünnetimiz.com** (`https://sunnetimiz.com`).
- **Dış bağlantılar:** **Hadis Veritabanı** (`https://hadisveritabani.info`) ve **TDV İslâm Ansiklopedisi — DİA** (`https://islamansiklopedisi.org.tr`). Bu sitelerden hiçbir otomatik kazıma (*scraping*) yapılmamıştır; uygulama yalnızca kullanıcının tıklamasıyla açılan dış arama bağlantıları sunar.

## Lisans

Bu projenin kaynak kodu [MIT Lisansı](LICENSE) ile lisanslanmıştır. Hadis metinleri ve bâb başlıklarının hakları yukarıda belirtilen kaynaklara ve ilgili telif sahiplerine aittir.
