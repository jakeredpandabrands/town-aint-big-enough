const express = require('express');
const bodyParser = require('body-parser');
const path = require('path');
const http = require('http');
const { Server } = require('socket.io');
require('dotenv').config();

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;

// In-memory game state (perfect for 10-user proof of concept)
const games = new Map(); // townCode -> game object
const playerConnections = new Map(); // socketId -> player info

// Game state management
class GameState {
  constructor(townCode) {
    this.townCode = townCode;
    this.players = new Map(); // playerName -> player object
    this.gameState = 'LOBBY'; // LOBBY, ROLE_ASSIGNMENT, DAY_PHASE, NIGHT_PHASE, VOTING, GAME_END
    this.curfew = false;
    this.mayor = null;
    this.actions = []; // queue of actions during night phase
    this.currentActionIndex = 0;
    this.actionHistory = []; // Store all completed actions for future interpreter
    this.roles = this.initializeRoles();
    this.winCondition = null;
  }

  initializeRoles() {
    return {
      'Sheriff': {
        alignment: 'Good',
        bio: "This is your town. Crime is on the rise and you're getting sick of that shit. It's time to shut it down. Take down your most wanted outlaw and bring peace and civility back to this town.",
        abilities: 'As sheriff, you are allowed one deputy to help you enforce the law. Each day you select another player as your deputy. Try to pick one of the good guys, because you\'ll be hunting the outlaws together.',
        nightActions: ['selectDeputy']
      },
      'Most Wanted': {
        alignment: 'Bad',
        bio: "That pesky sheriff won't get off your back, but this town is so full of opportunity you just can't help but stick around. The riches are yours for the taking, and gold has the power to make this town yours.",
        abilities: 'Every good outlaw needs some henchmen. Each day you select 2 other players as henchmen. Try to pick one of the bad guys so you don\'t find yourself mingling with a rat.',
        nightActions: ['selectHenchmen']
      },
      'Snake Oil Salesman': {
        alignment: 'Bad',
        bio: 'This town is full of suckers, and suckers make for great customers. What you are doing is perfectly legal though, of course...as long as you have the right friends in town...',
        abilities: 'Each day pick someone to swindle. If they have something of value, it\'ll be all yours.',
        nightActions: ['swindle']
      },
      'Barber': {
        alignment: 'Good',
        bio: 'Cutting hair is a simple gig, but you wouldn\'t believe the stories you hear in the shop...',
        abilities: 'Each day you learn how many deputies and how many henchmen were in town that day.',
        nightActions: ['investigate']
      },
      'Barkeep': {
        alignment: 'Bad',
        bio: 'It\'s always quite rowdy in this particular bar. Things can get interesting very quickly here.',
        abilities: 'The sheriff refuses to drink, and the town\'s most wanted wouldn\'t dare show their face at your bar...but the rest of the town are regulars and have a weakness for your moonshine if you choose to share it. Get one player drunk each night so they don\'t have any abilities the next day.',
        nightActions: ['getDrunk']
      },
      'Gold Miner': {
        alignment: 'Good',
        bio: 'You\'ve struck gold in these hills and you\'re not about to let anyone take it from you. The sheriff keeps the peace, so you\'re on their side.',
        abilities: 'You can protect one player each night from being robbed or swindled.',
        nightActions: ['protect']
      },
      'Gambler': {
        alignment: 'Bad',
        bio: 'Lady luck is your only friend in this town. You don\'t care about law or outlaw, just whoever pays the best.',
        abilities: 'You can choose to side with either the law or the outlaws each night. Your vote counts double in the final showdown.',
        nightActions: ['chooseSide']
      },
      'Schoolteacher': {
        alignment: 'Good',
        bio: 'You\'re here to educate the children and bring civility to this wild frontier town.',
        abilities: 'You can reveal one player\'s true alignment to everyone during the day phase.',
        nightActions: ['revealAlignment']
      },
      'Rancher': {
        alignment: 'Good',
        bio: 'Your cattle ranch brings prosperity to the town. You want law and order to protect your investment.',
        abilities: 'You can lasso one player each night, preventing them from taking any actions.',
        nightActions: ['lasso']
      },
      'Banker': {
        alignment: 'Good',
        bio: 'Money talks in this town, and you speak its language fluently. You\'ll side with whoever protects your vault.',
        abilities: 'You can bribe one player each night to reveal their role to you.',
        nightActions: ['bribe']
      },
      'Blacksmith': {
        alignment: 'Good',
        bio: 'You forge the tools that keep this town running. Law and order means steady business.',
        abilities: 'You can create protective gear for one player each night, making them immune to one attack.',
        nightActions: ['forgeProtection']
      },
      'Doctor': {
        alignment: 'Good',
        bio: 'You heal the sick and wounded, regardless of their past. Everyone deserves medical care.',
        abilities: 'You can revive one player who was eliminated during the night.',
        nightActions: ['revive']
      },
      'Tracker': {
        alignment: 'Good',
        bio: 'You know every trail and hiding spot in these parts. The sheriff relies on your tracking skills.',
        abilities: 'You can follow one player each night to see who they visit and what they do.',
        nightActions: ['track']
      }
    };
  }

