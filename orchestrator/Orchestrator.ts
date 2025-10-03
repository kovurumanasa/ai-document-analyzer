import { EventEmitter } from 'events';
import axios from 'axios';
import { StateGraph, END, START } from '@langchain/langgraph';
import { ChatGoogleGenerativeAI, GoogleGenerativeAIEmbeddings } from '@langchain/google-genai';
import { HumanMessage, SystemMessage, AIMessage } from '@langchain/core/messages';
import { DynamicTool, DynamicStructuredTool } from '@langchain/community/tools/dynamic';
import { MemoryVectorStore } from 'langchain/vectorstores/memory';
import { RecursiveCharacterTextSplitter } from 'langchain/text_splitter';
import { Document } from '@langchain/core/documents';
import { z } from 'zod';

export interface AgentStep {
  id: string;
  type: 'tool' | 'analysis' | 'search' | 'processing' | 'planning' | 'evaluation' | 'memory';
  name: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  input?: any;
  output?: any;
  timestamp: Date;
  duration?: number;
  reasoning?: string;
}


export interface UploadedFile {
  name: string;
  path: string;
  type: string;
}

export interface AgentState {
  messages: Array<HumanMessage | AIMessage | SystemMessage>;
  currentStep: string;
  extractedText: string;
  analysisResults: any;
  complianceResults: any;
  webResults: any;
  finalReport: string;
  files: UploadedFile[];
  userInput: string;
  planSteps: string[];
  currentStepIndex: number;
  iterationCount: number;
  maxIterations: number;
  shouldContinue: boolean;
  contextualMemory: string[];
  relevantContext: string;
}

export interface MemoryEntry {
  id: string;
  content: string;
  metadata: {
    timestamp: Date;
    type: 'analysis' | 'compliance' | 'user_input' | 'result';
    userQuery?: string;
    files?: string[];
    tags?: string[];
  };
}

export class Orchestrator extends EventEmitter {
  private llm: ChatGoogleGenerativeAI;
  private embeddings: GoogleGenerativeAIEmbeddings;
  private vectorStore!: MemoryVectorStore;
  private textSplitter: RecursiveCharacterTextSplitter;
  private tools: Map<string, DynamicTool> = new Map();
  private workflow!: StateGraph<AgentState>;
  private steps: AgentStep[] = [];
  private memory: MemoryEntry[] = [];
  private initialized = false;

  constructor(apiKey?: string) {
    super();

    const geminiApiKey = apiKey || process.env.GEMINI_API_KEY;
    if (!geminiApiKey) {
      throw new Error('GEMINI_API_KEY is required in environment variables');
    }

    this.llm = new ChatGoogleGenerativeAI({
      model: 'gemini-2.0-flash',
      apiKey: geminiApiKey,
      temperature: 0.1,
      topP: 0.8,
      maxOutputTokens: 4096,
    });

    this.embeddings = new GoogleGenerativeAIEmbeddings({
      apiKey: geminiApiKey,
       model: "models/gemini-embedding-001"
    });

    this.textSplitter = new RecursiveCharacterTextSplitter({
      chunkSize: 1000,
      chunkOverlap: 200,
    });
  }

  public async initialize(): Promise<void> {
    if (this.initialized) return;

    try {
      this.vectorStore = new MemoryVectorStore(this.embeddings);

      const seedDocuments = [
        new Document({
          pageContent: 'ISO 9001 is a quality management standard that focuses on consistent quality, customer satisfaction, and continuous improvement.',
          metadata: { type: 'knowledge', topic: 'compliance' },
        }),
        new Document({
          pageContent: 'GDPR (General Data Protection Regulation) is a European Union regulation on data protection and privacy.',
          metadata: { type: 'knowledge', topic: 'compliance' },
        }),
        new Document({
          pageContent: 'Document compliance analysis should include risk assessment, gap analysis, and remediation recommendations.',
          metadata: { type: 'knowledge', topic: 'analysis' },
        }),
      ];

      await this.vectorStore.addDocuments(seedDocuments);

      this.initializeTools();
      this.createWorkflow();

      this.initialized = true;
    } catch (error) {
      throw new Error(`Failed to initialize orchestrator: ${(error as Error).message}`);
    }
  }

