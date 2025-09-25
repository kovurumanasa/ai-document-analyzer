// providers/GeminiProvider.ts
import { GoogleGenAI } from "@google/genai";

// Load environment variables only on the server
if (typeof window === 'undefined') {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  require('dotenv').config();
}

export class GeminiProvider {
  private ai: GoogleGenAI;

  constructor() {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is required in environment variables');
    }

    this.ai = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1alpha', // or 'v1' for stable Vertex AI
    });
  }

  /**
   * Generates text using the Gemini model.
   * @param prompt - The prompt string to send to Gemini.
   * @returns The generated text response.
   */
  async generateText(prompt: string): Promise<string> {
    const response = await this.ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
    });
    return response.text;
  }

  /**
   * Streams text generation chunks from Gemini.
   * @param prompt - The prompt string for streaming.
   * @returns An async iterable of text chunks.
   */
  streamText(prompt: string) {
    return this.ai.models.generateContentStream({
      model: 'gemini-2.5-flash',
      contents: prompt,
    });
  }

  /**
   * Lists available models and metadata.
   * @returns Metadata for all accessible Gemini models.
   */
  async listModels() {
    const metadata = await this.ai.models.list();
    return metadata;
  }
}
