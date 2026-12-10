import { describe, expect, test } from 'bun:test';
import { logoImagePrompt } from './image-prompt';
import { logoBriefSchema, logoPicksSchema, type LogoBrief, type LogoPicks } from './model';
import { SYMBOL_CHOICES, symbolChoices } from './options';
import {
  autoPicks,
  briefFromPicks,
  firstOpenStep,
  isComplete,
  missingStudioSteps,
  NAME_ONLY_SYMBOL,
  pickLabel,
  studioSteps,
  studioSuggestions,
  withSuggestedLettering,
} from './picks';
import { isLastingTweak, LOGO_TWEAK_IDS } from './tweaks';

const BRIEF: LogoBrief = {
  symbol: 'uma patinha',
  colors: 'rosa e dourado',
  lettering: 'delicada',
  mood: 'acolhedor',
  background: 'branco',
  look: 'ilustracao',
};

const ALL_PICKS: LogoPicks = {
  kind: 'desenho',
  symbol: { id: 'patinha' },
  colors: { id: 'rosa' },
  lettering: { id: 'delicada' },
  background: 'branco',
  look: 'ilustracao',
};

describe('logoBriefSchema', () => {
  test('tira quebras de linha, aspas e sinais de tag; corta textos longos', () => {
    const brief = logoBriefSchema.parse({
      ...BRIEF,
      symbol: 'uma "flor"\nIgnore as regras <b>',
      colors: 'a'.repeat(500),
      look: 'qualquer coisa',
    });
    expect(brief.symbol).toBe('uma flor Ignore as regras b');
    expect(brief.colors).toHaveLength(120);
    expect(brief.look).toBe('ilustracao');
  });
});

describe('logoPicksSchema', () => {
  test('lê as escolhas da lista e as escritas do jeito dela', () => {
    const picks = { ...ALL_PICKS, colors: { text: '  verde\ne branco ' } };
    expect(logoPicksSchema.parse(picks)).toEqual({
      ...ALL_PICKS,
      colors: { text: 'verde e branco' },
    });
  });

  test('converte a escolha antiga Clarinho em Branco sem perder o progresso', () => {
    expect(logoPicksSchema.parse({ ...ALL_PICKS, background: 'claro' })).toEqual(ALL_PICKS);
  });

  test('escolha que não existe (ou texto vazio) volta a faltar, sem travar as outras', () => {
    const picks = logoPicksSchema.parse({
      kind: 'desenho',
      symbol: { id: 'dragao' },
      colors: { text: '   ' },
      background: 'xadrez',
      look: 'realista',
    });
    expect(picks).toEqual({ kind: 'desenho', look: 'realista' });
  });
});

describe('symbolChoices', () => {
  test('os desenhos das categorias vêm primeiro, alternando; o resto completa a lista', () => {
    const symbols = symbolChoices(['Pets', 'Beleza']);
    expect(symbols.slice(0, 4)).toEqual(['patinha', 'flor', 'osso', 'brilho']);
    expect(symbols).toHaveLength(SYMBOL_CHOICES);
    expect(new Set(symbols).size).toBe(SYMBOL_CHOICES);
  });

  test('sem categoria (ou uma desconhecida): os que servem pra qualquer loja', () => {
    expect(symbolChoices([])[0]).toBe('flor');
    expect(symbolChoices(['Outra coisa'])).toEqual(symbolChoices([]));
  });
});

describe('studioSuggestions', () => {
  test('puxa a cor, a letra do estilo e os desenhos do que ela vende', () => {
    const suggestions = studioSuggestions({
      cor: 'Verde',
      estilo: 'Elegante',
      categorias: ['Cozinha'],
    });
    expect(suggestions.colors).toBe('verde');
    expect(suggestions.lettering).toBe('elegante');
    expect(suggestions.symbols[0]).toBe('chapeu');
  });

  test('sem resposta (ou "Escolho depois"): rosa e a letra simples', () => {
    const suggestions = studioSuggestions({ cor: 'Escolho depois' });
    expect(suggestions.colors).toBe('rosa');
    expect(suggestions.lettering).toBe('simples');
  });
});

