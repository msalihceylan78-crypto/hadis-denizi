import {
  HAS_LOCAL_PDF,
  getBabDisplayLabel,
  getBabHadiths,
  getPdfOpenUrl,
  loadNarratorIndex,
  normalizeNarratorKey,
} from '../dataLoader';
import type {
  Bab,
  BookDetail,
  Hadith,
  HoverInfo,
  Manifest,
  NarratorIndex,
  SceneLevel,
  SearchEntry,
} from '../types';

export interface OverlayCallbacks {
  onGoRoot: () => void;
  onGoBooks: () => void;
  onBack: () => void;
  onSelectCategory: (categoryId: string) => void;
  onOpenSearch: () => Promise<SearchEntry[]>;
  onJumpToBook: (bookId: number) => void;
  onJumpToHadith: (bookId: number, hadithNo: number) => void;
  onSelectHadithInBab: (hadith: Hadith) => void;
  onCloseReader: () => void;
}

const SHORT_CATEGORY_LABELS: Record<string, string> = {
  'vahiy-iman-ilim': 'Vahiy & İman',
  ibadetler: 'İbadetler',
  'muamelat-iktisat': 'Muâmelât',
  'cihad-tarih-tefsir': 'Tarih & Tefsir',
  'aile-ahlak-rikak': 'Ahlâk & Edeb',
  'hukuk-fiten-tevhid': 'Hukuk & Tevhid',
};

export class OverlayUI {
  private root: HTMLElement;
  private manifest: Manifest;
  private callbacks: OverlayCallbacks;

  private breadcrumbEl!: HTMLElement;
  private backBtn!: HTMLButtonElement;
  private categoryBarEl!: HTMLElement;
  private hoverBarEl!: HTMLElement;
  private loadingEl!: HTMLElement;
  private readerEl!: HTMLElement;
  private searchModalEl!: HTMLElement;
  private searchInputEl!: HTMLInputElement;
  private searchResultsEl!: HTMLElement;

  private level: SceneLevel = 'root';
  private activeCategory = 'all';
  private currentBook: BookDetail | null = null;
  private currentBab: Bab | null = null;
  private currentHadith: Hadith | null = null;
  private showArabic = true;
  private fontScale = 1;
  private activeNarratorIdx: number | null = null;
  private cachedSearchIndex: SearchEntry[] | null = null;
  private cachedNarratorIndex: NarratorIndex | null = null;
  private narratorLoading = false;

  constructor(root: HTMLElement, manifest: Manifest, callbacks: OverlayCallbacks) {
    this.root = root;
    this.manifest = manifest;
    this.callbacks = callbacks;
    this.renderShell();
  }