  addPlayer(playerName, isMayor = false) {
    if (this.players.has(playerName)) {
      throw new Error('Player name already exists in this town');
    }
    
    const player = {
      name: playerName,
      role: null,
      alignment: null,
      bio: null,
      abilities: null,
      nightActions: [],
      isMayor: isMayor,
      isAlive: true,
      isDrunk: false
    };

    this.players.set(playerName, player);
    if (isMayor) {
      this.mayor = playerName;
    }
    return player;
  }

  getPlayers() {
    return Array.from(this.players.values());
  }

  startGame() {
    console.log(`Starting game with ${this.players.size} players`);
    if (this.players.size < 5 || this.players.size > 10) {
      throw new Error('Game requires between 5 and 10 players');
    }

    // Randomly assign roles
    const playerNames = Array.from(this.players.keys());
    const shuffledPlayers = playerNames.sort(() => Math.random() - 0.5);
    
    // Assign Sheriff and Most Wanted first
    const sheriff = shuffledPlayers[0];
    const mostWanted = shuffledPlayers[1];
    
    this.assignRole(sheriff, 'Sheriff');
    this.assignRole(mostWanted, 'Most Wanted');
    
    // Assign remaining roles
    const remainingRoles = Object.keys(this.roles).filter(role => 
      role !== 'Sheriff' && role !== 'Most Wanted'
    ).sort(() => Math.random() - 0.5);
    
    let roleIndex = 0;
    for (let i = 2; i < shuffledPlayers.length; i++) {
      if (roleIndex < remainingRoles.length) {
        this.assignRole(shuffledPlayers[i], remainingRoles[roleIndex]);
        roleIndex++;
      }
    }
    
    // Roles are revealed in the UI, then we immediately enter DAY phase
    this.gameState = 'DAY_PHASE';
    
    // Build the role-based action flow for this game
    this.buildRoleBasedActionFlow();
    
    return this.getPlayers();
  }

  assignRole(playerName, roleName) {
    const player = this.players.get(playerName);
    const role = this.roles[roleName];
    
    player.role = roleName;
    player.alignment = role.alignment;
    player.bio = role.bio;
    player.abilities = role.abilities;
    player.nightActions = role.nightActions || [];
  }

  toggleCurfew() {
    if (!this.mayor) {
      throw new Error('Only the mayor can toggle curfew');
    }
    
    this.curfew = !this.curfew;
    
    if (this.curfew) {
      this.gameState = 'NIGHT_PHASE';
      this.actions = [];
      this.currentActionIndex = 0;
      this.buildActionQueue();
    } else {
      this.gameState = 'DAY_PHASE';
      // Reset drunk status for new day
      this.players.forEach(player => player.isDrunk = false);
    }
    
    return this.curfew;
  }