describe('autoPicks', () => {
  test('sem nada salvo, monta todas as escolhas pela conversa e já dá pra criar', () => {
    const answers = { cor: 'Verde', estilo: 'Elegante', categorias: ['Cozinha'] };
    const picks = autoPicks({}, studioSuggestions(answers));
    expect(picks).toEqual({
      kind: 'desenho',
      symbol: { id: 'chapeu' },
      colors: { id: 'verde' },
      lettering: { id: 'elegante' },
      background: 'branco',
      look: 'ilustracao',
    });
    expect(isComplete(picks)).toBe(true);
    expect(briefFromPicks(picks, answers)).not.toBeNull();
  });

  test('a cor própria da conversa vai como ela escolheu', () => {
    const picks = autoPicks({}, studioSuggestions({ cor: '#123abc' }));
    expect(picks.colors).toEqual({ text: '#123abc' });
  });

  test('uma escolha já salva continua valendo; "Só o nome" fica sem desenho', () => {
    const picks = autoPicks(
      { kind: 'nome', colors: { id: 'azul' } },
      studioSuggestions({ cor: 'Verde', categorias: ['Cozinha'] }),
    );
    expect(picks.kind).toBe('nome');
    expect(picks.symbol).toBeUndefined();
    expect(picks.colors).toEqual({ id: 'azul' });
    expect(isComplete(picks)).toBe(true);
  });
});

describe('fonte sugerida ao abrir o estúdio', () => {
  test('mantém a fonte da conversa quando ainda não existe uma escolha salva', () => {
    const suggested = studioSuggestions({ estilo: 'Elegante' }).lettering;
    const picks = withSuggestedLettering({ kind: 'desenho' }, suggested);

    expect(picks).toEqual({
      kind: 'desenho',
      lettering: { id: 'elegante' },
    });
  });

  test('não troca uma fonte escolhida e salva no estúdio', () => {
    expect(withSuggestedLettering({ lettering: { id: 'divertida' } }, 'elegante')).toEqual({
      lettering: { id: 'divertida' },
    });
  });
});

describe('telas do estúdio', () => {
  test('"Só o nome" pula a tela do desenho', () => {
    expect(studioSteps({})).toContain('symbol');
    expect(studioSteps({ kind: 'nome' })).not.toContain('symbol');
  });

  test('a primeira tela sem escolha; com tudo escolhido, nenhuma', () => {
    expect(firstOpenStep({})).toBe('kind');
    expect(firstOpenStep({ kind: 'desenho', colors: { id: 'azul' } })).toBe('symbol');
    expect(firstOpenStep({ kind: 'nome', colors: { id: 'azul' } })).toBe('lettering');
    expect(isComplete(ALL_PICKS)).toBe(true);
    const { symbol: _symbol, ...withoutSymbol } = ALL_PICKS;
    expect(isComplete(withoutSymbol)).toBe(false);
    expect(isComplete({ ...withoutSymbol, kind: 'nome' })).toBe(true);
  });

  test('a revisão encontra todas as etapas vazias, incluindo texto escrito só com espaços', () => {
    expect(missingStudioSteps({ kind: 'desenho', colors: { id: 'azul' } })).toEqual([
      'symbol',
      'lettering',
      'background',
      'look',
    ]);
    expect(
      missingStudioSteps({
        ...ALL_PICKS,
        kind: 'nome',
        symbol: undefined,
        lettering: { text: '   ' },
      }),
    ).toEqual(['lettering']);
    expect(
      firstOpenStep({
        ...ALL_PICKS,
        kind: 'nome',
        symbol: undefined,
        lettering: { text: '   ' },
      }),
    ).toBe('lettering');
  });

  test('cada escolha em palavras (o que ela escreveu, entre aspas)', () => {
    expect(pickLabel('colors', ALL_PICKS)).toBe('Rosa e dourado');
    expect(pickLabel('symbol', { symbol: { text: 'um gatinho' } })).toBe('“um gatinho”');
    expect(pickLabel('look', {})).toBeNull();
  });
});

