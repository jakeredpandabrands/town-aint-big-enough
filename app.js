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
        alignment: 'Neutral',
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
        alignment: 'Neutral',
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
        alignment: 'Neutral',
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
        alignment: 'Neutral',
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
    
    this.gameState = 'ROLE_ASSIGNMENT';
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

  buildActionQueue() {
    const players = this.getPlayers();
    const actionOrder = [
      'protect', 'track', 'investigate', 'revealAlignment',
      'lasso', 'forgeProtection', 'revive',
      'swindle', 'getDrunk', 'bribe', 'chooseSide',
      'selectDeputy', 'selectHenchmen'
    ];

    this.actions = [];
    actionOrder.forEach(actionType => {
      const playersWithAction = players.filter(player => 
        player.nightActions.includes(actionType) && player.isAlive && !player.isDrunk
      );
      playersWithAction.forEach(player => {
        this.actions.push({
          playerName: player.name,
          actionType: actionType,
          completed: false,
          target: null
        });
      });
    });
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

  completeAction(playerName, actionType, target = null) {
    const action = this.actions.find(a => 
      a.playerName === playerName && 
      a.actionType === actionType && 
      !a.completed
    );
    
    if (action) {
      action.completed = true;
      action.target = target;
      return true;
    }
    return false;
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
  res.render('index');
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
      gameState: game.gameState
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
    res.json(game.getPlayers());
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/start/:townCode', (req, res) => {
  try {
    const { townCode } = req.params;
    
    if (!games.has(townCode)) {
      return res.status(404).json({ error: 'Town not found' });
    }

    const game = games.get(townCode);
    const players = game.startGame();
    
    // Broadcast game start to all players in this town
    io.to(townCode).emit('gameStarted', {
      players: players
    });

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
    
    // Broadcast curfew change to all players
    io.to(townCode).emit('curfewToggled', {
      curfew: curfewStatus,
      gameState: game.gameState,
      currentAction: game.getNextAction()
    });

    res.json({ 
      curfew: curfewStatus, 
      gameState: game.gameState,
      message: curfewStatus ? 'Curfew is now ON - Night Phase' : 'Curfew is now OFF - Day Phase'
    });
  } catch (error) {
    res.status(400).json({ error: error.message });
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
      isMayor: player.isMayor
    });
  } catch (error) {
    res.status(500).send(`Error: ${error.message}`);
  }
});

server.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
});

module.exports = app;