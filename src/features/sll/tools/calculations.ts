import { feeAt, feeBands, MAX_PRICE_CENTS, type FeePolicy } from './fees';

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
    if (!Number.isSafeInteger(value) || value < 0 || value > MAX_PRICE_CENTS)
      throw new Error('Confira os custos informados.');
  }
  for (const value of [costs.taxBps, costs.extraFeeBps]) {
    if (!Number.isInteger(value) || value < 0 || value > 10_000)
      throw new Error('Confira os percentuais informados.');
  }
  if (
    costs.policy.mode === 'custom' &&
    (!Number.isInteger(costs.policy.commissionBps) ||
      costs.policy.commissionBps < 0 ||
      costs.policy.commissionBps > 10_000 ||
      !Number.isSafeInteger(costs.policy.fixedCents) ||
      costs.policy.fixedCents < 0 ||
      costs.policy.fixedCents > MAX_PRICE_CENTS)
  )
    throw new Error('Confira as taxas personalizadas.');
}

/** Uma venda de uma unidade. Cupom bancado pela loja já está descontado do preço recebido. */
export function calculateSale(priceCents: number, costs: SaleCosts) {
  validateCosts(costs);
  if (!Number.isSafeInteger(priceCents) || priceCents < 1 || priceCents > MAX_PRICE_CENTS)
    throw new Error('Informe um preço maior que zero, até R$ 1.000.000.');
  const fee = feeAt(priceCents, costs.policy);
  const taxCents = Math.round((priceCents * costs.taxBps) / 10_000);
  const extraFeeCents = Math.round((priceCents * costs.extraFeeBps) / 10_000);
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
  if (!Number.isInteger(targetMarginBps) || targetMarginBps < 0 || targetMarginBps >= 10_000) {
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
  for (const band of feeBands(costs.policy)) {
    const variableBps =
      band.commissionBps +
      (band.fixedRateBps ?? 0) +
      costs.taxBps +
      costs.extraFeeBps +
      targetMarginBps;
    if (variableBps >= 10_000) {
      continue;
    }

    const fixed =
      costs.productCents +
      costs.packagingCents +
      costs.shippingCents +
      costs.otherCents +
      costs.advertisingCents +
      band.fixedCents +
      targetProfitCents;
    const available = 10_000 - variableBps;
    // Quatro arredondamentos podem oscilar: uma busca binária perderia o primeiro preço válido.
    // Estes limites cobrem todo o erro possível (2 centavos nas taxas + 1 na margem).
    const start = Math.max(band.min, Math.ceil(((fixed - 2) * 10_000) / available));
    // Se o preço estimado ficou abaixo da faixa, o primeiro preço dela ainda pode atingir a margem.
    const estimatedEnd = Math.max(band.min, Math.ceil(((fixed + 3) * 10_000) / available));
    const end = Math.min(band.max, estimatedEnd);
    // A busca para no teto: sem preço achado, o necessário ficou acima de R$ 1.000.000,00.
    if (band.max === MAX_PRICE_CENTS && estimatedEnd > band.max) {
      aboveMaximum = true;
    }

    for (let price = start; price <= end; price++) {
      const candidate = calculateSale(price, costs);
      const requiredProfit = targetProfitCents + Math.ceil((price * targetMarginBps) / 10_000);
      if (candidate.profitCents < requiredProfit) {
        continue;
      }

      if (!best || price < best.priceCents) {
        best = candidate;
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
    discountBps >= 10_000 ||
    !Number.isSafeInteger(couponCents) ||
    couponCents < 0 ||
    couponCents > MAX_PRICE_CENTS
  )
    throw new Error('Confira o desconto e o cupom.');
  const original = calculateSale(priceCents, costs);
  const discountCents = Math.round((priceCents * discountBps) / 10_000);
  const finalPrice = priceCents - discountCents - couponCents;
  if (finalPrice < 1) throw new Error('O desconto e o cupom devem deixar um preço maior que zero.');
  const discounted = calculateSale(finalPrice, costs);
  return {
    original,
    discounted,
    discountCents,
    couponCents,
    profitDifferenceCents: discounted.profitCents - original.profitCents,
  };
}

/**
 * Quantas vezes o preço cobre a verba (ROAS), arredondado pra cima no centésimo. A conta é feita em
 * inteiros: em ponto flutuante, 1100 / 1000 * 100 dá 110,00000000000001 e o arredondamento pra
 * cima mostrava 1,11× em vez de 1,10×.
 */
export function roasRoundedUp(priceCents: number, budgetCents: number): number | null {
  if (!Number.isSafeInteger(priceCents) || !Number.isSafeInteger(budgetCents)) return null;
  if (priceCents < 0 || budgetCents <= 0) return null;
  const scaled = priceCents * 100;
  let hundredths = Math.floor(scaled / budgetCents);
  // A divisão em ponto flutuante pode errar por um; o resto em inteiros confirma.
  while (hundredths * budgetCents > scaled) hundredths--;
  while ((hundredths + 1) * budgetCents <= scaled) hundredths++;
  if (hundredths * budgetCents < scaled) hundredths++;
  return hundredths / 100;
}

export function advertisingLimits(priceCents: number, costs: SaleCosts, targetMarginBps: number) {
  if (!Number.isInteger(targetMarginBps) || targetMarginBps < 0 || targetMarginBps >= 10_000)
    throw new Error('Confira a margem desejada.');
  const sale = calculateSale(priceCents, { ...costs, advertisingCents: 0 });
  const remainingCents = sale.profitCents;
  const targetProfitCents = Math.ceil((priceCents * targetMarginBps) / 10_000);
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
