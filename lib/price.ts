/** Money as the shop pages write it. The one place for the word or sign of the currency. */
export const price = (halalas: number) => (halalas / 100).toLocaleString("en-US", { minimumFractionDigits: 2 }) + " SAR";
