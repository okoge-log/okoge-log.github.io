import { siteConfig } from '../config/site';
import documentsJson from '../data/documents.json';
import documentsMeta from '../data/documents.meta.json';
import { loadFromApi } from './data-source';
import { normalizeDocuments } from './documents';
import type { DocumentEntry } from './types';

/** ビルド時 (Astro サーバー側) 専用。クライアントのバンドルには含めない */
const DOCUMENTS = normalizeDocuments(documentsJson);
export const documentsVersion = (): string => (documentsMeta as { fetchedAt?: string }).fetchedAt ?? '';
export const loadDocumentsAtBuild = (): Promise<DocumentEntry[]> => loadFromApi(siteConfig.documentsApiUrl, normalizeDocuments, DOCUMENTS, '資料');
