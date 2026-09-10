export const isFinancialOrderEligible = (createdAt, cutoverAt) => {
  const createdMs = typeof createdAt === 'string' ? Date.parse(createdAt) : Number.NaN;
  if (!Number.isFinite(createdMs)) return false;
  if (!cutoverAt) return true;
  const cutoverMs = Date.parse(cutoverAt);
  if (!Number.isFinite(cutoverMs)) return false;
  return createdMs >= cutoverMs;
};
