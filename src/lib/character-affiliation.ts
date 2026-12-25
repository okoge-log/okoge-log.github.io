/** 所属先ホバーに出す備考。専用欄を優先し、空なら学校名・所属の備考を使う。 */
export function characterAffiliationNote(entry: {
  otherAffiliation?: string;
  otherAffiliationNote?: string;
  note?: string;
}): string {
  const dedicated = (entry.otherAffiliationNote || '').trim();
  if (dedicated) return dedicated;
  const note = (entry.note || '').trim();
  if (entry.otherAffiliation && /学校名|所属/.test(note)) return note;
  return '';
}
