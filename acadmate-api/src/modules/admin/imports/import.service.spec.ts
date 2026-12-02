import { describe, expect, it, jest } from '@jest/globals';
import { countErrorRows, ImportService } from './import.service';

const asyncMock = () => jest.fn<(...args: never[]) => Promise<unknown>>();

// A bank with one subject (English) and no questions yet.
function setup() {
  let n = 0;
  const prisma = {
    question: {
      findMany: asyncMock().mockResolvedValue([]),
      count: asyncMock().mockResolvedValue(0),
      create: asyncMock().mockImplementation(async () => ({ id: `q${++n}` })),
    },
    import: {
      create: asyncMock().mockResolvedValue({ id: 'imp1' }),
      update: asyncMock().mockResolvedValue({}),
    },
    subject: { findMany: asyncMock().mockResolvedValue([{ id: 'eng', name: 'Use of English', code: 'ENG' }]) },
    topic: { findMany: asyncMock().mockResolvedValue([]) },
    $transaction: asyncMock().mockImplementation(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  const service = new ImportService(prisma as never, {} as never);
  return { service, prisma };
}

const row = (subject: string, text: string, options = ['Lagos', 'Abuja', 'Kano', 'Enugu']) => ({
  subject,
  text,
  optionA: options[0],
  optionB: options[1],
  optionC: options[2],
  optionD: options[3],
  correctOption: 'A',
});

describe('ImportService error counts', () => {
  it('counts rows whose subject does not exist as errors', async () => {
    const { service, prisma } = setup();
    const result = await service.processImport({
      adminId: 'admin',
      filename: 'jamb-gov.json',
      rows: [row('GOV', 'Q1'), row('GOV', 'Q2'), row('ENG', 'Q3'), { subject: 'ENG' }],
    });

    expect(result.created).toBe(1);
    expect(result.invalidRows).toBe(3); // two missing-subject rows + one invalid row
    expect(result.validRows).toBe(1);
    const saved = prisma.import.update.mock.calls[0][0] as { data: { invalidRows: number; validRows: number } };
    expect(saved.data).toMatchObject({ invalidRows: 3, validRows: 1 });
  });

  it('reports every row as an error when the subject is missing for all of them', async () => {
    const { service } = setup();
    const result = await service.processImport({
      adminId: 'admin',
      filename: 'jamb-crk.json',
      rows: [row('CRK', 'Q1'), row('CRK', 'Q2')],
    });
    expect(result).toMatchObject({ created: 0, invalidRows: 2, validRows: 0 });
  });
});

describe('ImportService duplicate-option flag', () => {
  it('does not flag n! beside n, but flags real look-alikes', async () => {
    const { service, prisma } = setup();
    await service.processImport({
      adminId: 'admin',
      filename: 'maths.json',
      rows: [row('ENG', 'Factorials', ['n!', 'n', '(n+1)!', 'n + 1']), row('ENG', 'Capital', ['Lagos', 'lagos.', 'Abuja', 'Kano'])],
    });
    const flags = prisma.question.create.mock.calls.map((c) => (c[0] as { data: { text: string; isFlagged: boolean } }).data);
    expect(flags.find((d) => d.text === 'Factorials')?.isFlagged).toBe(false);
    expect(flags.find((d) => d.text === 'Capital')?.isFlagged).toBe(true);
  });
});

describe('countErrorRows', () => {
  it('counts distinct rows and ignores the whole-import entry (row 0)', () => {
    expect(countErrorRows([{ row: 2, errors: ['a'] }, { row: 2, errors: ['b'] }, { row: 5, errors: ['c'] }])).toBe(2);
    expect(countErrorRows([{ row: 0, errors: ['boom'] }])).toBe(0);
    expect(countErrorRows(null)).toBe(0);
  });
});
