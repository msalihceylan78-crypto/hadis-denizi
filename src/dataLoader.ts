import type { Bab, BookDetail, BookGraph, Hadith, Manifest, NarratorIndex, SearchEntry } from './types';

const BASE_URL = import.meta.env.BASE_URL.endsWith('/')
  ? import.meta.env.BASE_URL
  : `${import.meta.env.BASE_URL}/`;

export const HAS_LOCAL_PDF: boolean =
  typeof __HAS_LOCAL_PDF__ !== 'undefined' ? __HAS_LOCAL_PDF__ : false;

let manifestCache: Manifest | null = null;
let graphCache: BookGraph | null = null;
let searchCache: SearchEntry[] | null = null;
let narratorCache: NarratorIndex | null = null;
const bookCache = new Map<number, BookDetail>();

export async function loadManifest(): Promise<Manifest> {
  if (manifestCache) return manifestCache;
  const res = await fetch(`${BASE_URL}data/manifest.json`);
  if (!res.ok) throw new Error('manifest.json yüklenemedi');
  manifestCache = (await res.json()) as Manifest;
  return manifestCache;
}

export async function loadBookGraph(): Promise<BookGraph> {
  if (graphCache) return graphCache;
  const res = await fetch(`${BASE_URL}data/ag/kitap-agi.json`);
  if (!res.ok) throw new Error('kitap-agi.json yüklenemedi');
  graphCache = (await res.json()) as BookGraph;
  return graphCache;
}

export async function loadBook(bookId: number): Promise<BookDetail> {
  const existing = bookCache.get(bookId);
  if (existing) return existing;
  const fn = `kitap-${String(bookId).padStart(3, '0')}.json`;
  const res = await fetch(`${BASE_URL}data/kitaplar/${fn}`);
  if (!res.ok) throw new Error(`${fn} yüklenemedi`);
  const data = (await res.json()) as BookDetail;
  bookCache.set(bookId, data);
  return data;
}

export async function loadSearchIndex(): Promise<SearchEntry[]> {
  if (searchCache) return searchCache;
  const res = await fetch(`${BASE_URL}data/arama-indeksi.json`);
  if (!res.ok) throw new Error('arama-indeksi.json yüklenemedi');
  searchCache = (await res.json()) as SearchEntry[];
  return searchCache;
}

export async function loadNarratorIndex(): Promise<NarratorIndex> {
  if (narratorCache) return narratorCache;
  const res = await fetch(`${BASE_URL}data/ag/raviler-indeks.json`);
  if (!res.ok) throw new Error('raviler-indeks.json yüklenemedi');
  narratorCache = (await res.json()) as NarratorIndex;
  return narratorCache;
}

export function normalizeNarratorKey(s: string): string {
  return String(s || '')
    .replace(/\s+(?:قَالَ|قَالَتْ|يَقُولُ|تَقُولُ|حَدَّثَهُمْ|حَدَّثَهُ|حَدَّثَتْهُ|أَخْبَرَهُ|أَخْبَرَتْهُ|بَلَغَهُ|يُحَدِّثُ)\s*$/gu, '')
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[،,.:؛"()\[\]ـ]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:وقال|قال|وقالت)\s+/u, '')
    .replace(/\s+ح$/u, '')
    .replace(/(^|\s)اب[يا](?=\s)/g, '$1ابو')
    .replace(/^انسا$/, 'انس')
    .trim();
}

export function getBabHadiths(bab: Bab, book: BookDetail): Hadith[] {
  const idSet = new Set(bab.hadithIds);
  return book.hadiths.filter((h) => idSet.has(h.id));
}

function truncateText(input: string, maxLen: number): string {
  const clean = input.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const slice = clean.slice(0, maxLen);
  const lastSpace = slice.lastIndexOf(' ');
  return (lastSpace > 18 ? slice.slice(0, lastSpace) : slice).trim() + '…';
}

/**
 * Bâb için öncelikle Türkçe başlığı (bab.titleTr) döndürür; yoksa ilk hadisin Türkçe metninden kısa etiket üretir.
 */
export function getBabDisplayLabel(bab: Bab, book: BookDetail): { short: string; full: string } {
  const short = `Bâb ${bab.babNumberInBook}`;
  const titleTr = (bab.titleTr || '').trim();
  if (titleTr) {
    return { short, full: titleTr };
  }

  const rawAr = (bab.titleAr || '').trim();
  const isGeneric = rawAr === 'باب' || rawAr === 'باب:' || rawAr.length <= 4;

  const firstHadith = bab.hadithIds.length
    ? book.hadiths.find((h) => h.id === bab.hadithIds[0])
    : undefined;

  if (!isGeneric) {
    const cleanAr = rawAr.replace(/^باب\s*:\s*/, '').trim();
    return { short, full: cleanAr };
  }

  if (firstHadith) {
    const arabicRe = /[\u0600-\u06FF]/;
    const quotes = [...firstHadith.matnTr.matchAll(/"([^"]{18,120})"/g)].map((m) => m[1].trim());
    const meaningfulQuote = quotes.find(
      (q) => !arabicRe.test(q) && !/^(?:dedi|evet|hayır|sonra|bunun)\b/i.test(q)
    );
    const snippetSource = meaningfulQuote || firstHadith.matnTr.replace(/[\u0600-\u06FF]+/g, ' ');
    const snippet = truncateText(snippetSource, 38);
    return { short, full: `“${snippet}”` };
  }

  return { short, full: rawAr || short };
}

export function getPdfOpenUrl(book: BookDetail | { id: number; pdfPageStart: number }, hadithPdfPage?: number): string {
  const fileName = `kitap-${String(book.id).padStart(3, '0')}.pdf`;
  if (hadithPdfPage && hadithPdfPage >= book.pdfPageStart) {
    const relPage = hadithPdfPage - book.pdfPageStart + 1;
    return `${BASE_URL}pdf/${fileName}#page=${relPage}`;
  }
  return `${BASE_URL}pdf/${fileName}`;
}
