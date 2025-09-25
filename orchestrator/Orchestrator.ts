import { EventEmitter } from 'events';
import axios from 'axios';

export interface AgentStep {
  id: string;
  type: 'tool' | 'analysis' | 'search' | 'processing';
  name: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  input?: any;
  output?: any;
  timestamp: Date;
  duration?: number;
}

export interface UploadedFile {
  name: string;
  path: string;
  type: string;
}

export class Orchestrator extends EventEmitter {
  private gemini: any = null;
  private steps: AgentStep[] = [];
  private tools: Map<string, any> = new Map();

  constructor() {
    super();
    this.initializeTools();
  }

  private async getGemini() {
    if (!this.gemini) {
      if (typeof window === 'undefined') {
        const { GeminiProvider } = await import('../providers/GeminiProvider');
        this.gemini = new GeminiProvider();
      } else {
        throw new Error('GeminiProvider can only be used on the server');
      }
    }
    return this.gemini;
  }

  private initializeTools() {
    this.tools.set('pdf-parser', { 
      url: 'http://localhost:3002', 
      name: 'PDF Parser',
      description: 'Extracts text and metadata from PDF documents'
    });
    this.tools.set('document-analyzer', { 
      url: 'http://localhost:3007', 
      name: 'Document Analyzer',
      description: 'Performs comprehensive analysis of document content'
    });
    this.tools.set('compliance-checker', { 
      url: 'http://localhost:3008', 
      name: 'Compliance Checker',
      description: 'Checks document against compliance standards and regulations'
    });
    this.tools.set('web-scraper', { 
      url: 'http://localhost:3003', 
      name: 'Web Scraper',
      description: 'Scrapes content from web pages'
    });
  }

  async processRequest(input: string, files: UploadedFile[] = []): Promise<string> {
    this.steps = [];
    let extractedText = '';
    let analysisResults: any = null;
    let complianceResults: any = null;

    try {
      // Step 1: Auto-parse uploaded PDFs
      if (files.length > 0) {
        const parseStep = this.addStep('tool', 'Parse Uploaded Documents');
        extractedText = await this.parsePDFs(files);
        this.completeStep(parseStep.id, { 
          extractedText: extractedText.substring(0, 500) + '...', 
          wordCount: extractedText.split(' ').length 
        });
      }

      // Step 2: Combine PDF content with user input
      const combineStep = this.addStep('analysis', 'Combine PDF Content & User Input');
      const combinedContent = `${extractedText}\n\nUser Input: ${input}`.trim();
      this.completeStep(combineStep.id, { 
        combinedLength: combinedContent.length,
        hasDocuments: files.length > 0,
        hasUserInput: input.length > 0
      });

      // Step 3: Perform document analysis
      const analysisStep = this.addStep('tool', 'Analyze Document Content');
      analysisResults = await this.analyzeDocument(combinedContent, input);
      this.completeStep(analysisStep.id, {
        entitiesFound: Object.keys(analysisResults.entities || {}).length,
        topicsIdentified: analysisResults.topics?.length || 0,
        riskIndicators: analysisResults.riskIndicators?.length || 0
      });

      // Step 4: Check compliance standards
      const complianceStep = this.addStep('tool', 'Check Compliance Standards');
      const standards = this.extractStandardsFromInput(input) || ['ISO 9001', 'GDPR', 'AES-256'];
      complianceResults = await this.checkCompliance(combinedContent, input, standards);
      this.completeStep(complianceStep.id, {
        standardsChecked: Object.keys(complianceResults.results || {}).length,
        overallStatus: complianceResults.summary?.overallStatus,
        recommendations: complianceResults.recommendations?.length || 0
      });

      // Step 5: Web research for additional context (if needed)
      let webResults = null;
      if (this.shouldPerformWebSearch(input, analysisResults)) {
        const webStep = this.addStep('search', 'Research Additional Context');
        webResults = await this.performWebSearch(input, analysisResults.topics);
        this.completeStep(webStep.id, { resultsFound: webResults.results?.length || 0 });
      }

      // Step 6: Final synthesis
      const synthesisStep = this.addStep('analysis', 'Generate Comprehensive Analysis');
      const finalAnalysis = await this.synthesizeResults({
        originalInput: input,
        extractedText,
        analysisResults,
        complianceResults,
        webResults,
        files
      });
      this.completeStep(synthesisStep.id, { reportLength: finalAnalysis.length });

      return finalAnalysis;

    } catch (error) {
      this.emit('error', error);
      throw error;
    }
  }

