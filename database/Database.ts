import { MongoClient, Db, Collection } from "mongodb";

export interface AnalysisRecord {
  _id?: string;
  fileName: string;
  fileType: string;
  analysisType: string;
  content: string;
  analysis: string;
  timestamp: Date;
  metadata?: any;
}

export class Database {
  private client: MongoClient;
  private db: Db;

  constructor() {
    this.client = new MongoClient(process.env.MONGODB_URI!);
  }

  async connect() {
    await this.client.connect();
    this.db = this.client.db("ai_analysis");
  }

  async saveAnalysis(record: AnalysisRecord) {
    const collection: Collection<AnalysisRecord> = this.db.collection("analyses");
    return await collection.insertOne(record);
  }

  async getAnalysisHistory(limit: number = 10) {
    const collection: Collection<AnalysisRecord> = this.db.collection("analyses");
    return await collection.find({}).sort({ timestamp: -1 }).limit(limit).toArray();
  }

  async close() {
    await this.client.close();
  }
}
