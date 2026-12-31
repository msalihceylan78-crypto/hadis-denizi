import './style.css';
import { loadBook, loadBookGraph, loadManifest, loadSearchIndex } from './dataLoader';
import { BuhariWaterScene } from './scene/BuhariWaterScene';
import { OverlayUI } from './ui/OverlayUI';
import type { Bab, BookDetail, Hadith, SceneLevel } from './types';

async function bootstrap() {
  const sceneRoot = document.getElementById('scene-root')!;
  const hudRoot = document.getElementById('hud-root')!;

  const [manifest, bookGraph] = await Promise.all([loadManifest(), loadBookGraph()]);

  let currentLevel: SceneLevel = 'root';
  let currentBook: BookDetail | null = null;
  let scene!: BuhariWaterScene;

  const ui = new OverlayUI(hudRoot, manifest, {
    onGoRoot: () => {
      currentBook = null;
      scene.goToRoot();
    },
    onGoBooks: () => {
      currentBook = null;
      scene.goToBooks();
    },
    onBack: () => {
      if (ui.isSearchOpen()) {
        ui.closeSearch();
        return;
      }
      if (ui.isReaderOpen()) {
        ui.hideReader();
        scene.clearBabSelection();
        return;
      }
      if (currentLevel === 'babs') {
        currentBook = null;
        scene.goToBooks();
      } else if (currentLevel === 'books') {
        scene.goToRoot();
      }
    },
    onSelectCategory: (catId) => {
      scene.setCategoryFilter(catId);
    },
    onOpenSearch: () => loadSearchIndex(),
    onJumpToBook: async (bookId) => {
      await openBookById(bookId);
    },
    onJumpToHadith: async (bookId, hadithNo) => {
      await openBookById(bookId, hadithNo);
    },
    onSelectHadithInBab: (hadith: Hadith) => {
      scene.highlightHadith(hadith.id);
    },
    onCloseReader: () => {
      ui.hideReader();
      scene.clearBabSelection();
    },
  });

  async function openBookById(bookId: number, focusHadithId?: number) {
    ui.setLoading(true, `Kitap ${bookId} açılıyor…`);
    try {
      const book = await loadBook(bookId);
      currentBook = book;
      let focusBab: Bab | undefined;
      let focusHadith: Hadith | undefined;
      if (focusHadithId !== undefined) {
        focusHadith =
          book.hadiths.find((h) => h.id === focusHadithId) ||
          book.hadiths.find((h) => h.baseNumber === Math.floor(focusHadithId));
        if (focusHadith) {
          focusBab = book.babs.find((b) => b.babId === focusHadith!.babId);
        }
      }
      scene.openBook(book, focusBab?.babId, focusHadith?.id);
      ui.setLevel('babs', book);
      if (focusBab && focusHadith) {
        ui.openReader(book, focusBab, focusHadith);
      }
    } finally {
      ui.setLoading(false);
    }
  }

  scene = new BuhariWaterScene(sceneRoot, manifest, bookGraph, {
    onLevelChange: (lvl) => {
      currentLevel = lvl;
      ui.setLevel(lvl, lvl === 'babs' ? currentBook : null);
    },
    onHoverChange: (info) => {
      ui.setHoverInfo(info);
    },
    onSelectBook: (bookId) => {
      void openBookById(bookId);
    },
    onSelectBab: (book, bab, hadith) => {
      ui.openReader(book, bab, hadith);
    },
    onSelectHadithOrb: (book, bab, hadith) => {
      ui.openReader(book, bab, hadith);
    },
  });

  // Klavye kısayolları
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (ui.isSearchOpen()) ui.closeSearch();
      else if (ui.isReaderOpen()) {
        ui.hideReader();
        scene.clearBabSelection();
      } else if (currentLevel === 'babs') {
        currentBook = null;
        scene.goToBooks();
      } else if (currentLevel === 'books') {
        scene.goToRoot();
      }
    } else if ((e.key === '/' || (e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey))) && !ui.isSearchOpen()) {
      e.preventDefault();
      void ui.openSearch();
    }
  });
}

bootstrap().catch((err) => {
  const hud = document.getElementById('hud-root');
  if (hud) {
    hud.innerHTML = `<div style="position:fixed;inset:24px;display:flex;align-items:center;justify-content:center;color:#f9dfa0;background:rgba(8,30,25,0.92);border:1px solid #e9c46a;border-radius:16px;padding:24px;text-align:center;">Uygulama başlatılamadı: ${String(err)}</div>`;
  }
  console.error(err);
});
