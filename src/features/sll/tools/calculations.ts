import {
  BASIS_POINTS,
  feeAt,
  feeBands,
  feesInBand,
  MAX_PRICE_CENTS,
  rateCents,
  type FeePolicy,
} from './fees';

export type SaleCosts = {
  productCents: number;
  packagingCents: number;
  shippingCents: number;
  otherCents: number;
  advertisingCents: number;
  taxBps: number;
  extraFeeBps: number;
  policy: FeePolicy;
};

export type SaleResult = ReturnType<typeof calculateSale>;

function validateCosts(costs: SaleCosts) {
  for (const value of [
    costs.productCents,
    costs.packagingCents,
    costs.shippingCents,
    costs.otherCents,
    costs.advertisingCents,
  ]) {
    if (!Number.isSafeInteger(value) || value < 0 || value > MAX_PRICE_CENTS) {
      throw new Error('Confira os custos informados.');
    }
  }

  for (const value of [costs.taxBps, costs.extraFeeBps]) {
    if (!Number.isInteger(value) || value < 0 || value > BASIS_POINTS) {
      throw new Error('Confira os percentuais informados.');
    }
  }

  if (
    costs.policy.mode === 'custom' &&
    (!Number.isInteger(costs.policy.commissionBps) ||
      costs.policy.commissionBps < 0 ||
      costs.policy.commissionBps > BASIS_POINTS ||
      !Number.isSafeInteger(costs.policy.fixedCents) ||
      costs.policy.fixedCents < 0 ||
      costs.policy.fixedCents > MAX_PRICE_CENTS)
  ) {
    throw new Error('Confira as taxas personalizadas.');
  }
}

/** Calculate one sale using the amount received after any seller-funded coupon. */
export function calculateSale(priceCents: number, costs: SaleCosts) {
  validateCosts(costs);
  if (!Number.isSafeInteger(priceCents) || priceCents < 1 || priceCents > MAX_PRICE_CENTS) {
    throw new Error('Informe um preço maior que zero, até R$ 1.000.000.');
  }

  return saleWithFees(priceCents, costs, feeAt(priceCents, costs.policy));
}

function saleWithFees(priceCents: number, costs: SaleCosts, fee: ReturnType<typeof feeAt>) {
  const taxCents = rateCents(priceCents, costs.taxBps);
  const extraFeeCents = rateCents(priceCents, costs.extraFeeBps);
  const operationalCents =
    costs.productCents + costs.packagingCents + costs.shippingCents + costs.otherCents;
  const totalCents =
    operationalCents +
    fee.commissionCents +
    fee.fixedCents +
    taxCents +
    extraFeeCents +
    costs.advertisingCents;
  const profitCents = priceCents - totalCents;
  return {
    priceCents,
    ...fee,
    taxCents,
    extraFeeCents,
    operationalCents,
    advertisingCents: costs.advertisingCents,
    totalCents,
    profitCents,
    marginPercent: (profitCents / priceCents) * 100,
  };
}

/** Busca em cada faixa: cobrar mais pode reduzir o lucro quando muda a taxa fixa. */
export function suggestPrice(costs: SaleCosts, targetMarginBps: number): SaleResult {
  if (
    !Number.isInteger(targetMarginBps) ||
    targetMarginBps < 0 ||
    targetMarginBps >= BASIS_POINTS
  ) {
    throw new Error('A margem desejada deve ficar entre 0% e 99,99%.');
  }

  return findPrice(costs, targetMarginBps, 0);
}

export const TEACHING_DISCOUNT_PERCENT = 20;

export function suggestTeachingPrice(costs: SaleCosts, markupPercent: number) {
  if (!Number.isInteger(markupPercent) || markupPercent < 0 || markupPercent > 100) {
    throw new Error('Escolha um lucro entre 0% e 100% do custo do produto.');
  }

  const targetProfitCents = Math.ceil((costs.productCents * markupPercent) / 100);
  const sale = findPrice(costs, 0, targetProfitCents);
  const listPriceCents = Math.ceil((sale.priceCents * 100) / (100 - TEACHING_DISCOUNT_PERCENT));
  return { sale, listPriceCents, promotionDiscountCents: listPriceCents - sale.priceCents };
}

