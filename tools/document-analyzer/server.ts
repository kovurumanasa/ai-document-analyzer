const express = require('express');
const cors = require('cors');
const natural = require('natural');
const nlp = require('compromise');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json());

// Document analysis endpoint
app.post('/analyze', async (req, res) => {
  try {
    const { text, userInput, analysisType = 'comprehensive' } = req.body;
    
    if (!text) {
      return res.status(400).json({ error: 'Text content required' });
    }

    const analysis = await performDocumentAnalysis(text, userInput, analysisType);
    
    res.json({
      success: true,
      analysis,
      metadata: {
        textLength: text.length,
        wordCount: text.split(/\s+/).length,
        analysisType,
        timestamp: new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('Analysis Error:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

async function performDocumentAnalysis(text, userInput, analysisType) {
  const doc = nlp(text);
  const userDoc = nlp(userInput || '');
  
  // Extract key information
  const entities = extractEntities(doc);
  const topics = extractTopics(text);
  const sentiment = analyzeSentiment(text);
  const keyPhrases = extractKeyPhrases(text);
  const structuralAnalysis = analyzeStructure(doc);
  
  // Analyze user intent if provided
  const userIntent = userInput ? analyzeUserIntent(userDoc) : null;
  
  // Risk indicators
  const riskIndicators = identifyRiskIndicators(text);
  
  // Compliance keywords
  const complianceKeywords = findComplianceKeywords(text);
  
  return {
    entities,
    topics,
    sentiment,
    keyPhrases,
    structuralAnalysis,
    userIntent,
    riskIndicators,
    complianceKeywords,
    summary: generateSummary(text, entities, topics),
    recommendations: generateRecommendations(text, userInput, riskIndicators)
  };
}

function extractEntities(doc) {
  return {
    people: doc.people().out('array'),
    places: doc.places().out('array'),
    organizations: doc.organizations().out('array'),
    dates: doc.dates().out('array'),
    money: doc.money().out('array'),
    percentages: doc.percentages().out('array')
  };
}

function extractTopics(text) {
  const words = text.toLowerCase().split(/\W+/);
  const wordFreq = {};
  
  // Filter out common words
  const stopWords = new Set(['the', 'is', 'at', 'which', 'on', 'and', 'a', 'to', 'are', 'as', 'was', 'will', 'be']);
  
  words.forEach(word => {
    if (word.length > 3 && !stopWords.has(word)) {
      wordFreq[word] = (wordFreq[word] || 0) + 1;
    }
  });
  
  return Object.entries(wordFreq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([word, freq]) => ({ word, frequency: freq }));
}

function analyzeSentiment(text) {
  const analyzer = new natural.SentimentAnalyzer('English', 
    natural.PorterStemmer, ['negation']);
  const tokenizer = new natural.WordTokenizer();
  
  const tokens = tokenizer.tokenize(text);
  const score = analyzer.getSentiment(tokens);
  
  return {
    score,
    classification: score > 0.1 ? 'positive' : score < -0.1 ? 'negative' : 'neutral'
  };
}

function extractKeyPhrases(text) {
  const doc = nlp(text);
  return doc.match('#Noun+').out('array').slice(0, 15);
}

function analyzeStructure(doc) {
  return {
    sentences: doc.sentences().length,
    paragraphs: doc.text().split('\n\n').length,
    avgSentenceLength: doc.text().length / doc.sentences().length,
    hasHeaders: /^[A-Z][^\n]*:|\d+\.|#/m.test(doc.text()),
    hasBulletPoints: /[•·\-\*]\s/.test(doc.text())
  };
}

function analyzeUserIntent(userDoc) {
  const intentKeywords = {
    analysis: ['analyze', 'review', 'examine', 'assess'],
    compliance: ['comply', 'regulation', 'standard', 'audit'],
    risk: ['risk', 'threat', 'danger', 'vulnerability'],
    summary: ['summarize', 'overview', 'brief', 'summary']
  };
  
  const userText = userDoc.text().toLowerCase();
  const detectedIntents = {};
  
  Object.entries(intentKeywords).forEach(([intent, keywords]) => {
    const matches = keywords.filter(keyword => userText.includes(keyword));
    if (matches.length > 0) {
      detectedIntents[intent] = matches;
    }
  });
  
  return detectedIntents;
}

function identifyRiskIndicators(text) {
  const riskPatterns = [
    /critical|urgent|emergency|failure|error|breach|violation/gi,
    /non.?compliant|non.?conforming|inadequate|insufficient/gi,
    /expired|overdue|missing|absent|lacking/gi,
    /unauthorized|forbidden|prohibited/gi
  ];
  
  const indicators = [];
  riskPatterns.forEach((pattern, index) => {
    const matches = text.match(pattern);
    if (matches) {
      indicators.push({
        type: ['Critical', 'Compliance', 'Process', 'Security'][index],
        instances: matches.length,
        examples: matches.slice(0, 3)
      });
    }
  });
  
  return indicators;
}

function findComplianceKeywords(text) {
  const complianceTerms = {
    'ISO': /ISO\s*\d+/gi,
    'GDPR': /GDPR|General Data Protection Regulation/gi,
    'SOX': /SOX|Sarbanes.?Oxley/gi,
    'HIPAA': /HIPAA|Health Insurance Portability/gi,
    'AES': /AES.?\d+|Advanced Encryption Standard/gi,
    'Encryption': /encrypt|cipher|cryptograph/gi,
    'Audit': /audit|review|assessment|evaluation/gi,
    'Security': /security|secure|protection|safeguard/gi
  };
  
  const found = {};
  Object.entries(complianceTerms).forEach(([term, pattern]) => {
    const matches = text.match(pattern);
    if (matches) {
      found[term] = {
        count: matches.length,
        examples: [...new Set(matches.slice(0, 3))]
      };
    }
  });
  
  return found;
}

function generateSummary(text, entities, topics) {
  const topTopics = topics.slice(0, 3).map(t => t.word).join(', ');
  const entityCount = Object.values(entities).flat().length;
  
  return `Document focuses on ${topTopics}. Contains ${entityCount} identified entities. ` +
         `Key themes relate to the primary topics mentioned.`;
}

function generateRecommendations(text, userInput, riskIndicators) {
  const recommendations = [];
  
  if (riskIndicators.length > 0) {
    recommendations.push('Review identified risk indicators and implement mitigation strategies');
  }
  
  if (userInput && userInput.toLowerCase().includes('compliance')) {
    recommendations.push('Conduct thorough compliance review against applicable standards');
  }
  
  if (text.length < 500) {
    recommendations.push('Document appears brief - consider adding more detail for comprehensive analysis');
  }
  
  return recommendations.length > 0 ? recommendations : 
    ['Document appears well-structured with no immediate concerns identified'];
}

const PORT = process.env.PORT || 3007;
app.listen(PORT, () => {
  console.log(`Document Analyzer Service running on port ${PORT}`);
});

app.use('/ui', express.static(path.join(__dirname, 'public')));
