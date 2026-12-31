export interface CategoryMeta {
  id: string;
  order: number;
  titleTr: string;
  subtitleTr: string;
  bookRange: [number, number];
  symbolKey: string;
}

export interface BookSummary {
  id: number;
  slug: string;
  titleTr: string;
  titleAr: string;
  categoryId: string;
  symbolKey: string;
  summaryTr: string;
  hadithRange: [number, number];
  hadithCount: number;
  babCount: number;
  pdfFile: string;
  dataFile: string;
  pdfPageStart: number;
  pdfPageEnd: number;
}

export interface Manifest {
  title: string;
  editionSource: string;
  babTitlesSource?: string;
  totals: {
    books: number;
    babs: number;
    hadiths: number;
    pdfPages: number;
    pdfParts: number;
    taktiClusters: number;
    bookGraphEdges: number;
  };
  categories: CategoryMeta[];
  books: BookSummary[];
}

export interface Bab {
  babId: string;
  globalBabId: number;
  babNumberInBook: number;
  titleAr: string;
  titleTr: string;
  titleTrSource?: string;
  pdfPageStart: number;
  pdfPageEnd: number;
  hadithCount: number;
  hadithIds: number[];
}

export interface Hadith {
  id: number;
  baseNumber: number;
  arabicNumber: number;
  bookId: number;
  inBookNumber: number;
  babId: string;
  babNumberInBook: number;
  babTitleAr: string;
  babTitleTr?: string;
  pdfPage: number;
  arabicFull: string;
  isnadAr: string;
  matnAr: string;
  narratorsAr: string[];
  turkishFull: string;
  narratorTr: string;
  companion: string;
  matnTr: string;
  sharhNoteTr?: string;
  note?: string;
  turkishSource: string;
  groupedWith?: number[];
  tekrarRaw: number[];
  tekrar: number[];
  taktiClusterId: string;
  tahric: string;
  hadisVeritabaniUrl: string;
}

export interface BookDetail {
  id: number;
  slug: string;
  titleTr: string;
  titleAr: string;
  categoryId: string;
  symbolKey: string;
  summaryTr: string;
  hadithRange: [number, number];
  hadithCount: number;
  babCount: number;
  pdfFile: string;
  pdfPageStart: number;
  pdfPageEnd: number;
  babs: Bab[];
  hadiths: Hadith[];
}

export interface BookGraphEdge {
  source: number;
  target: number;
  weight: number;
  sampleClusters: string[];
}

export interface BookGraph {
  nodes: Array<{
    id: number;
    slug: string;
    titleTr: string;
    titleAr: string;
    categoryId: string;
    symbolKey: string;
    hadithCount: number;
    babCount: number;
  }>;
  edges: BookGraphEdge[];
}

export interface SearchEntry {
  id: number;
  n: number;
  b: number;
  bab: number;
  p: number;
  c: string;
  tr: string;
  ar: string;
  t?: string;
}

export type SceneLevel = 'root' | 'books' | 'babs';

export interface NarratorProfile {
  ar: string;
  tr: string;
  role: string;
  c: number;
  bc: number;
  topBooks: number[];
  teachers: string[];
  students: string[];
  sampleIds: number[];
  diaUrl: string;
}

export type NarratorIndex = Record<string, NarratorProfile>;

export interface HoverInfo {
  level: SceneLevel;
  title: string;
  subtitle: string;
  meta: string;
  arabic?: string;
}
