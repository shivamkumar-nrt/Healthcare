/**
 * The arithmetic the item form shows back to the pharmacist as they type.
 *
 * All of it is derived from fields already on the form, so none of it is sent
 * — the server recomputes what it stores. It is here to answer the two
 * questions somebody filling this in is actually asking: "have I described the
 * pack correctly" and "am I selling this at a loss".
 */

export interface PackLadderInput {
  caseLabel: string;
  purchaseUnitsPerCase: number;
  purchaseLabel: string;
  unitsPerPurchaseUnit: number;
  salesLabel: string;
}

/**
 * The pack ladder in the words the client used: 1 Box = 10 Strips = 100 Tablets.
 *
 * Empty when there is nothing worth saying — an item bought and sold in the
 * same unit has no ladder, and printing "1 bottle = 1 bottle" is noise.
 */
export function describePackLadder(pack: PackLadderInput): string {
  const perPurchase = Math.max(1, Math.trunc(pack.unitsPerPurchaseUnit || 1));
  const perCase = Math.max(1, Math.trunc(pack.purchaseUnitsPerCase || 1));
  const sales = pack.salesLabel.trim() || 'unit';
  const purchase = pack.purchaseLabel.trim() || sales;
  const outer = pack.caseLabel.trim();

  const steps: string[] = [];
  if (outer && perCase > 1) {
    steps.push(`1 ${outer}`, `${perCase} ${purchase}`);
  } else if (perPurchase > 1) {
    steps.push(`1 ${purchase}`);
  }
  if (perPurchase > 1) {
    const total = outer && perCase > 1 ? perCase * perPurchase : perPurchase;
    steps.push(`${total} ${sales}`);
  }

  return steps.length > 1 ? steps.join(' = ') : '';
}

/**
 * What is wrong with the ladder, if anything.
 *
 * The case that matters: a pack of 15 whose purchase unit and sales unit are
 * both called "Strip" describes 1 Strip = 15 Strip, which is not a pack — it
 * is two fields disagreeing. Left alone it reaches stock as a real conversion
 * and every count from then on is out by fifteen.
 */
export function packLadderProblem(pack: PackLadderInput): string | null {
  const sales = pack.salesLabel.trim().toLowerCase();
  const purchase = pack.purchaseLabel.trim().toLowerCase();
  const outer = pack.caseLabel.trim().toLowerCase();
  const perPurchase = Math.max(1, Math.trunc(pack.unitsPerPurchaseUnit || 1));
  const perCase = Math.max(1, Math.trunc(pack.purchaseUnitsPerCase || 1));

  if (perPurchase > 1 && sales && sales === purchase) {
    return `A ${pack.purchaseLabel.trim()} cannot hold ${perPurchase} of itself. Set the sales unit to what you actually count — tablets, ml — or set units per pack back to 1.`;
  }
  if (perCase > 1 && outer && outer === purchase) {
    return `A ${pack.caseLabel.trim()} cannot hold ${perCase} of itself. Name the case something above the purchase unit.`;
  }
  return null;
}

/** Sales units in one case, which is what a purchase in cases lands as. */
export function salesUnitsPerCase(pack: PackLadderInput): number {
  return (
    Math.max(1, Math.trunc(pack.purchaseUnitsPerCase || 1)) *
    Math.max(1, Math.trunc(pack.unitsPerPurchaseUnit || 1))
  );
}

export interface MarginInput {
  purchasePrice: number;
  sellingPrice: number;
  mrp: number;
}

export type MarginTone = 'loss' | 'thin' | 'ok';

export interface MarginView {
  /** Rupees per sales unit. */
  amount: number;
  /** Percent of the selling price, which is how a pharmacy quotes margin. */
  percent: number;
  tone: MarginTone;
  /** Said out loud only when something is wrong. */
  warning: string | null;
}

/**
 * Margin on one sales unit, and whether it is worth a second look.
 *
 * Percent of selling price rather than of cost: that is the number on a
 * distributor's rate list, and quoting the other one would have the form and
 * the invoice disagreeing about the same item.
 *
 * Selling above MRP is called out separately from selling below cost. Both are
 * mistakes, but only one of them is illegal.
 */
export function marginView(input: MarginInput): MarginView | null {
  const cost = Number(input.purchasePrice) || 0;
  const price = Number(input.sellingPrice) || 0;
  const mrp = Number(input.mrp) || 0;
  if (price <= 0) return null;

  const amount = Math.round((price - cost) * 100) / 100;
  const percent = Math.round((amount / price) * 1000) / 10;

  if (mrp > 0 && price > mrp) {
    return {
      amount,
      percent,
      tone: 'loss',
      warning: 'The selling price is above MRP, which cannot be billed.',
    };
  }
  if (cost > 0 && amount < 0) {
    return {
      amount,
      percent,
      tone: 'loss',
      warning: 'This sells below what it cost.',
    };
  }
  if (cost > 0 && percent < 5) {
    return { amount, percent, tone: 'thin', warning: null };
  }
  return { amount, percent, tone: 'ok', warning: null };
}

/**
 * Whether an expiry date is worth querying before the item is even saved.
 *
 * Opening stock that expired last month is nearly always a typo in the year,
 * and catching it here is cheaper than a write-off later.
 */
export function expiryWarning(
  expiryDate: string,
  today = new Date(),
): string | null {
  if (!expiryDate) return null;
  const expiry = new Date(`${expiryDate}T00:00:00`);
  if (Number.isNaN(expiry.getTime())) return null;

  const days = Math.floor(
    (expiry.getTime() - new Date(today.toDateString()).getTime()) / 86_400_000,
  );
  if (days < 0) return 'This date has already passed.';
  if (days <= 90) return `Expires in ${days} day${days === 1 ? '' : 's'}.`;
  return null;
}