function findPrice(
  costs: SaleCosts,
  targetMarginBps: number,
  targetProfitCents: number,
): SaleResult {
  validateCosts(costs);
  let best: SaleResult | undefined;
  let aboveMaximum = false;
  const operatingCosts =
    costs.productCents +
    costs.packagingCents +
    costs.shippingCents +
    costs.otherCents +
    costs.advertisingCents +
    targetProfitCents;
  for (const band of feeBands(costs.policy)) {
    const fixedRateBps = band.fixedRateBps ?? 0;
    const variableBps =
      band.commissionBps + fixedRateBps + costs.taxBps + costs.extraFeeBps + targetMarginBps;
    const fixed = operatingCosts + band.fixedCents;
    const available = BASIS_POINTS - variableBps;
    let start = band.min;
    let end = Math.min(band.max, start + BASIS_POINTS - 1);
    if (available > 0) {
      // Quatro arredondamentos podem oscilar: uma busca binária perderia o primeiro preço válido.
      // Estes limites cobrem todo o erro possível (2 centavos nas taxas + 1 na margem).
      start = Math.max(band.min, Math.ceil(((fixed - 2) * BASIS_POINTS) / available));
      // Se o preço estimado ficou abaixo da faixa, o primeiro preço dela ainda pode atingir a margem.
      const estimatedEnd = Math.max(band.min, Math.ceil(((fixed + 3) * BASIS_POINTS) / available));
      end = Math.min(band.max, estimatedEnd);
      // A busca para no teto: sem preço achado, o necessário ficou acima de R$ 1.000.000,00.
      if (band.max === MAX_PRICE_CENTS && estimatedEnd > band.max) {
        aboveMaximum = true;
      }
    } else if (fixed >= 2) {
      // As taxas não arredondam pra baixo dois centavos inteiros, e a margem nunca arredonda pra
      // baixo: com as taxas tomando o preço todo, nenhum preço da faixa cobre os custos.
      continue;
    }

    // Sem inclinação positiva, somar 10.000 centavos repete o padrão dos arredondamentos e não
    // melhora a margem: um período basta nesse caso.
    for (let price = start; price <= end; price++) {
      const variableFees =
        rateCents(price, band.commissionBps) +
        rateCents(price, fixedRateBps) +
        rateCents(price, costs.taxBps) +
        rateCents(price, costs.extraFeeBps);
      const requiredProfit = Math.ceil((price * targetMarginBps) / BASIS_POINTS);
      if (price - fixed - variableFees < requiredProfit) {
        continue;
      }

      if (!best || price < best.priceCents) {
        best = saleWithFees(price, costs, feesInBand(price, band));
      }

      break;
    }
  }

  if (!best && aboveMaximum) {
    throw new Error(
      'Com esses custos e percentuais, o preço passaria de R$ 1.000.000,00. Confira os valores ou reduza a margem.',
    );
  }

  if (!best) {
    throw new Error(
      'Com esses custos e percentuais, não há preço que alcance a margem desejada. Confira as taxas ou reduza a margem.',
    );
  }

  return best;
}

export function simulateDiscount(
  priceCents: number,
  discountBps: number,
  couponCents: number,
  costs: SaleCosts,
) {
  if (
    !Number.isInteger(discountBps) ||
    discountBps < 0 ||
    discountBps >= BASIS_POINTS ||
    !Number.isSafeInteger(couponCents) ||
    couponCents < 0 ||
    couponCents > MAX_PRICE_CENTS
  ) {
    throw new Error('Confira o desconto e o cupom.');
  }

  const original = calculateSale(priceCents, costs);
  const discountCents = rateCents(priceCents, discountBps);
  const finalPrice = priceCents - discountCents - couponCents;
  if (finalPrice < 1) {
    throw new Error('O desconto e o cupom devem deixar um preço maior que zero.');
  }

  const discounted = calculateSale(finalPrice, costs);
  return {
    original,
    discounted,
    discountCents,
    couponCents,
    profitDifferenceCents: discounted.profitCents - original.profitCents,
  };
}

/** Round the required ROAS up to a hundredth within the calculator's monetary range. */
export function roasRoundedUp(priceCents: number, budgetCents: number): number | null {
  if (
    !Number.isSafeInteger(priceCents) ||
    priceCents < 0 ||
    priceCents > MAX_PRICE_CENTS ||
    !Number.isSafeInteger(budgetCents) ||
    budgetCents <= 0 ||
    budgetCents > MAX_PRICE_CENTS
  ) {
    return null;
  }

  return Math.floor((priceCents * 100 + budgetCents - 1) / budgetCents) / 100;
}

export function advertisingLimits(priceCents: number, costs: SaleCosts, targetMarginBps: number) {
  if (
    !Number.isInteger(targetMarginBps) ||
    targetMarginBps < 0 ||
    targetMarginBps >= BASIS_POINTS
  ) {
    throw new Error('Confira a margem desejada.');
  }

  const sale = calculateSale(priceCents, { ...costs, advertisingCents: 0 });
  const remainingCents = sale.profitCents;
  const targetProfitCents = Math.ceil((priceCents * targetMarginBps) / BASIS_POINTS);
  const targetBudgetCents = Math.max(0, remainingCents - targetProfitCents);
  return {
    sale,
    breakEvenBudgetCents: Math.max(0, remainingCents),
    targetBudgetCents,
    targetProfitCents,
    breakEvenRoas: roasRoundedUp(priceCents, remainingCents),
    targetRoas: roasRoundedUp(priceCents, targetBudgetCents),
  };
}
