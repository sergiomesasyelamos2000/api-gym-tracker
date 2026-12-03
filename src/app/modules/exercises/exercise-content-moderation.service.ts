import { GoogleGenerativeAI } from '@google/generative-ai';
import {
  BadRequestException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ENV } from '../../../environments/environment';
import { isTextBlockedByList } from './content-moderation.util';

const MODERATION_REJECT_MESSAGE =
  'Contenido no permitido. Usa un nombre e imagen apropiados para un ejercicio fitness.';

const GEMINI_MODEL = 'gemini-2.5-flash';
const AI_TIMEOUT_MS = 10000;

type ModerationResult = {
  allowed: boolean;
  reason?: string;
};

@Injectable()
export class ExerciseContentModerationService {
  private readonly logger = new Logger(ExerciseContentModerationService.name);

  /**
   * Enforce ethics for custom exercise creation.
   * 1) Always apply local blocklist on name.
   * 2) If Gemini is available, also moderate name (and image when present).
   * 3) If AI fails: fall back to list-only (name blocklist already enforced).
   */
  async assertExerciseAllowed(input: {
    name: string;
    imageBase64?: string;
  }): Promise<void> {
    const name = (input.name || '').trim();
    if (!name) {
      throw new BadRequestException('El nombre del ejercicio es obligatorio');
    }

    if (isTextBlockedByList(name)) {
      this.logger.warn(`Blocked exercise name by list: "${name}"`);
      throw new BadRequestException(MODERATION_REJECT_MESSAGE);
    }

    if (!ENV.GEMINI_API_KEY) {
      this.logger.warn(
        'GEMINI_API_KEY missing; skipping AI moderation (list-only).',
      );
      return;
    }

    const imageDataUri = input.imageBase64?.trim();

    try {
      const result = imageDataUri
        ? await this.moderateNameAndImageWithGemini(name, imageDataUri)
        : await this.moderateNameWithGemini(name);

      if (!result.allowed) {
        this.logger.warn(
          `Blocked exercise by AI: "${name}" (${result.reason || 'sin motivo'})`,
        );
        throw new BadRequestException(MODERATION_REJECT_MESSAGE);
      }
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      this.logger.warn(
        `AI moderation failed; falling back to list-only: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private async moderateNameWithGemini(name: string): Promise<ModerationResult> {
    const model = this.getGeminiModel();
    const prompt = `Eres un moderador de contenido para una app de fitness.
Evalúa este nombre de ejercicio propuesto para un catálogo GLOBAL compartido por todos los usuarios:

"${name}"

Rechaza si contiene insultos, lenguaje sexual, odio, amenazas, o no es un nombre razonable de ejercicio.

Devuelve SOLO JSON válido:
{"allowed":true|false,"reason":"breve motivo en español"}`;

    const result = await this.withTimeout(
      model.generateContent([{ text: prompt }]),
      AI_TIMEOUT_MS,
    );
    return this.parseModerationJson(result.response.text());
  }

  private async moderateNameAndImageWithGemini(
    name: string,
    imageDataUri: string,
  ): Promise<ModerationResult> {
    const { mimeType, data } = this.parseDataUri(imageDataUri);
    const model = this.getGeminiModel();
    const prompt = `Eres un moderador de contenido para una app de fitness.
Evalúa el nombre y la imagen de un ejercicio para un catálogo GLOBAL.

Nombre: "${name}"

Rechaza si el nombre o la imagen contienen: insultos, desnudos, contenido sexual, violencia gráfica, odio, drogas ilegales, o material claramente ofensivo/no relacionado con fitness.

Devuelve SOLO JSON válido:
{"allowed":true|false,"reason":"breve motivo en español"}`;

    const result = await this.withTimeout(
      model.generateContent([
        { text: prompt },
        { inlineData: { mimeType, data } },
      ]),
      AI_TIMEOUT_MS,
    );
    return this.parseModerationJson(result.response.text());
  }

  private getGeminiModel() {
    const client = new GoogleGenerativeAI(ENV.GEMINI_API_KEY);
    return client.getGenerativeModel({
      model: GEMINI_MODEL,
      generationConfig: {
        temperature: 0,
        maxOutputTokens: 256,
        responseMimeType: 'application/json',
        thinkingConfig: { thinkingBudget: 0 },
      } as any,
    });
  }

  private parseDataUri(dataUri: string): { mimeType: string; data: string } {
    const match = dataUri.match(/^data:([^;]+);base64,(.+)$/i);
    if (match) {
      return { mimeType: match[1], data: match[2] };
    }
    if (/^[a-z0-9+/=\s]+$/i.test(dataUri) && dataUri.length > 64) {
      return { mimeType: 'image/jpeg', data: dataUri.replace(/\s+/g, '') };
    }
    throw new Error('imageBase64 inválido');
  }

  private parseModerationJson(rawText: string): ModerationResult {
    const cleaned = (rawText || '').trim();
    const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidate = fenced?.[1]?.trim() || cleaned;

    let parsed: unknown;
    try {
      parsed = JSON.parse(candidate);
    } catch {
      const first = candidate.indexOf('{');
      const last = candidate.lastIndexOf('}');
      if (first >= 0 && last > first) {
        parsed = JSON.parse(candidate.slice(first, last + 1));
      } else {
        throw new Error('Respuesta de moderación no es JSON');
      }
    }

    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Respuesta de moderación inválida');
    }

    const record = parsed as Record<string, unknown>;
    return {
      allowed: record.allowed === true,
      reason:
        typeof record.reason === 'string' ? record.reason.trim() : undefined,
    };
  }

  private async withTimeout<T>(
    promise: Promise<T>,
    timeoutMs: number,
  ): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<T>((_, reject) => {
          timer = setTimeout(
            () =>
              reject(new Error(`Gemini moderation timeout (${timeoutMs}ms)`)),
            timeoutMs,
          );
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}

export const EXERCISE_MODERATION_REJECT_MESSAGE = MODERATION_REJECT_MESSAGE;