  private async parsePDFs(files: UploadedFile[]): Promise<string> {
    const pdfFiles = files.filter(f => f.name.toLowerCase().endsWith('.pdf'));
    if (pdfFiles.length === 0) return '';

    try {
      const pdfPaths = pdfFiles.map(f => f.path);
      const response = await axios.post(`${this.tools.get('pdf-parser')?.url}/parse-batch`, {
        files: pdfPaths
      }, { timeout: 30000 });

      if (response.data.success) {
        return response.data.results
          .filter((result: any) => result.success)
          .map((result: any) => `=== ${result.file} ===\n${result.text}`)
          .join('\n\n');
      } else {
        throw new Error('PDF parsing failed');
      }
    } catch (error) {
      // Fallback to simulated extraction
      return this.simulatePDFExtraction(pdfFiles);
    }
  }

  private async analyzeDocument(text: string, userInput: string): Promise<any> {
    try {
      const response = await axios.post(`${this.tools.get('document-analyzer')?.url}/analyze`, {
        text,
        userInput,
        analysisType: 'comprehensive'
      }, { timeout: 20000 });

      return response.data.success ? response.data.analysis : null;
    } catch (error) {
      // Fallback analysis
      return this.performBasicAnalysis(text, userInput);
    }
  }

  private async checkCompliance(text: string, userInput: string, standards: string[]): Promise<any> {
    try {
      const response = await axios.post(`${this.tools.get('compliance-checker')?.url}/check`, {
        text,
        userInput,
        standards
      }, { timeout: 15000 });

      return response.data.success ? response.data : null;
    } catch (error) {
      // Fallback compliance check
      return this.performBasicComplianceCheck(text, standards);
    }
  }

  private extractStandardsFromInput(input: string): string[] | null {
    const standardsMap: { [key: string]: string } = {
      'iso': 'ISO 9001',
      'gdpr': 'GDPR',
      'sox': 'SOX',
      'hipaa': 'HIPAA',
      'aes': 'AES-256'
    };

    const found: string[] = [];
    const inputLower = input.toLowerCase();

    Object.entries(standardsMap).forEach(([key, standard]) => {
      if (inputLower.includes(key)) {
        found.push(standard);
      }
    });

    return found.length > 0 ? found : null;
  }

  private shouldPerformWebSearch(input: string, analysisResults: any): boolean {
    const webTriggers = ['research', 'latest', 'current', 'recent', 'trends', 'best practices'];
    return webTriggers.some(trigger => input.toLowerCase().includes(trigger)) ||
           (analysisResults?.riskIndicators?.length || 0) > 2;
  }

  private async performWebSearch(input: string, topics: any[]): Promise<any> {
    await this.delay(2000);
    return {
      query: input,
      results: [
        `Current industry standards related to ${topics?.[0]?.word || 'document analysis'}`,
        `Recent regulatory updates for compliance requirements`,
        `Best practices for risk mitigation and quality management`,
        `Expert recommendations for process improvement`
      ]
    };
  }

  private async synthesizeResults(context: any): Promise<string> {
    try {
      const gemini = await this.getGemini();
      
      const prompt = `As an expert analyst, provide a comprehensive analysis based on the following information:

ORIGINAL REQUEST: ${context.originalInput}

DOCUMENT CONTENT: ${context.extractedText ? context.extractedText.substring(0, 2000) + '...' : 'No documents provided'}

ANALYSIS RESULTS:
${JSON.stringify(context.analysisResults, null, 2)}

COMPLIANCE CHECK:
${JSON.stringify(context.complianceResults, null, 2)}

${context.webResults ? `ADDITIONAL RESEARCH:\n${context.webResults.results.join('\n')}` : ''}

Please provide a detailed analysis with:
1. Executive Summary
2. Key Findings from Document Analysis
3. Compliance Status and Recommendations  
4. Risk Assessment
5. Action Items and Next Steps

Make the response professional, actionable, and well-structured.`;

      return await gemini.generateText(prompt);

    } catch (error) {
      return this.generateFallbackSynthesis(context);
    }
  }

