/**
 * A number column of a pricing schedule: prices take decimals, counts and limits whole numbers.
 * `minimum`: the smallest value allowed (default 0 for prices, 1 for counts and limits).
 */
export type PricingField = {
  field: string;
  label: string;
  placeholder: string;
  isPrice: boolean;
  minimum?: number;
};

export const getMinimum = ({ isPrice, minimum }: PricingField) => minimum ?? (isPrice ? 0 : 1);
