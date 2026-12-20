export enum AppStatus {
  Idle = 'idle',
  Analyzing = 'analyzing',
  Success = 'success',
  Error = 'error',
}

export interface BookDetails {
  title: string;
  author: string;
  year: string;
  publisher: string;
  isbn?: string;
  genre?: string;
  circulation?: string;
  pageCount?: number;
  format?: string;
}

export interface PriceSource {
  url: string;
  title?: string;
}

export interface PriceAnalysis {
  suggestedPrice: number;
  min_price: number;
  max_price: number;
  findbookUrl: string;
  sources?: PriceSource[];
}

export interface AdContent {
  title: string;
  description: string;
}

export interface BookAnalysisResult {
  bookDetails: BookDetails;
  priceAnalysis: PriceAnalysis;
  adContent: AdContent;
}

export type Theme = 'light' | 'dark' | 'system';

export interface AppSettings {
  theme: Theme;
  model: string;
  prompt: string;
  useWebSearch?: boolean;
}

export interface HistoryEntry {
  id: string;
  result: BookAnalysisResult;
  images: string[];
  timestamp: number;
}

export type UploadMode = 'single' | 'batch';

export type BatchItemStatus = 'pending' | 'processing' | 'done' | 'error';

export interface BatchItem {
  id: string;
  file: File;
  previewUrl: string | null;
  condition: string;
  comment: string;
  status: BatchItemStatus;
  result?: BookAnalysisResult;
  error?: string;
  historyId?: string;
}

