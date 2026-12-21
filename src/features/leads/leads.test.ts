import { describe, expect, test } from 'bun:test';
import {
  csvCell,
  decodeLeadCsv,
  MAX_IMPORT_COLUMNS,
  MAX_IMPORT_ROWS,
  parseCsv,
  readLeadCsv,
  writeCsv,
} from './csv';

const line = (count: number) => Array.from({ length: count }, (_, index) => `c${index}`).join(';');

const readLeadCsvError = (content: string) => {
  try {
    readLeadCsv(content);
    return '';
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
};
import {
  EMPTY_LEAD,
  leadFilterParams,
  leadSchema,
  NEXT_CONTACT_MAX,
  NEXT_CONTACT_MIN,
  leadTags,
  leadRecord,
  parseLeadFilters,
  parseLeadId,
  todayInBrazil,
} from './model';

describe('cadastro de leads', () => {
  test('contatos encerrados saem dos retornos e dados opcionais vazios viram nulos', () => {
    const input = leadSchema.parse({
      ...EMPTY_LEAD,
      name: 'Ana',
      email: 'ana@example.com',
      stage: 'won',
      nextContact: '2026-10-08',
    });
    expect(leadRecord(input).nextContact).toBeNull();
    expect(leadRecord(input).phone).toBeNull();
    expect(leadRecord(input).ownerId).toBeNull();
    expect(leadRecord({ ...input, stage: 'new' }).nextContact).toBe('2026-10-08');
  });
  test('exige um meio de contato e normaliza os dados usados para duplicados', () => {
    expect(leadSchema.safeParse({ ...EMPTY_LEAD, name: 'Ana' }).success).toBe(false);
    const parsed = leadSchema.parse({
      ...EMPTY_LEAD,
      name: ' Ana ',
      email: ' ANA@EXAMPLE.COM ',
      phone: '+55 (11) 98765-4321',
    });
    expect(parsed.name).toBe('Ana');
    expect(parsed.email).toBe('ana@example.com');
    expect(parsed.phone).toBe('11987654321');
    expect(leadSchema.safeParse({ ...EMPTY_LEAD, name: 'Ana', email: 'invalido' }).success).toBe(
      false,
    );
  });
  test('aceita o próximo contato nas bordas da faixa', () => {
    for (const nextContact of ['', NEXT_CONTACT_MIN, '2024-02-29', NEXT_CONTACT_MAX])
      expect(
        leadSchema.safeParse({ ...EMPTY_LEAD, name: 'Ana', email: 'ana@example.com', nextContact })
          .success,
      ).toBe(true);
  });
  test('recusa etapas, produtos, datas e números inválidos', () => {
    for (const invalid of [
      { stage: 'fake' },
      { product: 'fake' },
      { nextContact: '2026-02-30' },
      { nextContact: '08/10/2026' },
      { nextContact: '0000-01-01' },
      { nextContact: '1999-12-31' },
      { nextContact: '2101-01-01' },
      { nextContact: '9999-12-31' },
      { nextContact: '+02026-10-08' },
      { phone: '123' },
    ])
      expect(
        leadSchema.safeParse({ ...EMPTY_LEAD, name: 'Ana', email: 'ana@example.com', ...invalid })
          .success,
      ).toBe(false);
    expect(
      leadSchema.safeParse({
        ...EMPTY_LEAD,
        name: 'Ana',
        email: 'ana@example.com',
        nextContact: '2026-10-08',
      }).success,
    ).toBe(true);
  });
  test('exige motivo ao encerrar sem interesse', () => {
    expect(
      leadSchema.safeParse({ ...EMPTY_LEAD, name: 'Ana', email: 'ana@example.com', stage: 'lost' })
        .success,
    ).toBe(false);
    expect(
      leadSchema.safeParse({
        ...EMPTY_LEAD,
        name: 'Ana',
        email: 'ana@example.com',
        stage: 'lost',
        lostReason: 'Não é o momento',
      }).success,
    ).toBe(true);
  });
  test('data de retorno usa São Paulo e etiquetas não se repetem', () => {
    expect(todayInBrazil(new Date('2026-10-09T01:30:00Z'))).toBe('2026-10-08');
    expect(leadTags(' vip, indicação, vip, ')).toEqual(['vip', 'indicação']);
  });
  test('filtros desconhecidos e paginação inválida têm reserva', () => {
    const filters = parseLeadFilters(
      new URLSearchParams('etapa=invalid&produto=invalid&pagina=-9&retornos=hoje&arquivados=sim'),
    );
    expect(filters.stage).toBe('');
    expect(filters.product).toBe('');
    expect(filters.page).toBe(1);
    expect(filters.due).toBe(true);
    expect(filters.archived).toBe(true);
  });

  test('normalizes the same first filter values for the page and CSV export', () => {
    const values = {
      q: ['  Maria\0%  ', 'ignored'],
      etapa: ['', 'won'],
      origem: ' Feira\0 ',
      responsavel: 'owner\0-id',
      pagina: ['8', '1'],
      unknown: 'ignored',
    };
    const raw = new URLSearchParams();
    for (const [key, value] of Object.entries(values)) {
      for (const item of Array.isArray(value) ? value : [value]) {
        raw.append(key, item);
      }
    }

    const filters = parseLeadFilters(values);
    expect(filters).toEqual(parseLeadFilters(raw));
    expect(filters).toMatchObject({
      q: 'Maria%',
      stage: '',
      source: ' Feira ',
      owner: 'owner-id',
      page: 8,
    });
    expect(Object.fromEntries(leadFilterParams(filters))).toEqual({
      q: 'Maria%',
      origem: ' Feira ',
      responsavel: 'owner-id',
    });
  });
});

describe('planilha de leads', () => {
  test('aceita UTF-8, Excel, Google Sheets, aspas e linhas dentro de células', () => {
    expect(
      parseCsv(
        '\uFEFFnome;email;origem\r\n"Ana; Maria";ana@example.com;"Um ""anúncio""\nnovo"\r\n',
      ),
    ).toEqual([
      ['nome', 'email', 'origem'],
      ['Ana; Maria', 'ana@example.com', 'Um "anúncio"\nnovo'],
    ]);
    expect(readLeadCsv('nome,email\nAna,ana@example.com').leads[0]?.source).toBe('Planilha');
  });
  test('valida todas as linhas sem ocultar linhas inválidas', () => {
    const result = readLeadCsv('nome;email;whatsapp\nAna;ana@example.com;\nBia;invalido;');
    expect(result.leads.length).toBe(1);
    expect(result.errors[0]).toContain('Linha 3');
    expect(readLeadCsv('nome;whatsapp\nBia;11987654321').errors).toEqual([]);
  });
  test('recusa formato incorreto e planilha grande demais', () => {
    expect(() => parseCsv('nome;email\n"Ana;ana@example.com')).toThrow();
    expect(() => readLeadCsv('nome;nome;email\nAna;Ana;ana@example.com')).toThrow();
    expect(() => readLeadCsv('nome;telefone\nAna;123')).toThrow();
    expect(() => readLeadCsv('nome;email\n' + 'Ana;ana@example.com\n'.repeat(1001))).toThrow();
    expect(readLeadCsv('nome;email\nAna;ana@example.com;extra').errors).toHaveLength(1);
  });
  test('limita as colunas por linha sem montar milhões de células', () => {
    expect(parseCsv(line(MAX_IMPORT_COLUMNS))[0]).toHaveLength(MAX_IMPORT_COLUMNS);
    expect(parseCsv(`${line(MAX_IMPORT_COLUMNS)}\nx`)[0]).toHaveLength(MAX_IMPORT_COLUMNS);
    expect(() => parseCsv(line(MAX_IMPORT_COLUMNS + 1))).toThrow('colunas');
    expect(() => parseCsv(`${line(MAX_IMPORT_COLUMNS + 1)}\nx`)).toThrow('colunas');
    expect(() => parseCsv(`nome;email\nAna;${';'.repeat(2_000_000)}`)).toThrow('colunas');
    const unknown = readLeadCsvError(`nome;email;${line(20)}\nAna;a@b.co;${';'.repeat(19)}`);
    expect(unknown).toContain('e mais 15');
    expect(unknown.length).toBeLessThan(200);
  });
  test('enforces the row limit with and without a trailing newline', () => {
    const row = 'Ana;ana@example.com';
    const atLimit = `nome;email\n${`${row}\n`.repeat(MAX_IMPORT_ROWS - 1)}${row}`;
    expect(parseCsv(atLimit)).toHaveLength(MAX_IMPORT_ROWS + 1);
    expect(parseCsv(`${atLimit}\n`)).toHaveLength(MAX_IMPORT_ROWS + 1);
    expect(() => parseCsv(`${atLimit}\n${row}`)).toThrow('Envie até');
    expect(() => parseCsv(`${atLimit}\n${row}\n`)).toThrow('Envie até');
  });
  test('exportação escapa aspas e impede fórmulas em células', () => {
    for (const value of [
      '=HYPERLINK("url")',
      '+123',
      '-cmd',
      '@SUM(1)',
      '  =2+2',
      '\tformula',
      '＝1',
      ' ＋1',
      '－1',
      '＠1',
    ]) {
      expect(csvCell(value)).toStartWith('"\'');
    }

    expect(csvCell('Ana "Maria"')).toBe('"Ana ""Maria"""');
    expect(
      parseCsv(
        writeCsv([
          ['nome', 'email'],
          ['Ana', 'ana@example.com'],
        ]),
      ),
    ).toEqual([
      ['nome', 'email'],
      ['Ana', 'ana@example.com'],
    ]);
  });
});

describe('CSV file encoding', () => {
  test('Excel Windows-1252 files keep their accents', () => {
    const latin1 = new Uint8Array([
      0x4a, 0x6f, 0xe3, 0x6f, 0x3b, 0x4d, 0xe1, 0x72, 0x63, 0x69, 0x61,
    ]);
    expect(decodeLeadCsv(latin1)).toBe('João;Márcia');
  });

  test('UTF-8 files, with or without BOM, are read as UTF-8', () => {
    const utf8 = new TextEncoder().encode('\uFEFFJoão;Márcia');
    expect(decodeLeadCsv(utf8).replace(/^\uFEFF/, '')).toBe('João;Márcia');
    expect(decodeLeadCsv(new Uint8Array())).toBe('');
  });
});

describe('ID do contato vindo de formulário', () => {
  test('aceita o UUID com que o contato nasce', () => {
    const id = crypto.randomUUID();
    expect(parseLeadId(id)).toBe(id);
  });

  test('recusa vazio, caminho, consulta e arquivo', () => {
    expect(parseLeadId(null)).toBeNull();
    expect(parseLeadId('')).toBeNull();
    expect(parseLeadId('../admin')).toBeNull();
    expect(parseLeadId(`${crypto.randomUUID()}?x=1`)).toBeNull();
    expect(parseLeadId(`${crypto.randomUUID()}/../../admin`)).toBeNull();
    expect(parseLeadId(new File(['x'], 'id.txt'))).toBeNull();
  });
});
