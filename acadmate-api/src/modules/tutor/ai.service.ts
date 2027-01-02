import { Injectable, Logger } from '@nestjs/common';

const URL = 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_MODEL = 'deepseek/deepseek-v4.1-flash';
// Cloudflare gives up on a request after 100 seconds, and writing questions takes two calls.
const TIMEOUT_MS = 45_000;

export interface AiTurn { role: 'user' | 'assistant'; content: string }
export interface AiRequest { system: string; messages: AiTurn[]; effort: 'low' | 'medium'; maxTokens: number }
/** `text` is null when the model refused or wrote nothing we can show. */
export interface AiReply { text: string | null; costMicros: number }

interface Completion {
  choices?: { finish_reason?: string | null; message?: { content?: string | null } }[];
  usage?: { cost?: number };
}

/**
 * Talks to the model through OpenRouter. AI_MODEL is any model there, such as
 * anthropic/claude-haiku-5.5. No OPENROUTER_API_KEY means no AI.
 */
@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  get ready(): boolean {
    return !!process.env.OPENROUTER_API_KEY;
  }

  async reply({ system, messages, effort, maxTokens }: AiRequest): Promise<AiReply> {
    const res = await fetch(URL, {
      method: 'POST',
      headers: { authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, 'content-type': 'application/json', 'x-openrouter-app-visibility': 'hidden' },
      body: JSON.stringify({
        model: process.env.AI_MODEL || DEFAULT_MODEL,
        messages: [{ role: 'system', content: system }, ...messages],
        max_tokens: maxTokens,
        reasoning: { effort, exclude: true },
        // Only companies that don't keep or train on what students write.
        provider: { data_collection: 'deny', sort: 'price' },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`OpenRouter answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const { choices, usage } = (await res.json()) as Completion;
    const finish = choices?.[0]?.finish_reason;
    const text = choices?.[0]?.message?.content?.trim();
    if (finish !== 'stop') this.logger.warn(`The model stopped with "${finish}".`);
    return {
      text: text && (finish === 'stop' || finish === 'length') ? text : null,
      costMicros: Math.ceil((usage?.cost ?? 0) * 1e6),
    };
  }
}
