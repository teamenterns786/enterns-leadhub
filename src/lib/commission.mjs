// Percentages are whole numbers and amounts are integer minor currency units.
export const DEFAULT_COMMISSION = Object.freeze({ artist: 50, salesperson: 20, company: 30 });

export function splitCommission(amountMinor, percentages = DEFAULT_COMMISSION) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) {
    throw new RangeError("Amount must be a non-negative safe integer in minor units");
  }
  const { artist, salesperson, company } = percentages;
  const values = [artist, salesperson, company];
  if (values.some(p => !Number.isInteger(p) || p < 0 || p > 100) ||
      artist + salesperson + company !== 100) {
    throw new RangeError("Commission percentages must be whole numbers totaling 100");
  }
  // Round employee shares down; assign remaining minor units to company.
  const total = BigInt(amountMinor);
  const artistMinor = Number(total * BigInt(artist) / 100n);
  const salespersonMinor = Number(total * BigInt(salesperson) / 100n);
  return {
    artist: artistMinor,
    salesperson: salespersonMinor,
    company: amountMinor - artistMinor - salespersonMinor
  };
}