  buildRoleBasedActionFlow() {
    const players = this.getPlayers();
    const actions = [];

    console.log(`Building action flow for ${this.townCode} with ${players.length} players`);

    // 1. MAYOR always acts FIRST (start curfew)
    const mayor = players.find(p => p.isMayor);
    if (mayor) {
      actions.push({
        playerName: mayor.name,
        actionType: 'startCurfew',
        prompt: 'Ready to start the night phase?',
        options: ['startCurfew'],
        completed: false,
        target: null
      });
    }

    // 2. SHERIFF acts second (choose deputy)
    const sheriff = players.find(p => p.role === 'Sheriff');
    if (sheriff) {
      actions.push({
        playerName: sheriff.name,
        actionType: 'selectDeputy',
        prompt: 'Choose your deputy from the townsfolk',
        options: 'target-selection',
        completed: false,
        target: null
      });
    }

    // 3. BARKEEP acts third (if present)
    const barkeep = players.find(p => p.role === 'Barkeep');
    if (barkeep) {
      actions.push({
        playerName: barkeep.name,
        actionType: 'getDrunk',
        prompt: 'Choose someone to get drunk',
        options: 'target-selection',
        completed: false,
        target: null
      });
    }

    // 4. BANKER acts fourth (if present)
    const banker = players.find(p => p.role === 'Banker');
    if (banker) {
      actions.push({
        playerName: banker.name,
        actionType: 'sipOrSpit',
        prompt: 'What do you do?',
        options: ['sipWhiskey', 'spitInBucket'],
        completed: false,
        target: null
      });
    }

    // 5. ALL OTHER PLAYERS in ALPHABETICAL ORDER (no ambiguity)
    const otherPlayers = players
      .filter(p => 
        !p.isMayor && 
        p.role !== 'Sheriff' && 
        p.role !== 'Barkeep' && 
        p.role !== 'Banker' && 
        p.isAlive
      )
      .sort((a, b) => a.name.localeCompare(b.name)); // ALPHABETICAL ORDER

    otherPlayers.forEach(player => {
      actions.push({
        playerName: player.name,
        actionType: 'sipOrSpit',
        prompt: 'What do you do?',
        options: ['sipWhiskey', 'spitInBucket'],
        completed: false,
        target: null
      });
    });

    this.actions = actions;
    this.currentActionIndex = 0;

    // Log the complete action sequence for debugging
    console.log(`Action Flow Built for ${this.townCode}:`);
    actions.forEach((action, index) => {
      const roleInfo = action.playerName === mayor?.name ? ' (Mayor)' : 
                      action.playerName === sheriff?.name ? ' (Sheriff)' : 
                      action.playerName === barkeep?.name ? ' (Barkeep)' :
                      action.playerName === banker?.name ? ' (Banker)' : '';
      console.log(`${index + 1}. ${action.playerName}${roleInfo} → ${action.actionType}`);
    });

    return this.actions;
  }

  // Legacy method kept for compatibility - now calls new system
  buildActionQueue() {
    return this.buildRoleBasedActionFlow();
  }

  getNextAction() {
    while (this.currentActionIndex < this.actions.length) {
      const action = this.actions[this.currentActionIndex];
      if (!action.completed) {
        return action;
      }
      this.currentActionIndex++;
    }
    return null; // All actions completed
  }

  getCurrentActionForPlayer(playerName) {
    // Get the current action if it's for this specific player
    const currentAction = this.getNextAction();
    if (currentAction && currentAction.playerName === playerName) {
      return currentAction;
    }
    return null; // Not this player's turn
  }

  completeAction(playerName, actionType, target = null) {
    // Find the current action (should be at currentActionIndex)
    if (this.currentActionIndex >= this.actions.length) {
      return false; // No more actions
    }
    
    const currentAction = this.actions[this.currentActionIndex];
    
    // Verify this is the correct player's turn
    if (currentAction.playerName !== playerName || currentAction.actionType !== actionType) {
      console.log(`Action mismatch: Expected ${currentAction.playerName}-${currentAction.actionType}, got ${playerName}-${actionType}`);
      return false;
    }
    
    // Complete the action
    currentAction.completed = true;
    currentAction.target = target;
    
    // Store in action history for future interpreter
    this.actionHistory.push({
      playerName,
      actionType,
      target,
      timestamp: new Date().toISOString(),
      gameState: this.gameState,
      curfew: this.curfew
    });
    
    // Advance to next action
    this.currentActionIndex++;
    
    return true;
  }

  checkWinCondition() {
    const players = this.getPlayers().filter(p => p.isAlive);
    const goodGuys = players.filter(p => p.alignment === 'Good').length;
    const badGuys = players.filter(p => p.alignment === 'Bad').length;
    const neutrals = players.filter(p => p.alignment === 'Neutral').length;
    
    // Sheriff eliminated - Bad guys win
    const sheriff = players.find(p => p.role === 'Sheriff');
    if (!sheriff) {
      this.winCondition = 'Bad Guys Win - Sheriff Eliminated';
      this.gameState = 'GAME_END';
      return this.winCondition;
    }
    
    // Most Wanted eliminated - Good guys win
    const mostWanted = players.find(p => p.role === 'Most Wanted');
    if (!mostWanted) {
      this.winCondition = 'Good Guys Win - Most Wanted Eliminated';
      this.gameState = 'GAME_END';
      return this.winCondition;
    }
    
    // No more bad guys - Good guys win
    if (badGuys === 0) {
      this.winCondition = 'Good Guys Win - All Outlaws Eliminated';
      this.gameState = 'GAME_END';
      return this.winCondition;
    }
    
    return null;
  }
}