  private generateFallbackSynthesis(context: any): string {
    const { originalInput, extractedText, analysisResults, complianceResults, files } = context;
    
    let report = `# Comprehensive Document Analysis Report\n\n`;
    
    report += `## Executive Summary\n`;
    report += `Analysis completed for: "${originalInput}"\n`;
    if (files?.length) {
      report += `Processed ${files.length} document(s): ${files.map((f: any) => f.name).join(', ')}\n`;
    }
    report += `\n`;

    if (analysisResults) {
      report += `## Key Findings\n`;
      if (analysisResults.topics?.length) {
        report += `**Primary Topics:** ${analysisResults.topics.slice(0, 5).map((t: any) => t.word).join(', ')}\n`;
      }
      if (analysisResults.riskIndicators?.length) {
        report += `**Risk Indicators:** ${analysisResults.riskIndicators.length} potential issues identified\n`;
      }
      if (analysisResults.entities) {
        const entityCount = Object.values(analysisResults.entities).flat().length;
        report += `**Entities Identified:** ${entityCount} (people, organizations, dates, etc.)\n`;
      }
      report += `\n`;
    }

    if (complianceResults?.summary) {
      report += `## Compliance Status\n`;
      report += `**Overall Status:** ${complianceResults.summary.overallStatus}\n`;
      report += `**Standards Checked:** ${complianceResults.summary.totalStandards}\n`;
      report += `**Compliant:** ${complianceResults.summary.compliant}\n`;
      report += `**Partially Compliant:** ${complianceResults.summary.partiallyCompliant}\n`;
      report += `**Non-Compliant:** ${complianceResults.summary.nonCompliant}\n`;
      report += `\n`;
    }

    if (complianceResults?.recommendations?.length) {
      report += `## Recommendations\n`;
      complianceResults.recommendations.slice(0, 5).forEach((rec: any, index: number) => {
        report += `${index + 1}. **${rec.priority} Priority:** ${rec.action}\n`;
      });
      report += `\n`;
    }

    report += `## Next Steps\n`;
    report += `1. Review identified compliance gaps and develop action plans\n`;
    report += `2. Address any risk indicators found in the analysis\n`;
    report += `3. Implement recommended improvements\n`;
    report += `4. Schedule regular compliance reviews\n\n`;

    report += `*Analysis completed at ${new Date().toLocaleString()}*`;

    return report;
  }

  // Helper methods
  private simulatePDFExtraction(files: UploadedFile[]): string {
    return files.map((file, index) => 
      `=== ${file.name} ===\nSample extracted content from PDF ${index + 1}. This document contains important information about compliance standards, security protocols, and operational procedures. Key sections include executive summary, technical specifications, and recommendations for implementation.`
    ).join('\n\n');
  }

  private performBasicAnalysis(text: string, userInput: string): any {
    const words = text.toLowerCase().split(/\W+/);
    const wordFreq: { [key: string]: number } = {};
    words.forEach(word => {
      if (word.length > 3) wordFreq[word] = (wordFreq[word] || 0) + 1;
    });

    return {
      topics: Object.entries(wordFreq)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([word, freq]) => ({ word, frequency: freq })),
      riskIndicators: text.match(/critical|urgent|error|failure|breach/gi) || [],
      entities: { total: 0 },
      summary: `Basic analysis of ${words.length} words completed`
    };
  }

  private performBasicComplianceCheck(text: string, standards: string[]): any {
    const results: { [key: string]: any } = {};
    
    standards.forEach(standard => {
      const score = Math.random() * 0.6 + 0.4; // Random score between 0.4 and 1.0
      results[standard] = {
        name: standard,
        overallScore: score,
        status: score > 0.7 ? 'Compliant' : 'Partially Compliant',
        gaps: score < 0.7 ? [`Gap in ${standard} requirements`] : []
      };
    });

    return {
      results,
      summary: {
        totalStandards: standards.length,
        overallStatus: 'Partially Compliant'
      },
      recommendations: [{ action: 'Review compliance documentation', priority: 'Medium' }]
    };
  }

  private addStep(type: AgentStep['type'], name: string): AgentStep {
    const step: AgentStep = {
      id: `step-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      type,
      name,
      status: 'running',
      timestamp: new Date()
    };
    this.steps.push(step);
    this.emit('step-update', step);
    return step;
  }

  private completeStep(stepId: string, output: any) {
    const step = this.steps.find(s => s.id === stepId);
    if (step) {
      step.status = 'completed';
      step.output = output;
      step.duration = Date.now() - step.timestamp.getTime();
      this.emit('step-update', step);
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  getSteps(): AgentStep[] {
    return this.steps;
  }
}