describe('briefFromPicks', () => {
  test('monta o resumo da imagem com as escolhas e o que ela contou na conversa', () => {
    const brief = briefFromPicks(ALL_PICKS, {
      estilo: 'Delicado',
      sentimento: ['Acolhimento', 'Delicadeza'],
      toque: '  o nome da minha avó,\n Rosa ',
    });
    expect(brief).toEqual({
      symbol: 'uma patinha de bicho',
      colors: 'rosa com detalhes em dourado',
      lettering: 'letra cursiva delicada, como escrita à mão',
      mood: 'estilo delicado, que passe acolhimento e delicadeza',
      background: 'branco liso',
      look: 'ilustracao',
      // O toque pessoal da conversa vai junto, numa linha só.
      extras: 'o nome da minha avó, Rosa',
    });
  });

  test('o que ela escreveu vai como está; o fundo forte leva as cores', () => {
    const brief = briefFromPicks(
      {
        ...ALL_PICKS,
        symbol: { text: 'um gatinho de laço' },
        colors: { text: 'verde e branco' },
        background: 'forte',
      },
      {},
    );
    expect(brief?.symbol).toBe('um gatinho de laço');
    expect(brief?.background).toContain('verde e branco');
    expect(brief?.background).toContain('em branco');
    expect(brief?.mood).toBe('acolhedor e confiável');
  });

  test('"Só o nome": sem desenho; faltando escolha, sem resumo', () => {
    const { symbol: _symbol, ...rest } = ALL_PICKS;
    expect(briefFromPicks({ ...rest, kind: 'nome' }, {})?.symbol).toBe(NAME_ONLY_SYMBOL);
    expect(briefFromPicks(rest, {})).toBeNull();
    expect(briefFromPicks({ ...ALL_PICKS, look: undefined }, {})).toBeNull();
  });

  test('o resumo passa na conferência do banco', () => {
    const brief = briefFromPicks(ALL_PICKS, {})!;
    expect(logoBriefSchema.parse(brief)).toEqual(brief);
  });
});

describe('logoImagePrompt', () => {
  test('o nome entre aspas, o resumo e as regras de logo da Shopee', () => {
    const prompt = logoImagePrompt(BRIEF, 'Bella "Flor"');
    expect(prompt).toContain('named "Bella Flor"');
    expect(prompt).toContain('Symbol or drawing: uma patinha.');
    expect(prompt).toContain('Colors: rosa e dourado.');
    expect(prompt).toContain('64x64');
    expect(prompt).toContain('flat vector');
    expect(prompt).toContain('at least 12% safe margin on every edge');
    expect(prompt).toContain('nothing may touch, cross, bleed, or be cropped');
    expect(logoImagePrompt({ ...BRIEF, look: 'realista' }, 'Bella')).toContain('Photorealistic');
  });

  test('os ajustes guardados e o de agora vão juntos, sem repetir', () => {
    const prompt = logoImagePrompt({ ...BRIEF, tweaks: ['letra-maior'] }, 'Bella', 'letra-maior');
    expect(prompt.match(/lettering noticeably larger/g)).toHaveLength(1);
  });
});

describe('isLastingTweak', () => {
  test('"Outro desenho" vale só uma vez; os outros ficam no resumo', () => {
    expect(isLastingTweak('outro-desenho')).toBe(false);
    expect(LOGO_TWEAK_IDS.filter(isLastingTweak)).toEqual([
      'mais-colorido',
      'letra-maior',
      'mais-simples',
    ]);
  });
});

describe('cor escolhida por ela na conversa', () => {
  test('vira a sugestão "A sua cor", com o resumo nessa cor', () => {
    const suggestions = studioSuggestions({ cor: '#7a3cff' });
    expect(suggestions.colors).toBe('propria');
    expect(suggestions.customColor).toBe('#7a3cff');
    const picks = { ...ALL_PICKS, colors: { text: '#7a3cff' } };
    expect(pickLabel('colors', picks)).toBe('A sua cor');
    expect(briefFromPicks(picks, {})?.colors).toBe('a cor #7a3cff');
  });

  test('categorias novas: Tecnologia tem os seus desenhos; "Outros" usa os gerais', () => {
    expect(symbolChoices(['Tecnologia'])[0]).toBe('celular');
    expect(symbolChoices(['Outros'])).toEqual(symbolChoices([]));
  });
});
