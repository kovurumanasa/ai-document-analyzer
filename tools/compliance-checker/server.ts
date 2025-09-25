const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

// Compliance standards database
const COMPLIANCE_STANDARDS = {
  'ISO 9001': {
    name: 'ISO 9001 Quality Management',
    requirements: [
      'documented quality management system',
      'management responsibility',
      'resource management',
      'product realization',
      'measurement and analysis',
      'improvement processes'
    ],
    keywords: ['quality', 'management', 'process', 'customer', 'satisfaction', 'improvement']
  },
  'GDPR': {
    name: 'General Data Protection Regulation',
    requirements: [
      'lawful basis for processing',
      'data subject rights',
      'privacy by design',
      'data protection impact assessment',
      'breach notification',
      'data protection officer'
    ],
    keywords: ['personal data', 'consent', 'privacy', 'data subject', 'processing', 'breach']
  },
  'SOX': {
    name: 'Sarbanes-Oxley Act',
    requirements: [
      'internal controls',
      'financial reporting',
      'management assessment',
      'auditor attestation',
      'disclosure controls',
      'certification'
    ],
    keywords: ['financial', 'controls', 'reporting', 'audit', 'disclosure', 'certification']
  },
  'AES-256': {
    name: 'Advanced Encryption Standard 256-bit',
    requirements: [
      '256-bit key length',
      'symmetric encryption',
      'approved cipher modes',
      'key management',
      'secure implementation',
      'regular review'
    ],
    keywords: ['encryption', 'AES', '256', 'cipher', 'key', 'cryptographic']
  },
  'HIPAA': {
    name: 'Health Insurance Portability and Accountability Act',
    requirements: [
      'administrative safeguards',
      'physical safeguards',
      'technical safeguards',
      'breach notification',
      'business associate agreements',
      'minimum necessary'
    ],
    keywords: ['PHI', 'healthcare', 'medical', 'patient', 'safeguards', 'breach']
  }
};

app.post('/check', async (req, res) => {
  try {
    const { text, userInput, standards = [] } = req.body;
    
    if (!text) {
      return res.status(400).json({ error: 'Text content required' });
    }

    const combinedText = `${text} ${userInput || ''}`.toLowerCase();
    const results = await performComplianceCheck(combinedText, standards);
    
    res.json({
      success: true,
      results,
      summary: generateComplianceSummary(results),
      recommendations: generateComplianceRecommendations(results),
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Compliance Check Error:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

async function performComplianceCheck(text, requestedStandards) {
  const results = {};
  
  // If no specific standards requested, check all
  const standardsToCheck = requestedStandards.length > 0 ? 
    requestedStandards : Object.keys(COMPLIANCE_STANDARDS);
  
  for (const standardKey of standardsToCheck) {
    const standard = COMPLIANCE_STANDARDS[standardKey];
    if (!standard) continue;
    
    const compliance = checkStandardCompliance(text, standard);
    results[standardKey] = {
      name: standard.name,
      overallScore: compliance.overallScore,
      status: compliance.status,
      keywordMatches: compliance.keywordMatches,
      requirementsCoverage: compliance.requirementsCoverage,
      gaps: compliance.gaps,
      evidence: compliance.evidence
    };
  }
  
  return results;
}

function checkStandardCompliance(text, standard) {
  const keywordMatches = [];
  const evidence = [];
  const gaps = [];
  
  // Check for standard keywords
  standard.keywords.forEach(keyword => {
    const regex = new RegExp(keyword, 'gi');
    const matches = text.match(regex);
    if (matches) {
      keywordMatches.push({
        keyword,
        count: matches.length,
        contexts: extractContexts(text, keyword)
      });
    }
  });
  
  // Check requirements coverage
  const requirementsCoverage = standard.requirements.map(requirement => {
    const reqWords = requirement.split(' ');
    const found = reqWords.some(word => 
      text.includes(word.toLowerCase()) || 
      keywordMatches.some(km => km.keyword.includes(word.toLowerCase()))
    );
    
    if (!found) {
      gaps.push(requirement);
    }
    
    return {
      requirement,
      covered: found,
      confidence: found ? calculateConfidence(text, reqWords) : 0
    };
  });
  
  // Find evidence sentences
  keywordMatches.forEach(match => {
    match.contexts.forEach(context => {
      evidence.push({
        keyword: match.keyword,
        context: context.substring(0, 200) + '...',
        relevance: calculateRelevance(context, standard.keywords)
      });
    });
  });
  
  const overallScore = calculateOverallScore(keywordMatches, requirementsCoverage);
  const status = overallScore >= 0.7 ? 'Compliant' : 
                overallScore >= 0.4 ? 'Partially Compliant' : 'Non-Compliant';
  
  return {
    overallScore,
    status,
    keywordMatches,
    requirementsCoverage,
    gaps,
    evidence: evidence.slice(0, 5) // Top 5 evidence items
  };
}

function extractContexts(text, keyword) {
  const regex = new RegExp(`.{0,50}${keyword}.{0,50}`, 'gi');
  return text.match(regex) || [];
}

function calculateConfidence(text, words) {
  const foundWords = words.filter(word => 
    text.toLowerCase().includes(word.toLowerCase())
  );
  return foundWords.length / words.length;
}

function calculateRelevance(context, standardKeywords) {
  const contextWords = context.toLowerCase().split(/\W+/);
  const matches = standardKeywords.filter(keyword => 
    contextWords.includes(keyword.toLowerCase())
  );
  return matches.length / standardKeywords.length;
}

function calculateOverallScore(keywordMatches, requirementsCoverage) {
  const keywordScore = keywordMatches.length > 0 ? 
    Math.min(keywordMatches.length / 3, 1) : 0;
  
  const requirementScore = requirementsCoverage.filter(r => r.covered).length / 
    requirementsCoverage.length;
  
  return (keywordScore * 0.3) + (requirementScore * 0.7);
}

function generateComplianceSummary(results) {
  const standardCount = Object.keys(results).length;
  const compliantCount = Object.values(results).filter(r => r.status === 'Compliant').length;
  const partialCount = Object.values(results).filter(r => r.status === 'Partially Compliant').length;
  
  return {
    totalStandards: standardCount,
    compliant: compliantCount,
    partiallyCompliant: partialCount,
    nonCompliant: standardCount - compliantCount - partialCount,
    overallStatus: compliantCount === standardCount ? 'Fully Compliant' :
                   compliantCount + partialCount > 0 ? 'Partially Compliant' : 'Non-Compliant'
  };
}

function generateComplianceRecommendations(results) {
  const recommendations = [];
  
  Object.entries(results).forEach(([standard, result]) => {
    if (result.status !== 'Compliant') {
      recommendations.push({
        standard,
        priority: result.overallScore < 0.3 ? 'High' : 'Medium',
        action: `Address ${result.gaps.length} requirement gaps for ${result.name}`,
        specificGaps: result.gaps.slice(0, 3)
      });
    }
  });
  
  if (recommendations.length === 0) {
    recommendations.push({
      standard: 'Overall',
      priority: 'Low',
      action: 'Maintain current compliance levels with regular reviews',
      specificGaps: []
    });
  }
  
  return recommendations;
}

const PORT = process.env.PORT || 3008;
app.listen(PORT, () => {
  console.log(`Compliance Checker Service running on port ${PORT}`);
});
const path = require('path')
app.use('/ui', express.static(path.join(__dirname, 'public')))