  private renderShell() {
    this.root.innerHTML = `
      <!-- Üst Yüzen Cam Çubuk -->
      <header class="hud-top">
        <div class="hud-left">
          <button id="hud-back" class="glass-btn hidden" title="Bir üst seviyeye dön (ESC)">← Geri</button>
          <nav id="hud-breadcrumb" class="glass-pill breadcrumb" aria-label="Konum"></nav>
        </div>

        <div id="hud-categories" class="hud-categories hidden"></div>

        <div class="hud-right">
          <button id="hud-search-btn" class="glass-btn" title="Kitap ve hadis ara">⌕ Ara</button>
        </div>
      </header>

      <!-- Yükleme Göstergesi -->
      <div id="hud-loading" class="glass-pill hud-loading hidden">Su damlaları açılıyor…</div>

      <!-- Alt Önizleme & İpucu Çubuğu -->
      <footer class="hud-bottom">
        <div id="hud-hover" class="glass-card hover-card hidden"></div>
        <div class="glass-pill hint-pill">
          Sürükle: Döndür · Kaydır: Yaklaş · Tıkla: Damlaya Dal · ESC: Geri
        </div>
      </footer>

      <!-- Sağ Kristal Hadis Okuma Paneli -->
      <aside id="hud-reader" class="reader-drawer hidden" aria-label="Hadis Okuma Paneli"></aside>

      <!-- Arama Modalı -->
      <div id="hud-search-modal" class="search-backdrop hidden">
        <div class="glass-card search-panel">
          <div class="search-head">
            <input id="hud-search-input" type="text" placeholder="Hadis no (#1), kitap (İlim), sahâbî (Ebû Hüreyre) veya kelime ara…" />
            <button id="hud-search-close" class="glass-btn">×</button>
          </div>
          <div id="hud-search-results" class="search-results"></div>
        </div>
      </div>
    `;

    this.breadcrumbEl = this.root.querySelector('#hud-breadcrumb')!;
    this.backBtn = this.root.querySelector('#hud-back')!;
    this.categoryBarEl = this.root.querySelector('#hud-categories')!;
    this.hoverBarEl = this.root.querySelector('#hud-hover')!;
    this.loadingEl = this.root.querySelector('#hud-loading')!;
    this.readerEl = this.root.querySelector('#hud-reader')!;
    this.searchModalEl = this.root.querySelector('#hud-search-modal')!;
    this.searchInputEl = this.root.querySelector('#hud-search-input')!;
    this.searchResultsEl = this.root.querySelector('#hud-search-results')!;

    this.backBtn.addEventListener('click', () => this.callbacks.onBack());
    this.root.querySelector('#hud-search-btn')!.addEventListener('click', () => this.openSearch());
    this.root.querySelector('#hud-search-close')!.addEventListener('click', () => this.closeSearch());
    this.searchModalEl.addEventListener('click', (e) => {
      if (e.target === this.searchModalEl) this.closeSearch();
    });
    this.searchInputEl.addEventListener('input', () => this.renderSearchResults());

    this.renderCategories();
    this.renderBreadcrumb();
  }