// Middleware
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.json()); // Add JSON body parser for API endpoints
app.use(express.static(path.join(__dirname, 'public')));
app.set('view engine', 'ejs');

// Socket.io connection handling
io.on('connection', (socket) => {
  console.log('Player connected:', socket.id);

  socket.on('joinGame', (data) => {
    const { townCode, playerName } = data;
    
    try {
      if (!games.has(townCode)) {
        socket.emit('error', { message: 'Town not found' });
        return;
      }

      const game = games.get(townCode);
      const player = game.players.get(playerName);
      
      if (!player) {
        socket.emit('error', { message: 'Player not found in this town' });
        return;
      }

      // Store connection info
      playerConnections.set(socket.id, { townCode, playerName });
      socket.join(townCode);

      // Send current game state
      socket.emit('gameState', {
        gameState: game.gameState,
        curfew: game.curfew,
        players: game.getPlayers(),
        currentAction: game.getNextAction()
      });

      console.log(`${playerName} joined ${townCode}`);
    } catch (error) {
      socket.emit('error', { message: error.message });
    }
  });

  socket.on('disconnect', () => {
    const connection = playerConnections.get(socket.id);
    if (connection) {
      console.log(`${connection.playerName} disconnected from ${connection.townCode}`);
      playerConnections.delete(socket.id);
    }
  });
});

// Routes
app.get('/', (req, res) => {
  // Provide roles for Rules/Roles tabs on the landing page
  const rolesForIndex = new GameState('INDEX').roles;
  res.render('index', { allRoles: rolesForIndex });
});

app.get('/start-game', (req, res) => {
  res.render('start-game');
});

app.post('/start-new-game', (req, res) => {
  try {
  const { townName, playerName } = req.body;
    
    if (!townName || !playerName) {
      return res.send('Town name and player name are required');
    }

    // Create unique town code
    let townCode = townName.replace(/\s+/g, '').toUpperCase();
  let suffix = 1;

    while (games.has(townCode)) {
      townCode = `${townName.replace(/\s+/g, '').toUpperCase()}${suffix}`;
    suffix++;
  }

    // Create new game
    const game = new GameState(townCode);
    game.addPlayer(playerName, true); // First player is mayor
    games.set(townCode, game);

  res.redirect(`/waiting/${townCode}?host=true&playerName=${playerName}`);
  } catch (error) {
    res.send(`Error: ${error.message}`);
  }
});

app.get('/join-town', (req, res) => {
  res.render('join');
});

app.post('/join', (req, res) => {
  try {
  const { townCode, playerName } = req.body;

    if (!townCode || !playerName) {
      return res.send('Town code and player name are required');
    }

    if (!games.has(townCode)) {
      return res.send('Town not found. Please check the town code.');
    }

    const game = games.get(townCode);
    game.addPlayer(playerName);
    
    // Broadcast to all players in this town
    io.to(townCode).emit('playerJoined', {
      players: game.getPlayers()
    });

  res.redirect(`/waiting/${townCode}?playerName=${playerName}`);
  } catch (error) {
    res.send(`Error: ${error.message}`);
  }
});

app.get('/waiting/:townCode', (req, res) => {
  try {
  const { townCode } = req.params;
    const { playerName, host } = req.query;
    
    if (!games.has(townCode)) {
      return res.send('Town not found');
    }

    const game = games.get(townCode);
    const player = game.players.get(playerName);
    
    if (!player) {
      return res.send('Player not found in this town');
    }

    const isHost = host === 'true' || player.isMayor;
    const message = game.players.size < 5 ? 'Waiting for more players to join (minimum 5).' : '';
    
    res.render('waiting', { 
      players: game.getPlayers(), 
      townCode, 
      message, 
      isHost, 
      playerName,
      gameState: game.gameState,
      allRoles: game.roles
    });
  } catch (error) {
    res.send(`Error: ${error.message}`);
  }
});

