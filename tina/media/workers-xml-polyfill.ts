import { DOMParser } from '@xmldom/xmldom';

// Cloudflare Workers (Pages Functions) では AWS SDK がブラウザ向けの XML パーサー (DOMParser / Node を使う) を
// 選ぶが、Workers には DOMParser が無く、ListObjectsV2 などの XML 応答の解釈が
// "DOMParser is not defined" で失敗する。DELETE や署名付き URL の発行は XML 応答を読まないため影響しない。
// 実行時に存在しないときだけ、同等の API を補う。
const scope = globalThis as unknown as { DOMParser?: unknown; Node?: unknown };
scope.DOMParser ??= DOMParser;
scope.Node ??= { ELEMENT_NODE: 1, TEXT_NODE: 3 };
