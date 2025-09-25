import express from "express";
import multer from "multer";
import path from "path";
import { DocumentParser } from "./parsers/DocumentParser";
import { Database } from "./database/Database";
import { AnalysisAgent } from "./agents/AnalysisAgent";
import cors from 'cors'


const app = express();
app.use(express.json());
app.use(cors({
  origin: 'http://localhost:3000', // Next.js default port
  credentials: true
}))

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: "uploads/",
  filename: (req, file, cb) => {
    cb(null, Date.now() + "-" + file.originalname);
  },
});
const upload = multer({ storage });

const analysisAgent = new AnalysisAgent();
const database = new Database();

// Initialize database
database.connect().catch(console.error);

// Upload and analyze document
app.post("/analyze", upload.single("document"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" });
    }

    const { analysisType = "summary", standards } = req.body;
    const filePath = req.file.path;
    const fileType = path.extname(req.file.originalname).slice(1);

    // Parse document
    const content = await DocumentParser.parseDocument(filePath, fileType);
    
    // Analyze document
    const context = standards ? { standards: JSON.parse(standards) } : undefined;
    const analysis = await analysisAgent.analyzeDocument(content, analysisType, context);

    // Save to database
    await database.saveAnalysis({
      fileName: req.file.originalname,
      fileType,
      analysisType,
      content: content.substring(0, 1000), // Store first 1000 chars
      analysis,
      timestamp: new Date(),
      metadata: { fileSize: req.file.size },
    });

    res.json({
      success: true,
      fileName: req.file.originalname,
      analysisType,
      analysis,
    });
  } catch (error) {
    console.error("Analysis error:", error);
    res.status(500).json({ error: error.message });
  }
});

// Get analysis history
app.get("/history", async (req, res) => {
  try {
    const history = await database.getAnalysisHistory(20);
    res.json(history);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Compare two documents
app.post("/compare", upload.array("documents", 2), async (req, res) => {
  try {
    if (!req.files || req.files.length !== 2) {
      return res.status(400).json({ error: "Please upload exactly 2 documents" });
    }

    const files = req.files as Express.Multer.File[];
    const doc1Content = await DocumentParser.parseDocument(
      files[0].path,
      path.extname(files[0].originalname).slice(1)
    );
    const doc2Content = await DocumentParser.parseDocument(
      files[1].path,
      path.extname(files[1].originalname).slice(1)
    );

    const comparison = await analysisAgent.compareDocuments(doc1Content, doc2Content);

    res.json({
      success: true,
      document1: files[0].originalname,
      document2: files[1].originalname,
      comparison,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`AI Agent Analysis Server running on port ${PORT}`);
});
