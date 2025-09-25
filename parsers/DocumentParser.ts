import fs from "fs";
import pdfParse from "pdf-parse";
import * as xlsx from "xlsx";

export class DocumentParser {
  static async parsePDF(filePath: string): Promise<string> {
    const dataBuffer = fs.readFileSync(filePath);
    const data = await pdfParse(dataBuffer);
    return data.text;
  }

  static async parseExcel(filePath: string): Promise<string> {
    const workbook = xlsx.readFile(filePath);
    const sheetNames = workbook.SheetNames;
    let content = "";
    
    sheetNames.forEach((sheetName) => {
      const sheet = workbook.Sheets[sheetName];
      content += `\n--- Sheet: ${sheetName} ---\n`;
      content += xlsx.utils.sheet_to_txt(sheet);
    });
    
    return content;
  }

  static async parseText(filePath: string): Promise<string> {
    return fs.readFileSync(filePath, "utf8");
  }

  static async parseDocument(filePath: string, fileType: string): Promise<string> {
    switch (fileType.toLowerCase()) {
      case "pdf":
        return this.parsePDF(filePath);
      case "xlsx":
      case "xls":
        return this.parseExcel(filePath);
      case "txt":
        return this.parseText(filePath);
      default:
        throw new Error(`Unsupported file type: ${fileType}`);
    }
  }
}
