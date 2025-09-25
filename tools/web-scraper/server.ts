const express = require('express');
const axios = require('axios');
const cheerio = require('cheerio');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

app.post('/scrape', async (req, res) => {
  try {
    const { url, selector } = req.body;
    
    const response = await axios.get(url);
    const $ = cheerio.load(response.data);
    
    const data = selector ? $(selector).text() : $('body').text();
    
    res.json({
      success: true,
      url,
      data: data.substring(0, 2000), // Limit response size
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.listen(3003, () => {
  console.log('Web Scraper Service running on port 3003');
});