  private renderCategories() {
    const items = [
      { id: 'all', label: 'Tümü (97)' },
      ...this.manifest.categories.map((c) => ({
        id: c.id,
        label: SHORT_CATEGORY_LABELS[c.id] || c.titleTr,
      })),
    ];

    this.categoryBarEl.innerHTML = items
      .map(
        (it) =>
          `<button data-cat="${it.id}" class="cat-pill ${this.activeCategory === it.id ? 'is-active' : ''}">${it.label}</button>`
      )
      .join('');

    this.categoryBarEl.querySelectorAll('.cat-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const catId = (btn as HTMLElement).dataset.cat || 'all';
        this.activeCategory = catId;
        this.renderCategories();
        this.callbacks.onSelectCategory(catId);
      });
    });
  }

  private renderBreadcrumb() {
    const parts: string[] = [];
    parts.push(`<button data-nav="root" class="crumb ${this.level === 'root' ? 'is-current' : ''}">💧 Sahîh-i Buhârî</button>`);
    if (this.level === 'books' || this.level === 'babs') {
      parts.push(`<span class="crumb-sep">›</span>`);
      parts.push(`<button data-nav="books" class="crumb ${this.level === 'books' ? 'is-current' : ''}">97 Kitap</button>`);
    }
    if (this.level === 'babs' && this.currentBook) {
      parts.push(`<span class="crumb-sep">›</span>`);
      parts.push(
        `<button data-nav="book" class="crumb ${!this.currentBab ? 'is-current' : ''}">${this.currentBook.titleTr} (${this.currentBook.babCount} Bâb)</button>`
      );
    }
    if (this.level === 'babs' && this.currentBab && this.currentBook) {
      const lbl = getBabDisplayLabel(this.currentBab, this.currentBook);
      parts.push(`<span class="crumb-sep">›</span>`);
      parts.push(`<span class="crumb is-current">${lbl.short}</span>`);
    }
    this.breadcrumbEl.innerHTML = parts.join('');
    this.breadcrumbEl.querySelector('[data-nav="root"]')?.addEventListener('click', () => this.callbacks.onGoRoot());
    this.breadcrumbEl.querySelector('[data-nav="books"]')?.addEventListener('click', () => this.callbacks.onGoBooks());
    this.breadcrumbEl.querySelector('[data-nav="book"]')?.addEventListener('click', () => this.callbacks.onCloseReader());

    this.backBtn.classList.toggle('hidden', this.level === 'root');
    this.categoryBarEl.classList.toggle('hidden', this.level !== 'books');
  }

  public setLevel(level: SceneLevel, book: BookDetail | null = null) {
    this.level = level;
    this.currentBook = book;
    if (level !== 'babs') {
      this.currentBab = null;
      this.currentHadith = null;
      this.readerEl.classList.add('hidden');
      this.root.querySelector('.hud-bottom')?.classList.remove('is-reader-open');
    }
    if (level === 'root') {
      this.activeCategory = 'all';
      this.renderCategories();
    }
    this.renderBreadcrumb();
  }

  public setLoading(show: boolean, message = 'Su damlaları açılıyor…') {
    this.loadingEl.textContent = message;
    this.loadingEl.classList.toggle('hidden', !show);
  }

  private escapeHtml(s: string): string {
    return s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  public setHoverInfo(info: HoverInfo | null) {
    if (!info) {
      this.hoverBarEl.classList.add('hidden');
      return;
    }
    this.hoverBarEl.classList.remove('hidden');
    this.hoverBarEl.innerHTML = `
      <div class="hover-head">
        <strong>${this.escapeHtml(info.title)}</strong>
        ${info.arabic ? `<span class="hover-ar" dir="rtl">${this.escapeHtml(info.arabic)}</span>` : ''}
      </div>
      <div class="hover-sub">${this.escapeHtml(info.subtitle)}</div>
      <div class="hover-meta">${this.escapeHtml(info.meta)}</div>
    `;
  }

  public openReader(book: BookDetail, bab: Bab, hadith?: Hadith) {
    this.currentBook = book;
    this.currentBab = bab;
    const babHadiths = getBabHadiths(bab, book);
    this.currentHadith = hadith ?? babHadiths[0] ?? null;
    this.activeNarratorIdx = null;
    this.renderBreadcrumb();
    this.renderReader(babHadiths);
    this.readerEl.classList.remove('hidden');
    this.root.querySelector('.hud-bottom')?.classList.add('is-reader-open');
  }

  public hideReader() {
    this.currentBab = null;
    this.currentHadith = null;
    this.readerEl.classList.add('hidden');
    this.root.querySelector('.hud-bottom')?.classList.remove('is-reader-open');
    this.renderBreadcrumb();
  }

  public isReaderOpen(): boolean {
    return !this.readerEl.classList.contains('hidden');
  }

  public isSearchOpen(): boolean {
    return !this.searchModalEl.classList.contains('hidden');
  }

  private renderReader(babHadiths: Hadith[]) {
    const book = this.currentBook;
    const bab = this.currentBab;
    const h = this.currentHadith;
    if (!book || !bab) return;

    const lbl = getBabDisplayLabel(bab, book);
    const pdfUrl = h ? getPdfOpenUrl(book, h.pdfPage) : getPdfOpenUrl(book);

    const pills =
      babHadiths.length > 1
        ? `<div class="reader-pills">
            ${babHadiths
              .map(
                (item) =>
                  `<button data-hid="${item.id}" class="hadith-pill ${h?.id === item.id ? 'is-active' : ''}">#${item.id}</button>`
              )
              .join('')}
          </div>`
        : '';

    const narratorCard = h ? this.renderNarratorCardHtml(h) : '';
    const narratorBeads =
      h && h.narratorsAr.length > 0
        ? `<div class="reader-section">
            <div class="section-label">Sened Zinciri (${h.narratorsAr.length} halka · Râviye tıkla)</div>
            <div class="sened-strip" dir="rtl">
              ${h.narratorsAr
                .map(
                  (name, i) =>
                    `<button data-ridx="${i}" class="sened-bead ${this.activeNarratorIdx === i ? 'is-active' : ''}">${this.escapeHtml(name.replace(/\s+(?:قَالَ|يَقُولُ)$/u, '').trim())}</button>`
                )
                .join('<span class="sened-arrow">←</span>')}
            </div>
            ${narratorCard}
          </div>`
        : '';

    const tekrarChips =
      h && h.tekrar.length > 0
        ? `<div class="reader-section">
            <div class="section-label">Taktî‘ / Tekrar Damlaları (${h.tekrar.length} bağlantı)</div>
            <div class="tekrar-wrap">
              ${h.tekrar
                .map((num) => `<button data-jump="${num}" class="tekrar-chip">💧 #${num}</button>`)
                .join('')}
            </div>
          </div>`
        : '';

    this.readerEl.innerHTML = `
      <div class="reader-header">
        <div>
          <div class="reader-book">${String(book.id).padStart(2, '0')} · ${this.escapeHtml(book.titleTr)}</div>
          <div class="reader-bab-title" dir="ltr">${this.escapeHtml(lbl.short)} — ${this.escapeHtml(lbl.full)}</div>
          ${bab.titleAr ? `<div class="reader-bab-ar" dir="rtl">${this.escapeHtml(bab.titleAr)}</div>` : ''}
        </div>
        <button id="reader-close" class="glass-btn" title="Kapat (ESC)">×</button>
      </div>

      ${pills}

      ${
        h
          ? `<div class="reader-toolbar">
              <span class="badge-gold">Hadis #${h.id}</span>
              ${
                HAS_LOCAL_PDF
                  ? `<a class="badge-link" href="${pdfUrl}" target="_blank" rel="noopener">📄 79565.pdf · s.${h.pdfPage} ↗</a>`
                  : `<span class="badge-ref" title="Dâr İbn Kesîr (2002) baskısı sayfa referansı">📄 79565.pdf · s.${h.pdfPage}</span>`
              }
              <button id="toggle-ar" class="mini-btn">${this.showArabic ? 'Arapça Gizle' : 'Arapça Göster'}</button>
              <button id="font-dec" class="mini-btn">A-</button>
              <button id="font-inc" class="mini-btn">A+</button>
            </div>

            <div class="reader-body">
              ${narratorBeads}

              ${
                this.showArabic
                  ? `<div class="reader-ar-box" dir="rtl" style="font-size:${(1.38 * this.fontScale).toFixed(2)}rem">${this.escapeHtml(h.arabicFull)}</div>`
                  : ''
              }

              <div class="reader-tr-box" style="font-size:${(1.02 * this.fontScale).toFixed(2)}rem">
                ${this.escapeHtml(h.matnTr)}
              </div>

              ${h.sharhNoteTr ? `<div class="reader-note"><strong>Fethu’l-Bârî Notu:</strong> ${this.escapeHtml(h.sharhNoteTr)}</div>` : ''}
              ${h.note ? `<div class="reader-note"><strong>Veri Notu:</strong> ${this.escapeHtml(h.note)}</div>` : ''}

              ${tekrarChips}

              ${h.tahric ? `<div class="reader-tahric"><strong>Diğer Tahric:</strong> ${this.escapeHtml(h.tahric)}</div>` : ''}

              <div class="reader-footer-links">
                <a class="badge-link" href="${h.hadisVeritabaniUrl}" target="_blank" rel="noopener">Hadis Veritabanı’nda Ara ↗</a>
                ${
                  HAS_LOCAL_PDF
                    ? `<a class="badge-link" href="${getPdfOpenUrl(book)}" target="_blank" rel="noopener">Kitap PDF’ini Aç ↗</a>`
                    : ''
                }
              </div>
              <div class="reader-attribution">Bâb başlıkları: Kaynak: Sünnetimiz.com</div>
            </div>`
          : `<div class="reader-empty">Bu bâb başlığı altında ayrıştırılmış doğrudan hadis kaydı bulunmuyor. ${
              HAS_LOCAL_PDF
                ? `<a class="badge-link" href="${pdfUrl}" target="_blank" rel="noopener">PDF s.${bab.pdfPageStart} sayfasını aç ↗</a>`
                : `<span class="badge-ref" title="Dâr İbn Kesîr (2002) baskısı sayfa referansı">Kaynak referansı: Dâr İbn Kesîr (79565.pdf · s.${bab.pdfPageStart})</span>`
            }<div class="reader-attribution">Bâb başlıkları: Kaynak: Sünnetimiz.com</div></div>`
      }
    `;

    this.readerEl.querySelector('#reader-close')?.addEventListener('click', () => this.callbacks.onCloseReader());
    this.readerEl.querySelector('#toggle-ar')?.addEventListener('click', () => {
      this.showArabic = !this.showArabic;
      this.renderReader(babHadiths);
    });
    this.readerEl.querySelector('#font-dec')?.addEventListener('click', () => {
      this.fontScale = Math.max(0.82, this.fontScale - 0.1);
      this.renderReader(babHadiths);
    });
    this.readerEl.querySelector('#font-inc')?.addEventListener('click', () => {
      this.fontScale = Math.min(1.45, this.fontScale + 0.1);
      this.renderReader(babHadiths);
    });

    this.readerEl.querySelectorAll('.hadith-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hid = Number((btn as HTMLElement).dataset.hid);
        const found = babHadiths.find((x) => x.id === hid);
        if (found) {
          this.currentHadith = found;
          this.callbacks.onSelectHadithInBab(found);
          this.renderReader(babHadiths);
        }
      });
    });

    this.readerEl.querySelectorAll('.sened-bead').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number((btn as HTMLElement).dataset.ridx);
        const nextIdx = this.activeNarratorIdx === idx ? null : idx;
        this.activeNarratorIdx = nextIdx;
        if (nextIdx !== null && !this.cachedNarratorIndex) {
          this.narratorLoading = true;
          this.renderReader(babHadiths);
          void loadNarratorIndex()
            .then((data) => {
              this.cachedNarratorIndex = data;
              this.narratorLoading = false;
              if (this.currentBook && this.currentBab && this.activeNarratorIdx !== null) {
                this.renderReader(getBabHadiths(this.currentBab, this.currentBook));
              }
            })
            .catch(() => {
              this.narratorLoading = false;
              if (this.currentBook && this.currentBab) {
                this.renderReader(getBabHadiths(this.currentBab, this.currentBook));
              }
            });
          return;
        }
        this.renderReader(babHadiths);
      });
    });

    this.readerEl.querySelector('#narrator-card-close')?.addEventListener('click', () => {
      this.activeNarratorIdx = null;
      this.renderReader(babHadiths);
    });

    this.readerEl.querySelectorAll('.narrator-book-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const bid = Number((btn as HTMLElement).dataset.nbook);
        if (bid) this.callbacks.onJumpToBook(bid);
      });
    });

    this.readerEl.querySelectorAll('.tekrar-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetNo = Number((btn as HTMLElement).dataset.jump);
        this.jumpByHadithNo(targetNo);
      });
    });
  }

  private renderNarratorCardHtml(h: Hadith): string {
    if (this.activeNarratorIdx === null) return '';
    const rawName = h.narratorsAr[this.activeNarratorIdx];
    if (!rawName) return '';

    if (this.narratorLoading) {
      return `<div class="narrator-card"><div class="narrator-loading">Râvi bilgileri yükleniyor…</div></div>`;
    }

    const key = normalizeNarratorKey(rawName);
    const profile = this.cachedNarratorIndex?.[key];
    if (!profile) {
      const fallbackUrl = `https://islamansiklopedisi.org.tr/arama/?q=${encodeURIComponent(rawName.trim())}`;
      return `
        <div class="narrator-card">
          <div class="narrator-card-head">
            <div>
              <div class="narrator-ar" dir="rtl">${this.escapeHtml(rawName)}</div>
            </div>
            <button id="narrator-card-close" class="narrator-close" title="Kapat">×</button>
          </div>
          <a class="badge-link dia-link" href="${fallbackUrl}" target="_blank" rel="noopener">TDV İslâm Ansiklopedisi’nde (DİA) Ara ↗</a>
        </div>
      `;
    }

    const isContextual = key === 'ابيه' || key === 'ابي' || key === 'اخي';
    const relationLabel = key === 'اخي' ? 'kardeşini' : 'babasını';
    const prevRaw = isContextual && this.activeNarratorIdx > 0 ? h.narratorsAr[this.activeNarratorIdx - 1] : null;
    const prevProfile = prevRaw ? this.cachedNarratorIndex?.[normalizeNarratorKey(prevRaw)] : undefined;
    const effectiveDiaUrl = isContextual && prevProfile?.diaUrl ? prevProfile.diaUrl : profile.diaUrl;
    const diaLabel = isContextual && prevProfile
      ? `${prevProfile.tr} — DİA’da Ara ↗`
      : 'TDV İslâm Ansiklopedisi’nde (DİA) Ara ↗';

    const topBooksHtml =
      profile.topBooks.length > 0
        ? `<div class="narrator-books-row">
            ${profile.topBooks
              .map((bid) => {
                const bk = this.manifest.books.find((x) => x.id === bid);
                const lbl = bk ? `${String(bid).padStart(2, '0')}. ${bk.titleTr}` : `Kitap ${bid}`;
                return `<button class="narrator-book-chip" data-nbook="${bid}">${this.escapeHtml(lbl)}</button>`;
              })
              .join('')}
          </div>`
        : '';

    const sampleFiltered = profile.sampleIds.filter((id) => id !== h.id);
    const sampleList = sampleFiltered.length > 0 ? sampleFiltered : profile.sampleIds;
    const sampleHtml =
      sampleList.length > 0
        ? `<div class="tekrar-wrap">
            ${sampleList.slice(0, 4).map((num) => `<button data-jump="${num}" class="tekrar-chip">💧 #${num}</button>`).join('')}
          </div>`
        : '';

    return `
      <div class="narrator-card">
        <div class="narrator-card-head">
          <div>
            <div class="narrator-tr">${this.escapeHtml(profile.tr)}</div>
            <div class="narrator-ar" dir="rtl">${this.escapeHtml(profile.ar)}</div>
          </div>
          <button id="narrator-card-close" class="narrator-close" title="Kapat">×</button>
        </div>

        <div class="narrator-meta-row">
          <span class="narrator-role-pill">${this.escapeHtml(profile.role)}</span>
          <span class="narrator-stat-pill">${profile.c} Hadis</span>
          <span class="narrator-stat-pill">${profile.bc} Kitap</span>
        </div>

        ${
          isContextual && prevProfile
            ? `<div class="narrator-context-note">Bu ifade senedde bir önceki râvinin ${relationLabel} belirtir: <strong>${this.escapeHtml(prevProfile.tr)}</strong> → ${key === 'اخي' ? 'kardeşi' : 'babası'}</div>`
            : ''
        }

        ${
          profile.teachers.length > 0
            ? `<div class="narrator-net-row"><strong>Rivayet aldığı:</strong> ${this.escapeHtml(profile.teachers.join(' · '))}</div>`
            : ''
        }
        ${
          profile.students.length > 0
            ? `<div class="narrator-net-row"><strong>Rivayet aktardığı:</strong> ${this.escapeHtml(profile.students.join(' · '))}</div>`
            : ''
        }

        ${topBooksHtml}
        ${sampleHtml}

        ${
          effectiveDiaUrl
            ? `<a class="badge-link dia-link" href="${effectiveDiaUrl}" target="_blank" rel="noopener">${this.escapeHtml(diaLabel)}</a>`
            : ''
        }
      </div>
    `;
  }

  private async jumpByHadithNo(hadithNo: number) {
    const idx = this.cachedSearchIndex ?? (await this.callbacks.onOpenSearch());
    this.cachedSearchIndex = idx;
    const hit = idx.find((e) => e.n === hadithNo || e.id === hadithNo);
    if (hit) {
      this.callbacks.onJumpToHadith(hit.b, hit.id);
    }
  }

  public async openSearch() {
    this.searchModalEl.classList.remove('hidden');
    this.searchInputEl.focus();
    if (!this.cachedSearchIndex) {
      this.searchResultsEl.innerHTML = `<div class="search-empty">Arama dizini yükleniyor…</div>`;
      this.cachedSearchIndex = await this.callbacks.onOpenSearch();
    }
    this.renderSearchResults();
  }

  public closeSearch() {
    this.searchModalEl.classList.add('hidden');
  }

  private renderSearchResults() {
    const q = this.searchInputEl.value.trim().toLowerCase().replace(/^#/, '');
    const bookHits = q
      ? this.manifest.books.filter(
          (b) =>
            b.titleTr.toLowerCase().includes(q) ||
            b.titleAr.includes(q) ||
            String(b.id) === q
        )
      : this.manifest.books.slice(0, 6);

    const hadithHits: SearchEntry[] = [];
    if (q && this.cachedSearchIndex) {
      const isNum = /^\d+$/.test(q);
      for (const e of this.cachedSearchIndex) {
        if (isNum) {
          if (String(e.n) === q || String(e.id) === q) hadithHits.push(e);
        } else if (
          e.tr.toLowerCase().includes(q) ||
          e.c.toLowerCase().includes(q) ||
          e.ar.includes(q)
        ) {
          hadithHits.push(e);
        }
        if (hadithHits.length >= 16) break;
      }
    }

    const parts: string[] = [];
    if (bookHits.length > 0) {
      parts.push(`<div class="search-group-title">${q ? 'Eşleşen Kitaplar' : 'İlk Kitaplar'}</div>`);
      for (const b of bookHits.slice(0, 8)) {
        parts.push(`
          <button class="search-item" data-sbook="${b.id}">
            <div>
              <strong>${String(b.id).padStart(2, '0')}. ${this.escapeHtml(b.titleTr)}</strong>
              <span class="search-sub">${b.babCount} Bâb · ${b.hadithCount} Hadis</span>
            </div>
            <span class="search-ar" dir="rtl">${this.escapeHtml(b.titleAr)}</span>
          </button>
        `);
      }
    }

    if (hadithHits.length > 0) {
      parts.push(`<div class="search-group-title">Eşleşen Hadisler</div>`);
      for (const h of hadithHits) {
        const b = this.manifest.books.find((x) => x.id === h.b);
        parts.push(`
          <button class="search-item" data-shadith="${h.id}" data-sbook="${h.b}">
            <div class="search-h-wrap">
              <strong>Hadis #${h.id}</strong> · <span>${this.escapeHtml(b?.titleTr ?? `Kitap ${h.b}`)} · Bâb ${h.bab}</span>
              <div class="search-snippet">${this.escapeHtml(h.tr)}</div>
            </div>
          </button>
        `);
      }
    }

    if (parts.length === 0) {
      parts.push(`<div class="search-empty">“${this.escapeHtml(q)}” ile eşleşen kitap veya hadis bulunamadı.</div>`);
    }

    this.searchResultsEl.innerHTML = parts.join('');
    this.searchResultsEl.querySelectorAll('.search-item').forEach((el) => {
      el.addEventListener('click', () => {
        const bookId = Number((el as HTMLElement).dataset.sbook);
        const hidStr = (el as HTMLElement).dataset.shadith;
        this.closeSearch();
        if (hidStr) {
          this.callbacks.onJumpToHadith(bookId, Number(hidStr));
        } else {
          this.callbacks.onJumpToBook(bookId);
        }
      });
    });
  }
}
