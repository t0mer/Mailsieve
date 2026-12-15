const count = new Intl.NumberFormat();
const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 0 });

export const formatCount = (n: number) => count.format(n);
/** A share as a whole percentage, or an em dash when there is nothing to divide. */
export const formatPercent = (n: number | null) => (n === null ? "—" : percent.format(n));
