require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const { loadModel } = require('./services/modelLoader');
const errorHandler = require('./middleware/errorHandler');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, '..', 'frontend')));

// Routes
const predictRoute = require('./routes/predict');
const analyzeRoute = require('./routes/analyze');
const chatRoute    = require('./routes/chat');

const apiRouter = express.Router();
apiRouter.use('/predict', predictRoute);
apiRouter.use('/analyze', analyzeRoute);
apiRouter.use('/chat',    chatRoute);

app.use('/api', apiRouter);

// Health Check
app.get('/api/health', (req, res) => {
    const { getModelState } = require('./services/modelLoader');
    const { loaded, meta } = getModelState();
    res.json({
        status: 'UP',
        timestamp: new Date().toISOString(),
        modelLoaded: loaded,
        modelMeta: meta
    });
});

// Root Redirect/Serve
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'frontend', 'index.html'));
});

// Global Error Handler
app.use(errorHandler);

// Initialize Model and Start Server
async function startServer() {
    try {
        console.log('Initializing model...');
        await loadModel();
        console.log('Model loaded successfully.');
    } catch (err) {
        console.warn('Model loading failed, using fallback mode:', err.message);
    }

    app.listen(PORT, () => {
        console.log(`================================================`);
        console.log(`🚀 Neural Code Explainer running at:`);
        console.log(`   http://localhost:${PORT}`);
        console.log(`================================================`);
    });
}

startServer();
