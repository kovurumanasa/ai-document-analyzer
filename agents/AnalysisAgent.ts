import { Agent } from "@mastra/core/agent";
import { GeminiProvider } from "../providers/GeminiProvider";
import { AnalysisTools } from "../tools/AnalysisTools";

export class AnalysisAgent {
  private gemini: GeminiProvider;

  constructor() {
    this.gemini = new GeminiProvider();
  }

  async analyzeDocument(
    documentContent: string,
    analysisType: "compliance" | "risk" | "summary" | "insights",
    context?: any
  ): Promise<string> {
    let toolOutput = "";
    
    // Use appropriate analysis tool
    switch (analysisType) {
      case "compliance":
        const standards = context?.standards || ["ISO 9001", "AES-256", "GDPR"];
        toolOutput = await AnalysisTools.complianceCheck(documentContent, standards);
        break;
      case "risk":
        toolOutput = await AnalysisTools.riskAssessment(documentContent);
        break;
      case "insights":
        toolOutput = await AnalysisTools.extractKeyInsights(documentContent);
        break;
      default:
        toolOutput = "General analysis requested";
    }

    // Create comprehensive prompt for Gemini
    const prompt = `
You are an expert document analyst. Analyze the following document and provide insights.

Document Content:
${documentContent.substring(0, 4000)} ${documentContent.length > 4000 ? "..." : ""}

Tool Analysis Results:
${toolOutput}

Analysis Type: ${analysisType}

Please provide:
1. Executive Summary
2. Key Findings
3. Recommendations
4. Risk Assessment (if applicable)
5. Next Steps

Generate a comprehensive analysis report:
    `;

    return await this.gemini.generateText(prompt);
  }

  async compareDocuments(doc1: string, doc2: string): Promise<string> {
    const prompt = `
Compare these two documents and highlight:
1. Key differences
2. Similarities
3. Compliance gaps
4. Recommendations

Document 1:
${doc1.substring(0, 2000)}...

Document 2:
${doc2.substring(0, 2000)}...

Provide detailed comparison analysis:
    `;

    return await this.gemini.generateText(prompt);
  }
}
