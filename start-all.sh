#!/bin/bash

echo "Starting AI Agent OS..."

# Start PDF Parser
cd tools/pdf-parser && node server.ts &
PDF_PID=$!

# Start Document Analyzer  
cd ../document-analyzer && node server.ts &
ANALYZER_PID=$!

# Start Compliance Checker
cd ../compliance-checker && node server.ts &
COMPLIANCE_PID=$!


echo "All services started!"
echo "PDF Parser: http://localhost:3002/ui"
echo "Document Analyzer: http://localhost:3007/ui" 
echo "Compliance Checker: http://localhost:3008/ui"
echo "Web Scraper: http://localhost:3009/ui"

# Wait for user input to stop all services
read -p "Press Enter to stop all services..."

kill $PDF_PID $ANALYZER_PID $COMPLIANCE_PID $UI_PID
echo "All services stopped."
