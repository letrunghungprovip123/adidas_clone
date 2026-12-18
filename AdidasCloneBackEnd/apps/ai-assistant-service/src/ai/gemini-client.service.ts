import { Injectable, Logger } from '@nestjs/common';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { generateText, stepCountIs, type ModelMessage, type ToolSet } from 'ai';

export interface SdkAgentRunParams {
  system: string;
  messages: ModelMessage[];
  tools: ToolSet;
  maxSteps?: number;
  timeoutMs?: number;
}

export interface SdkAgentRunResult {
  text: string;
  stepsCount: number;
}

/**
 * Production LLM Agent Client built on official Vercel AI SDK (`ai`) + `@ai-sdk/google`.
 * Handles multi-step tool calling, Zod schema validation, automatic retries, and abort timeouts.
 */
@Injectable()
export class GeminiClientService {
  private readonly logger = new Logger(GeminiClientService.name);

  getApiKey(): string | null {
    const key = (process.env.V2_GEMINI_API_KEY || process.env.GEMINI_API_KEY || '').trim();
    return key.length > 0 ? key : null;
  }

  getModel(): string {
    return (process.env.V2_GEMINI_MODEL || 'gemini-flash-lite-latest').trim();
  }

  isConfigured(): boolean {
    return this.getApiKey() !== null;
  }

  async runAgent(params: SdkAgentRunParams): Promise<SdkAgentRunResult> {
    const apiKey = this.getApiKey();
    if (!apiKey) {
      throw new Error('GEMINI_NOT_CONFIGURED');
    }

    const modelName = this.getModel();
    const google = createGoogleGenerativeAI({ apiKey });

    try {
      const result = await generateText({
        model: google(modelName),
        system: params.system,
        messages: params.messages,
        tools: params.tools,
        stopWhen: stepCountIs(params.maxSteps ?? 3),
        temperature: 0.35,
        maxOutputTokens: 512,
        maxRetries: 1,
        abortSignal: AbortSignal.timeout(params.timeoutMs ?? 20_000)
      });

      return {
        text: (result.text || '').trim(),
        stepsCount: Array.isArray(result.steps) ? result.steps.length : 1
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Vercel AI SDK (@ai-sdk/google:${modelName}) failed: ${message}`);
      throw err;
    }
  }
}
