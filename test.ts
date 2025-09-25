import axios from "axios";
import FormData from "form-data";
import fs from "fs";

async function testAnalysis() {
  try {
    const form = new FormData();
    form.append("document", fs.createReadStream("./test-document.pdf"));
    form.append("analysisType", "compliance");
    form.append("standards", JSON.stringify(["ISO 9001", "GDPR", "SOX"]));

    const response = await axios.post("http://localhost:3001/analyze", form, {
      headers: form.getHeaders(),
    });

    console.log("Analysis Result:");
    console.log(response.data);
  } catch (error) {
    console.error("Test failed:", error.response?.data || error.message);
  }
}

testAnalysis();