app.get('/api/players/:townCode', (req, res) => {
  try {
  const { townCode } = req.params;
    
    if (!games.has(townCode)) {
      return res.status(404).json({ error: 'Town not found' });
    }

    const game = games.get(townCode);
    res.json({
      players: game.getPlayers(),
      gameState: game.gameState,
      curfew: game.curfew
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/start/:townCode', (req, res) => {
  try {
  const { townCode } = req.params;
  console.log(`Starting game for town: ${townCode}`);
    
    if (!games.has(townCode)) {
      return res.status(404).json({ error: 'Town not found' });
    }

    const game = games.get(townCode);
    const players = game.startGame();
    
    // Game started successfully - no need to broadcast since players will see changes on next page refresh
    console.log('Game started successfully - players will see changes when they refresh');

    res.json({ message: 'Game started', players: players });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post('/toggle-curfew/:townCode', (req, res) => {
  try {
    const { townCode } = req.params;
    const { playerName } = req.body;
    
    if (!games.has(townCode)) {
      return res.status(404).json({ error: 'Town not found' });
    }

    const game = games.get(townCode);
    const curfewStatus = game.toggleCurfew();
    
    // Get the first action and notify that player
    const firstAction = game.getNextAction();
    
    // Polling will handle UI updates automatically
    
    // Log the first action
    if (firstAction) {
      console.log(`First night action: ${firstAction.playerName} - ${firstAction.actionType}`);
    }

    res.json({ 
      curfew: curfewStatus, 
      gameState: game.gameState,
      message: curfewStatus ? 'Curfew is now ON - Night Phase' : 'Curfew is now OFF - Day Phase'
    });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post('/submit-action/:townCode', (req, res) => {
  try {
    const { townCode } = req.params;
    const { playerName, actionType, target } = req.body;
    
    if (!games.has(townCode)) {
      return res.status(404).json({ error: 'Town not found' });
    }

    const game = games.get(townCode);
    
    // Handle special actions
    if (actionType === 'startCurfew') {
      // Mayor is starting curfew - toggle it on
      game.toggleCurfew();
      console.log(`${playerName} started curfew - night phase beginning`);
    }
    
    // Complete the current action
    const success = game.completeAction(playerName, actionType, target);
    
    if (!success) {
      return res.status(400).json({ error: 'Invalid action or not your turn' });
    }

    console.log(`${playerName} completed ${actionType} action on ${target || 'no target'}`);

    // Get next action
    const nextAction = game.getNextAction();
    
    if (nextAction) {
      console.log(`Next action: ${nextAction.playerName} - ${nextAction.actionType}`);
    } else {
      // All actions completed, end curfew automatically
      game.gameState = 'DAY_PHASE';
      game.curfew = false;
      game.currentActionIndex = 0;
      
      console.log('All night actions completed, returning to day phase');
      // Polling will handle UI updates automatically
    }

    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Polling endpoint for game status - returns current state for a player
app.get('/game-status/:townCode/:playerName', (req, res) => {
  try {
    const { townCode, playerName } = req.params;
    
    if (!games.has(townCode)) {
      return res.status(404).json({ error: 'Town not found' });
    }

    const game = games.get(townCode);
    const player = game.players.get(playerName);
    
    if (!player) {
      return res.status(404).json({ error: 'Player not found' });
    }

    // Get current action for this player if any
    const currentAction = game.getCurrentActionForPlayer(playerName);
    
    res.json({
      gameState: game.gameState,
      curfew: game.curfew,
      isMyTurn: currentAction !== null,
      currentAction: currentAction,
      player: player,
      allPlayers: Array.from(game.players.values())
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/game-started/:townCode/:playerName', (req, res) => {
  try {
    const { townCode, playerName } = req.params;
    
    if (!games.has(townCode)) {
      return res.status(404).send('Town not found');
    }

    const game = games.get(townCode);
    const player = game.players.get(playerName);
    
    if (!player) {
      return res.status(404).send('Player not found');
    }

    res.render('game-started', { 
      player, 
      townCode, 
      playerName: playerName,
      gameState: game.gameState,
      curfew: game.curfew,
      isMayor: player.isMayor,
      allRoles: game.roles
    });
  } catch (error) {
    res.status(500).send(`Error: ${error.message}`);
  }
});

// Test mode route - creates a game with 7 players already joined
app.get('/test-mode', (req, res) => {
  try {
    const testTownCode = 'TEST';
    const testPlayers = ['Jake', 'Alice', 'Bob', 'Carol', 'Dave', 'Eve', 'Frank'];
    
    // Create test game if it doesn't exist
    if (!games.has(testTownCode)) {
      const game = new GameState(testTownCode);
      
      // Add all test players (first one is mayor)
      testPlayers.forEach((playerName, index) => {
        game.addPlayer(playerName, index === 0); // Jake is mayor
      });
      
      games.set(testTownCode, game);
      console.log(`Test game created with ${testPlayers.length} players`);
    }
    
    // Create HTML that opens all player views in new tabs
    const html = `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Test Mode - ${testTownCode}</title>
    <style>
        body { 
            font-family: Arial, sans-serif; 
            background: #2c1810; 
            color: #f5deb3; 
            padding: 20px; 
            text-align: center;
        }
        .test-button { 
            background: #8b4513; 
            color: white; 
            padding: 15px 30px; 
            margin: 10px; 
            border: none; 
            border-radius: 8px; 
            cursor: pointer; 
            font-size: 16px;
            text-decoration: none;
            display: inline-block;
        }
        .test-button:hover { background: #a0522d; }
        .info { 
            background: rgba(31, 31, 31, 0.8); 
            padding: 20px; 
            margin: 20px 0; 
            border-radius: 8px; 
            border: 1px solid #a0522d;
        }
        .auto-open { margin: 20px 0; }
    </style>
</head>
<body>
    <h1>🧪 Test Mode - ${testTownCode}</h1>
    
    <div class="info">
        <h3>Test Game Setup</h3>
        <p><strong>Town Code:</strong> ${testTownCode}</p>
        <p><strong>Players:</strong> ${testPlayers.join(', ')}</p>
        <p><strong>Mayor:</strong> ${testPlayers[0]} (Jake)</p>
        <p><strong>Status:</strong> Ready to start game</p>
    </div>

    <div class="auto-open">
        <button onclick="openAllPlayerViews()" class="test-button">🚀 Open All Player Views</button>
        <button onclick="openMayorView()" class="test-button">👑 Open Mayor View Only</button>
        <button onclick="resetTestGame()" class="test-button">🔄 Reset Test Game</button>
    </div>

    <div class="info">
        <h3>Individual Player Views</h3>
        ${testPlayers.map((player, index) => `
            <a href="/waiting/${testTownCode}?playerName=${player}&host=${index === 0 ? 'true' : 'false'}" 
               target="_blank" class="test-button">
                ${index === 0 ? '👑' : '🤠'} ${player} ${index === 0 ? '(Mayor)' : ''}
            </a>
        `).join('')}
    </div>

    <div class="info">
        <h3>Game Started Views</h3>
        <p><em>Use these after starting the game to see each player's role</em></p>
        ${testPlayers.map((player, index) => `
            <a href="/game-started/${testTownCode}/${player}" 
               target="_blank" class="test-button">
                🎭 ${player}'s Role View
            </a>
        `).join('')}
    </div>

    <script>
        function openAllPlayerViews() {
            ${testPlayers.map((player, index) => `
                window.open('/waiting/${testTownCode}?playerName=${player}&host=${index === 0 ? 'true' : 'false'}', '_blank');
            `).join('')}
        }
        
        function openMayorView() {
            window.open('/waiting/${testTownCode}?playerName=${testPlayers[0]}&host=true', '_blank');
        }
        
        function resetTestGame() {
            if (confirm('Reset the test game? This will remove all current players and roles.')) {
                fetch('/test-reset', { method: 'POST' })
                .then(() => {
                    alert('Test game reset! Refresh this page to see the new setup.');
                    location.reload();
                })
                .catch(err => alert('Error resetting game: ' + err));
            }
        }
    </script>
</body>
</html>`;
    
    res.send(html);
  } catch (error) {
    res.status(500).send(`Test mode error: ${error.message}`);
  }
});

// Reset test game route
app.post('/test-reset', (req, res) => {
  try {
    const testTownCode = 'TEST';
    if (games.has(testTownCode)) {
      games.delete(testTownCode);
      console.log('Test game reset');
    }
    res.json({ message: 'Test game reset successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

server.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
  console.log(`Test mode available at: http://localhost:${PORT}/test-mode`);
});

module.exports = app;