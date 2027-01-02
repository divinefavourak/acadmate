import { AiService } from './ai.service';

const request = { system: 'Be kind', messages: [{ role: 'user' as const, content: 'Hi' }], effort: 'low' as const, maxTokens: 50 };
const answer = (finish_reason: string, content: string | null, cost = 0.0004) => Response.json({ choices: [{ finish_reason, message: { content } }], usage: { cost } });

describe('AiService', () => {
  const fetchMock = jest.spyOn(global, 'fetch');
  beforeEach(() => { process.env.OPENROUTER_API_KEY = 'test-key'; fetchMock.mockReset(); });
  afterAll(() => { delete process.env.OPENROUTER_API_KEY; fetchMock.mockRestore(); });

  it('sends the rules first, and only to companies that keep nothing', async () => {
    fetchMock.mockResolvedValue(answer('stop', ' Hello '));
    expect(await new AiService().reply(request)).toEqual({ text: 'Hello', costMicros: 400 });
    const body = JSON.parse(fetchMock.mock.calls[0][1]!.body as string);
    expect(body.messages).toEqual([{ role: 'system', content: 'Be kind' }, { role: 'user', content: 'Hi' }]);
    expect(body.provider.data_collection).toBe('deny');
  });

  it('shows nothing from a refused or empty answer, but still counts the cost', async () => {
    fetchMock.mockResolvedValueOnce(answer('content_filter', 'Half an')).mockResolvedValueOnce(answer('length', null));
    expect(await new AiService().reply(request)).toEqual({ text: null, costMicros: 400 });
    expect(await new AiService().reply(request)).toEqual({ text: null, costMicros: 400 });
  });

  it('fails when OpenRouter does, and is off without a key', async () => {
    fetchMock.mockResolvedValue(new Response('no credits', { status: 402 }));
    await expect(new AiService().reply(request)).rejects.toThrow('402');
    delete process.env.OPENROUTER_API_KEY;
    expect(new AiService().ready).toBe(false);
  });
});
