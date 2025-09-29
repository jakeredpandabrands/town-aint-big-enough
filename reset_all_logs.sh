#!/bin/bash

# Reset All Logs Script
# This script clears all possible log sources to ensure clean testing

echo "🧹 Resetting ALL logs for clean testing..."

# 1. Kill any running Node.js processes to stop server logging
echo "📛 Stopping all Node.js processes..."
pkill -f "node app.js" || true
pkill -f "node" || true
sleep 2

# 2. Clear terminal history and console
echo "🖥️  Clearing terminal..."
clear
printf '\033[2J\033[H'  # Alternative clear method

# 3. Clear any potential log files (in case we add them later)
echo "📁 Clearing any log files..."
rm -f *.log 2>/dev/null || true
rm -f logs/*.log 2>/dev/null || true

# 4. Start fresh server
echo "🚀 Starting fresh server..."
node app.js &
SERVER_PID=$!

# Give server time to start
sleep 2

echo ""
echo "✅ ALL LOGS RESET!"
echo "🌟 Fresh server running with PID: $SERVER_PID"
echo "📊 Test mode: http://localhost:3000/test-mode"
echo ""
echo "🔍 To view ONLY new logs, check the terminal above this message."
echo "🗑️  Previous logs have been completely cleared."
echo ""
echo "💡 IMPORTANT: Refresh all browser tabs to clear client-side console logs!"
echo ""
