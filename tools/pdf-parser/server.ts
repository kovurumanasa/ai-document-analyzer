const express = require('express');
const multer = require('multer');
const pdfParse = require('pdf-parse');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json());

const upload = multer({ dest: 'temp/' });

app.post('/parse', upload.single('file'), async (req, res) => {
  try {
    let filePath = req.body.path;
    
    // If no path provided, use uploaded file
    if (!filePath && req.file) {
      filePath = req.file.path;
    }
    
    if (!filePath) {
      return res.status(400).json({ error: 'No file provided' });
    }

    const dataBuffer = fs.readFileSync(filePath);
    const data = await pdfParse(dataBuffer);
    
    res.json({
      success: true,
      text: data.text,
      pages: data.numpages,
      info: data.info,
      metadata: {
        wordCount: data.text.split(/\s+/).length,
        charCount: data.text.length
      }
    });
  } catch (error) {
    console.error('PDF Parse Error:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

// Batch parse multiple files
app.post('/parse-batch', async (req, res) => {
  try {
    const { files } = req.body;
    
    if (!files || !Array.isArray(files)) {
      return res.status(400).json({ error: 'Files array required' });
    }

    const results = await Promise.all(
      files.map(async (filePath) => {
        try {
          const dataBuffer = fs.readFileSync(filePath);
          const data = await pdfParse(dataBuffer);
          return {
            file: path.basename(filePath),
            success: true,
            text: data.text,
            pages: data.numpages,
            wordCount: data.text.split(/\s+/).length
          };
        } catch (error) {
          return {
            file: path.basename(filePath),
            success: false,
            error: error.message
          };
        }
      })
    );

    res.json({
      success: true,
      results,
      totalFiles: files.length,
      successCount: results.filter(r => r.success).length
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

const PORT = process.env.PORT || 3002;
app.listen(PORT, () => {
  console.log(`PDF Parser Service running on port ${PORT}`);
});


// Serve static UI files
app.use('/ui', express.static(path.join(__dirname, 'public')));

// Add endpoint for UI file processing
app.post('/parse-files', upload.array('files'), async (req, res) => {
  try {
    const results = await Promise.all(
      req.files.map(async (file) => {
        try {
          const dataBuffer = fs.readFileSync(file.path);
          const data = await pdfParse(dataBuffer);
          return {
            file: file.originalname,
            success: true,
            text: data.text,
            pages: data.numpages,
            wordCount: data.text.split(/\s+/).length
          };
        } catch (error) {
          return {
            file: file.originalname,
            success: false,
            error: error.message
          };
        }
      })
    );

    res.json({
      success: true,
      results,
      totalFiles: req.files.length,
      successCount: results.filter(r => r.success).length
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});


// Example placeholder to show file info in UI
function displayFilesAndInput(files, input) {
  const fileList = document.getElementById('fileList')
  fileList.innerHTML = files.map(f => `<li>${f.name} (${f.size} bytes)</li>`).join('')
  document.getElementById('userQuery').textContent = input
}


