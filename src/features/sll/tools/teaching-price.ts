import { suggestTeachingPrice } from './calculations';
import { MAX_PRICE_CENTS } from './fees';
import { parseDecimalInput } from './number-input';

export type TeachingPriceInput = {
  seller: 'cpf' | 'cnpj' | '';
  volume: 'yes' | 'no' | 'unknown' | '';
  product: string;
  markup: number;
};

export const EMPTY_TEACHING_PRICE: TeachingPriceInput = {
  seller: '',
  volume: '',
  product: '',
  markup: 0,
};

export function readTeachingPriceInput(form: Pick<FormData, 'get'>): TeachingPriceInput {
  const seller = form.get('seller');
  const volume = form.get('volume');
  const product = form.get('product');
  const markup = Number(form.get('markup'));

  return {
    seller: seller === 'cpf' || seller === 'cnpj' ? seller : '',
    volume: volume === 'yes' || volume === 'no' || volume === 'unknown' ? volume : '',
    product: typeof product === 'string' ? product.slice(0, 24) : '',
    markup: Number.isInteger(markup) && markup >= 0 && markup <= 100 ? markup : 0,
  };
}

// A estimativa da aula inclui a taxa por precaução. No detalhe, a aluna confirma a faixa.
export function priceDefaults({ seller, volume, product }: TeachingPriceInput) {
  if (seller === 'cnpj') return { policy: 'cnpj', product };
  if (seller === 'cpf' && volume === 'yes') return { policy: 'cpf-volume', product };
  if (seller === 'cpf' && volume === 'no') return { policy: 'cpf', product };
  return { policy: '', product };
}

export function calculateTeachingPrice({ seller, volume, product, markup }: TeachingPriceInput) {
  if (!seller || (seller === 'cpf' && !volume)) {
    return {};
  }

  const productCents = parseDecimalInput(product);
  if (productCents === null || productCents === 0) {
    return { productError: 'Informe um custo maior que zero, com até duas casas decimais.' };
  }

  if (productCents > MAX_PRICE_CENTS) {
    return { productError: 'Use no máximo R$ 1.000.000,00.' };
  }

  try {
    const result = suggestTeachingPrice(
      {
        productCents,
        packagingCents: 0,
        shippingCents: 0,
        otherCents: 0,
        advertisingCents: 0,
        taxBps: 0,
        extraFeeBps: 0,
        policy: { mode: 'shopee', seller, moreThan450Orders: seller === 'cpf' && volume !== 'no' },
      },
      markup,
    );
    return { result };
  } catch (error) {
    return {
      calculationError:
        error instanceof Error ? error.message : 'Não foi possível calcular o preço.',
    };
  }
}
