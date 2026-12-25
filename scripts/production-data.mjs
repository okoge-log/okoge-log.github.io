/** /manage から本番へ載せるデータ。画面のコードとメンテナンス設定は含めない。 */
import { WORK_DATA_FILES } from './lib/work-data.mjs';

export const PRODUCTION_DATA_FILES = [...WORK_DATA_FILES];

export const productionDataPath = (name) => `src/data/${name}`;

export function isProductionDataPath(filePath) {
  const name = String(filePath || '').replace(/^src\/data\//, '');
  return PRODUCTION_DATA_FILES.includes(name) && filePath === productionDataPath(name);
}