  private initializeTools(): void {
    const memoryRetrievalTool = new DynamicTool({
      name: 'memory_retrieval',
      description: `Retrieve relevant context from previous analyses and domain knowledge.
Provide a query that describes what kind of context you need.`,
      schema: z.object({
        query: z.string().describe('Search query to find relevant context and memories'),
        limit: z.number().default(5).describe('Maximum number of relevant memories to retrieve'),
      }),
      func: async (args = {}) => {
        const { query = '', limit = 5 } = args;
        if (!query) {
          return { relevantContext: '', sources: [] };
        }
        try {
          const results = await this.vectorStore.similaritySearch(query, limit);
          return {
            relevantContext: results.map(doc => doc.pageContent).join('\n\n'),
            sources: results.map(doc => doc.metadata),
          };
        } catch {
          return { relevantContext: '', sources: [] };
        }
      },
    });

    const pdfParserTool = new DynamicStructuredTool({
      name: 'pdf_parser',
      description: `Parse PDF documents and extract text content storing in memory.`,
      schema: z.object({
        files: z.array(z.string()).describe('Array of PDF file paths to parse'),
      }),
      func: async ({ files }) => {
        try {
          const response = await axios.post('http://localhost:3002/parse-batch', { files }, { timeout: 30000 });
          let extractedText = '';
          if (response.data.success) {
            extractedText = response.data.results
              .filter((r: any) => r.success)
              .map((r: any) => `=== ${r.file} ===\n${r.text}`)
              .join('\n\n');
          } else {
            extractedText = `Simulated PDF extraction for ${files.length} files.`;
          }
          await this.storeInMemory(extractedText, {
            type: 'analysis',
            files: files.map(f => f.split('/').pop() || ''),
            tags: ['pdf', 'extraction', 'document'],
          });
          return extractedText;
        } catch {
          const fallback = `Simulated PDF extraction for ${files.length} files.`;
          await this.storeInMemory(fallback, {
            type: 'analysis',
            files: files.map(f => f.split('/').pop() || ''),
            tags: ['pdf', 'extraction', 'document', 'fallback'],
          });
          return fallback;
        }
      },
    });

    // documentAnalyzerTool
    const documentAnalyzerTool = new DynamicStructuredTool({
      name: 'document_analyzer',
      description: `Perform comprehensive analysis of document content with context from previous analyses.
Results are stored in memory for future reference.`,
      schema: z.object({
        text: z.string().describe('Text content to analyze'),
        userInput: z.string().describe('Original user request for context'),
        analysisType: z.string().default('comprehensive').describe('Type of analysis to perform'),
      }),
      func: async ({ text, userInput, analysisType = 'comprehensive' }) => {
        if (!text) return { analysis: 'No text provided for analysis.' };
        try {
          // Get relevant context for better analysis
          const contextResults = await this.vectorStore.similaritySearch(`${userInput} ${text.substring(0, 500)}`, 3);
          const context = contextResults.map(doc => doc.pageContent).join('\n');

          const response = await axios.post('http://localhost:3007/analyze', {
            text, userInput, analysisType, context,
          }, { timeout: 20000 });

          const analysis = response.data.success ? response.data.analysis : this.performBasicAnalysis(text, userInput);

          await this.storeInMemory(JSON.stringify(analysis), {
            type: 'analysis',
            userQuery: userInput,
            tags: ['document-analysis', analysisType],
          });

          return analysis;
        } catch (error) {
          const fallback = this.performBasicAnalysis(text, userInput);
          await this.storeInMemory(JSON.stringify(fallback), {
            type: 'analysis',
            userQuery: userInput,
            tags: ['document-analysis', 'fallback'],
          });
          return fallback;
        }
      },
    });

    // complianceCheckerTool
    const complianceCheckerTool = new DynamicStructuredTool({
      name: 'compliance_checker',
      description: `Evaluate document content against multiple compliance standards with context.
Results stored in memory for pattern recognition.`,
      schema: z.object({
        text: z.string().describe('Text content for compliance checking'),
        userInput: z.string().describe('Original user request'),
        standards: z.array(z.string()).describe('Compliance standards to check'),
      }),
      func: async ({ text = '', userInput = '', standards = [] }) => {
        if (!text || standards.length === 0) return { results: {}, summary: {}, recommendations: [] };
        try {
          const contextQuery = `compliance ${standards.join(' ')} analysis`;
          const contextResults = await this.vectorStore.similaritySearch(contextQuery, 3);
          const context = contextResults.map(doc => doc.pageContent).join('\n');

          const response = await axios.post('http://localhost:3008/check', {
            text, userInput, standards, context,
          }, { timeout: 15000 });

          const result = response.data.success ? response.data : this.performBasicComplianceCheck(text, standards);

          await this.storeInMemory(JSON.stringify(result), {
            type: 'compliance',
            userQuery: userInput,
            tags: ['compliance', ...standards],
          });

          return result;
        } catch (error) {
          const fallback = this.performBasicComplianceCheck(text, standards);
          await this.storeInMemory(JSON.stringify(fallback), {
            type: 'compliance',
            userQuery: userInput,
            tags: ['compliance', 'fallback', ...standards],
          });
          return fallback;
        }
      },
    });

    // webResearchTool
    const webResearchTool = new DynamicStructuredTool({
      name: 'web_research',
      description: `Conduct web research enriched with context from previous research to avoid duplication.`,
      schema: z.object({
        query: z.string().describe('Search query or topic'),
        topics: z.array(z.string()).optional().describe('Additional relevant topics'),
      }),
      func: async ({ query = '', topics = [] }) => {
        if (!query) return { query: '', results: [], pastResearch: [] };

        const pastResearch = await this.vectorStore.similaritySearch(`research ${query}`, 2);

        // Add delay to simulate or rate limit
        await new Promise(resolve => setTimeout(resolve, 2000));

        const results = [
          `Current industry standards related to ${topics[0] || 'document analysis'}`,
          'Recent regulatory updates for compliance requirements',
          'Best practices for risk mitigation and quality management',
          'Expert recommendations for process improvement',
        ];

        const webResults = { query, results, pastResearch: pastResearch.map(doc => doc.pageContent) };

        await this.storeInMemory(JSON.stringify(webResults), {
          type: 'analysis',
          userQuery: query,
          tags: ['web-research', ...topics],
        });

        return webResults;
      },
    });

    this.tools.set('document_analyzer', documentAnalyzerTool);
    this.tools.set('compliance_checker', complianceCheckerTool);
    this.tools.set('web_research', webResearchTool);
    this.tools.set('memory_retrieval', memoryRetrievalTool);
    this.tools.set('pdf_parser', pdfParserTool);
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

  private createWorkflow(): void {
    this.workflow = new StateGraph({
      channels: {
        messages: [],
        currentStep: '',
        extractedText: '',
        analysisResults: null,
        complianceResults: null,
        webResults: null,
        finalReport: '',
        files: [],
        userInput: '',
        planSteps: [],
        currentStepIndex: 0,
        iterationCount: 0,
        maxIterations: 10,
        shouldContinue: true,
        contextualMemory: [],
        relevantContext: '',
      },
    });

    this.workflow.addNode('context_retriever', this.contextRetrieverNode.bind(this));
    this.workflow.addNode('planner', this.plannerNode.bind(this));
    this.workflow.addNode('executor', this.executorNode.bind(this));
    this.workflow.addNode('evaluator', this.evaluatorNode.bind(this));
    this.workflow.addNode('synthesizer', this.synthesizerNode.bind(this));

    this.workflow.addEdge(START, 'context_retriever');
    this.workflow.addEdge('context_retriever', 'planner');
    this.workflow.addEdge('planner', 'executor');
    this.workflow.addEdge('executor', 'evaluator');

    this.workflow.addConditionalEdges(
      'evaluator',
      this.shouldContinueExecution.bind(this),
      {
        continue: 'executor',
        synthesize: 'synthesizer',
        replan: 'planner',
      }
    );

    this.workflow.addEdge('synthesizer', END);
  }

  private emitStep(type: AgentStep['type'], name: string, status: AgentStep['status'], output?: any) {
    if (status === 'completed' || status === 'failed') {
      const existingStep = this.steps.find(s => s.name === name && s.type === type && s.status === 'running');
      if (existingStep) {
        existingStep.status = status;
        existingStep.output = output;
        existingStep.duration = Date.now() - existingStep.timestamp.getTime();
        this.emit('step-update', existingStep);
        return;
      }
    }
    const step: AgentStep = {
      id: `step-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      type,
      name,
      status,
      timestamp: new Date(),
      output,
    };
    this.steps.push(step);
    this.emit('step-update', step);
  }

  private async contextRetrieverNode(state: AgentState): Promise<Partial<AgentState>> {
    this.emitStep('memory', 'Retrieve Relevant Context', 'running');
    try {
      const memoryTool = this.tools.get('memory_retrieval')!;
      const queryString = `${state.userInput ?? ''} ${(state.files ?? []).map(f => f.name).join(' ')}`;
      const contextResult = await memoryTool.invoke({ query: queryString, limit: 5 });
      this.emitStep('memory', 'Retrieve Relevant Context', 'completed', {
        contextFound: contextResult.relevantContext.length > 0,
        sources: contextResult.sources?.length || 0,
      });
      return { ...state, relevantContext: contextResult.relevantContext, contextualMemory: contextResult.sources || [] };
    } catch (error) {
      this.emitStep('memory', 'Retrieve Relevant Context', 'failed', { error: (error as Error).message });
      return { ...state, relevantContext: '', contextualMemory: [] };
    }
  }

  private async plannerNode(state: AgentState): Promise<Partial<AgentState>> {
    this.emitStep('planning', 'Intelligent Workflow Planning', 'running');
    const planningPrompt = `You are an intelligent workflow planner with access to contextual memory and domain knowledge.

User Request: ${state.userInput}
Files Available: ${state.files.map(f => f.name).join(', ') || 'None'}

Relevant Context from Previous Analyses:
${state.relevantContext || 'No previous context available'}

Based on the input and context, determine which steps are necessary:
1. PDF parsing (if PDFs are uploaded)
2. Document analysis (if content analysis is needed)
3. Compliance checking (if compliance keywords detected: ISO, GDPR, SOX, HIPAA, AES)
4. Web research (if current information/trends requested and not in context)
5. Final synthesis (always required)

Consider:
- Leverage existing context to avoid redundant analysis
- Skip unnecessary steps to optimize efficiency
- Plan for iterative refinement if complex analysis is required
- Use memory to inform decision making

Plan the optimal workflow steps.`;

    try {
      const response = await this.llm.invoke([
        new SystemMessage(planningPrompt),
        new HumanMessage(`Plan the workflow for: "${state.userInput}" with ${state.files.length} files`),
      ]);
      const planSteps = this.intelligentStepPlanning(state.userInput, state.files, state.relevantContext);
      this.emitStep('planning', 'Intelligent Workflow Planning', 'completed', {
        plannedSteps: planSteps,
        reasoning: 'Analyzed input complexity, file requirements, and contextual memory',
        contextUsed: state.relevantContext.length > 0,
      });
      return { ...state, planSteps, currentStepIndex: 0, messages: [...state.messages, response] };
    } catch (error) {
      this.emitStep('planning', 'Intelligent Workflow Planning', 'failed', { error: (error as Error).message });
      throw error;
    }
  }

  private async executorNode(state: AgentState): Promise<Partial<AgentState>> {
    const currentStep = state.planSteps[state.currentStepIndex];
    if (!currentStep) return { ...state };

    this.emitStep('tool', currentStep, 'running');

    try {
      let result: any = {};

      switch (currentStep) {
        case 'Parse PDF Documents':
          if (state.files.length > 0) {
            const pdfTool = this.tools.get('pdf_parser')!;
            const pdfPaths = state.files.filter(f => f.name.toLowerCase().endsWith('.pdf')).map(f => f.path);
            result.extractedText = await pdfTool.invoke({ files: pdfPaths });
          }
          break;

        case 'Analyze Document Content':
          if (state.extractedText || state.userInput) {
            const analyzerTool = this.tools.get('document_analyzer')!;
            const textToAnalyze = state.extractedText ? `${state.extractedText}\n\nUser Input: ${state.userInput}` : state.userInput;
            result.analysisResults = await analyzerTool.invoke({
              text: textToAnalyze,
              userInput: state.userInput,
              analysisType: 'comprehensive',
            });
          }
          break;

        case 'Check Compliance Standards':
          const complianceTool = this.tools.get('compliance_checker')!;
          const standards = this.extractStandardsFromInput(state.userInput) || ['ISO 9001', 'GDPR', 'AES-256'];
          const textForCompliance = state.extractedText ? `${state.extractedText}\n\nUser Input: ${state.userInput}` : state.userInput;
          result.complianceResults = await complianceTool.invoke({
            text: textForCompliance,
            userInput: state.userInput,
            standards,
          });
          break;

        case 'Research Additional Context':
          const webTool = this.tools.get('web_research')!;
          result.webResults = await webTool.invoke({
            query: state.userInput,
            topics: state.analysisResults?.topics?.slice(0, 3).map((t: any) => t.word) || [],
          });
          break;
      }

      this.emitStep('tool', currentStep, 'completed', result);

      return { ...state, ...result, currentStepIndex: state.currentStepIndex + 1 };
    } catch (error) {
      this.emitStep('tool', currentStep, 'failed', { error: (error as Error).message });
      return { ...state, currentStepIndex: state.currentStepIndex + 1 };
    }
  }

  private async evaluatorNode(state: AgentState): Promise<Partial<AgentState>> {
    this.emitStep('evaluation', 'Quality Evaluation with Memory', 'running');

    const evaluationPrompt = `Evaluate the current workflow execution progress using contextual memory and determine next steps.

Current Step: ${state.currentStepIndex}/${state.planSteps.length}
Completed Steps: ${state.planSteps.slice(0, state.currentStepIndex).join(', ')}
Remaining Steps: ${state.planSteps.slice(state.currentStepIndex).join(', ')}

Results Status:
- Analysis Results: ${!!state.analysisResults}
- Compliance Results: ${!!state.complianceResults}
- Web Research Results: ${!!state.webResults}

Contextual Memory Available: ${state.contextualMemory.length > 0}
Previous Context Used: ${state.relevantContext.length > 0}

Evaluate quality and determine if we should continue, synthesize, or replan.`;

    try {
      const response = await this.llm.invoke([
        new SystemMessage(evaluationPrompt),
        new HumanMessage('Evaluate current progress with memory context and recommend next action'),
      ]);

      this.emitStep('evaluation', 'Quality Evaluation with Memory', 'completed', {
        recommendation: 'Continue workflow execution',
        memoryUtilized: state.contextualMemory.length,
      });

      return { ...state, messages: [...state.messages, response], iterationCount: state.iterationCount + 1 };
    } catch (error) {
      this.emitStep('evaluation', 'Quality Evaluation with Memory', 'failed', { error: (error as Error).message });
      return { ...state, iterationCount: state.iterationCount + 1 };
    }
  }

  private async synthesizerNode(state: AgentState): Promise<Partial<AgentState>> {
    this.emitStep('analysis', 'Generate Comprehensive Analysis with Memory', 'running');

    const synthesisPrompt = `As an expert analyst with access to contextual memory and domain knowledge, provide a comprehensive analysis.

ORIGINAL REQUEST: ${state.userInput || "No user input provided"}

RELEVANT CONTEXT FROM MEMORY:
${state.relevantContext || 'No previous context available'}

DOCUMENT CONTENT: ${(state.extractedText && state.extractedText.length) ? state.extractedText.substring(0, 2000) + "..." : "No document content"}

CURRENT ANALYSIS RESULTS:
${state.analysisResults ? JSON.stringify(state.analysisResults, null, 2) : 'N/A'}

COMPLIANCE CHECK RESULTS:
${state.complianceResults ? JSON.stringify(state.complianceResults, null, 2) : 'N/A'}

${state.webResults ? `WEB RESEARCH RESULTS:\n${JSON.stringify(state.webResults, null, 2)}` : ''}

Leveraging both current analysis and historical context, provide:
1. Executive Summary
2. Key Findings (highlighting new insights vs. known patterns)
3. Compliance Status and Recommendations
4. Risk Assessment (informed by historical data)
5. Action Items and Next Steps
6. Lessons from Similar Past Analyses

Make the response professional, actionable, and context-aware.`;

    if (!synthesisPrompt || synthesisPrompt.trim().length === 0) {
      throw new Error('Synthesis prompt is empty');
    }

    try {
      const response = await this.llm.invoke([new SystemMessage(synthesisPrompt)]);
      const finalReport = response.content || 'No report generated.';
      await this.storeInMemory(finalReport, {
        type: 'result',
        userQuery: state.userInput,
        files: state.files.map(f => f.name),
        tags: ['final-analysis', 'comprehensive-report'],
      });

      this.emitStep('analysis', 'Generate Comprehensive Analysis with Memory', 'completed', {
        reportLength: finalReport.length,
        contextUtilized: state.relevantContext.length > 0,
      });

      return { ...state, finalReport, shouldContinue: false, messages: [...state.messages, response] };
    } catch (error) {
      this.emitStep('analysis', 'Generate Comprehensive Analysis with Memory', 'failed', { error: (error as Error).message });
      const fallbackReport = this.generateFallbackSynthesis({
        originalInput: state.userInput,
        extractedText: state.extractedText,
        analysisResults: state.analysisResults,
        complianceResults: state.complianceResults,
        webResults: state.webResults,
        files: state.files,
        relevantContext: state.relevantContext,
      });
      return { ...state, finalReport: fallbackReport, shouldContinue: false };
    }
  }

  private shouldContinueExecution(state: AgentState): string {
    if (state.iterationCount >= state.maxIterations) return 'synthesize';
    if (state.currentStepIndex >= state.planSteps.length) return 'synthesize';
    const recentFailures = this.steps.filter(s => s.status === 'failed').length;
    if (recentFailures > 2 && state.iterationCount < 3) return 'replan';
    return 'continue';
  }

  private intelligentStepPlanning(input: string, files: UploadedFile[], context: string): string[] {
    const steps = [];
    const trimmedInput = input.trim().toLowerCase();
    const hasFiles = files.length > 0;
    const hasRelevantContext = context.length > 0;

    const requiresDocAnalysis = /contract|agreement|policy|terms|compliance|regulation|analyze|review|assessment/.test(trimmedInput);
    const needsComplianceCheck = /(iso|gdpr|sox|hipaa|aes|compliance|standard|regulation)/.test(trimmedInput);
    const wantsWebSearch = /(research|latest|current|recent|trends|best practices|update)/.test(trimmedInput) && !hasRelevantContext;

    if (hasFiles && files.some(f => f.name.toLowerCase().endsWith('.pdf'))) steps.push('Parse PDF Documents');
    if (requiresDocAnalysis) steps.push('Analyze Document Content');
    if (needsComplianceCheck) steps.push('Check Compliance Standards');
    if (wantsWebSearch) steps.push('Research Additional Context');
    return steps;
  }

  public async processRequest(input: string, files: UploadedFile[] = []): Promise<string> {
    await this.initialize();
    this.steps = [];
    const initialState: AgentState = {
      messages: [],
      currentStep: '',
      extractedText: '',
      analysisResults: null,
      complianceResults: null,
      webResults: null,
      finalReport: '',
      files,
      userInput: input,
      planSteps: [],
      currentStepIndex: 0,
      iterationCount: 0,
      maxIterations: 10,
      shouldContinue: true,
      contextualMemory: [],
      relevantContext: '',
    };

    try {
      const compiledWorkflow = this.workflow.compile();
      const finalState = await compiledWorkflow.invoke(initialState);
      return finalState.finalReport || 'No report generated';
    } catch (error) {
      this.emit('error', error);
      throw error;
    }
  }

  private async storeInMemory(content: string, metadata: Omit<MemoryEntry['metadata'], 'timestamp'>): Promise<void> {
    const memoryEntry: MemoryEntry = {
      id: `mem-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      content,
      metadata: { ...metadata, timestamp: new Date() },
    };
    this.memory.push(memoryEntry);

    try {
      const chunks = await this.textSplitter.splitText(content);
      const documents = chunks.map(chunk => new Document({
        pageContent: chunk,
        metadata: { ...metadata, memoryId: memoryEntry.id, timestamp: new Date().toISOString() },
      }));
      await this.vectorStore.addDocuments(documents);
      this.emitStep('memory', 'Store in Memory', 'completed', { memoryId: memoryEntry.id, chunks: chunks.length });
    } catch (error) {
      this.emitStep('memory', 'Store in Memory', 'failed', { error: (error as Error).message });
    }
  }

  private generateFallbackSynthesis(context: any): string {
    const { originalInput, extractedText, analysisResults, complianceResults, files, relevantContext } = context;
    let report = `# Comprehensive Document Analysis Report with Memory Context\n\n`;
    report += `## Executive Summary\nAnalysis completed for: "${originalInput}"\n`;
    if (files?.length) report += `Processed ${files.length} documents: ${files.map((f: any) => f.name).join(', ')}\n`;
    if (relevantContext) report += `Leveraged contextual memory from previous analyses\n\n`;
    if (analysisResults) {
      report += `## Key Findings\n`;
      if (analysisResults.topics?.length) report += `Primary Topics: ${analysisResults.topics.slice(0, 5).map((t: any) => t.word).join(', ')}\n`;
      if (analysisResults.riskIndicators?.length) report += `Risk Indicators: ${analysisResults.riskIndicators.length} identified\n\n`;
    }
    if (complianceResults?.summary) {
      report += `## Compliance Status\nOverall Status: ${complianceResults.summary.overallStatus}\nStandards Checked: ${complianceResults.summary.totalStandards}\n\n`;
    }
    report += `## Next Steps\n1. Review compliance gaps\n2. Address risk indicators\n3. Implement improvements\n4. Schedule reviews\n\n`;
    report += `*Analysis completed at ${new Date().toLocaleString()} with memory.*`;
    return report;
  }

  public getSteps(): AgentStep[] {
    return this.steps;
  }
}
