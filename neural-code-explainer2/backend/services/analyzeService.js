const fetch = require('node-fetch');
const { predict, tokenizeCode } = require('./modelLoader');

// ─── Complexity Rules ────────────────────────────────────────────
const COMPLEXITY_RULES = [
    { pattern: /for\s.*\s+in\s.*:\s*\n\s*for\s/,     level: 'O(n²)',      desc: 'Nested loops detected' },
    { pattern: /while\s.*:\s*\n\s*(for|while)\s/,     level: 'O(n²)',      desc: 'Nested iteration detected' },
    { pattern: /def\s+\w+\(.*\)[\s\S]*?\1\s*\(/,      level: 'O(2^n)',     desc: 'Possible exponential recursion' },
    { pattern: /(heapq|heappush|heappop)/,             level: 'O(n log n)', desc: 'Heap operations detected' },
    { pattern: /(sort\(|sorted\()/,                    level: 'O(n log n)', desc: 'Built-in sort used' },
    { pattern: /(binary_search|mid\s*=|\/\/\s*2)/,     level: 'O(log n)',   desc: 'Binary division pattern detected' },
    { pattern: /for\s.*\s+in\s/,                       level: 'O(n)',       desc: 'Single loop iteration' },
];

async function analyzeCode(code, language = 'python') {
    const GROQ_API_KEY = process.env.GROQ_API_KEY;

    // 1. Classify (Local Model)
    const prediction = await predict(code);

    // 2. Line-by-line explanation (Local Patterns)
    const explanation = generateLineExplanations(code);

    // 3. Complexity estimation (Local Patterns)
    const complexity = estimateComplexity(code);

    // 4. AI Summary (Groq)
    let summary = buildSummary(prediction, code, complexity);
    if (GROQ_API_KEY) {
        try {
            const aiSummary = await getAISummary(code, prediction.label);
            if (aiSummary) summary = aiSummary;
        } catch (e) {
            console.warn('[analyzeService] AI Summary failed, using local template');
        }
    }

    return {
        summary,
        category:    prediction.label,
        confidence:  prediction.confidence,
        complexity:  complexity.level,
        complexityNote: complexity.desc,
        explanation,
        stats: {
            totalLines:    code.split('\n').length,
            codeLines:     code.split('\n').filter(l => l.trim() && !l.trim().startsWith('#')).length,
            tokenCount:    tokenizeCode(code).length,
            language
        },
        fallback: prediction.fallback || false
    };
}

async function getAISummary(code, category) {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${process.env.GROQ_API_KEY}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            model: 'llama-3.1-8b-instant',
            messages: [
                { role: 'system', content: 'You are a code analyzer. Provide a concise, professional 2-3 sentence summary of what the following code does and its risks.' },
                { role: 'user', content: `Analyze this code (categorized as ${category}):\n${code}` }
            ],
            temperature: 0.3,
            max_tokens: 300
        })
    });
    if (!response.ok) return null;
    const data = await response.json();
    return data.choices?.[0]?.message?.content;
}


// ─── Line Explainer ──────────────────────────────────────────────

function generateLineExplanations(code) {
    const lines = code.split('\n');
    const explanations = [];

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const trimmed = line.trim();

        if (!trimmed || trimmed.startsWith('#')) continue;   // skip blanks & comments

        explanations.push({
            line: i + 1,
            code: line,
            text: explainLine(trimmed)
        });
    }

    return explanations;
}

function explainLine(line) {
    // Pattern-based line explanations
    if (/^def\s+/.test(line))            return 'Function declaration — defines a reusable block of logic';
    if (/^class\s+/.test(line))          return 'Class declaration — blueprint for creating objects';
    if (/^return\s/.test(line))           return 'Return result — sends data back to where the function was called';
    if (/^if\s/.test(line))               return 'Conditional check — branches logic based on a true/false evaluation';
    if (/^elif\s/.test(line))             return 'Else-if check — alternative condition if the first one failed';
    if (/^else\s*:/.test(line))           return 'Default branch — executes when no prior conditions are met';
    if (/^for\s+/.test(line))             return 'For loop — repeats logic for each item in a sequence or collection';
    if (/^while\s/.test(line))            return 'While loop — repeats continuously as long as a condition is met';
    if (/^import\s|^from\s/.test(line))   return 'Module import — brings in external tools or libraries';
    if (/^print\s*\(/.test(line))         return 'Console output — displays information to the user';
    if (/^with\s+/.test(line))            return 'Context manager — ensures resources like files are properly opened/closed';
    if (/^try\s*:/.test(line))            return 'Error handling — marks a block of code to "try" running safely';
    if (/^except\s/.test(line))           return 'Error capture — catches and handles specific problems that occurred';
    
    // Data operations
    if (/=.*\[.*\]/.test(line))           return 'List/Array initialization — creating a collection of items';
    if (/=.*\{.*\}/.test(line))           return 'Dictionary/Map initialization — creating key-value pairs';
    if (/\.append\(/.test(line))          return 'List update — adding a new item to the end of a collection';
    if (/\.pop\(/.test(line))             return 'List update — removing and returning the last item';
    if (/\.sort\(/.test(line))            return 'Sorting operation — reordering elements for easier searching';
    
    // Variable logic
    if (/^\w+\s*=\s*/.test(line))         return 'Variable assignment — storing a value in memory for later use';
    if (/\+=|-=|\*=|\/=/.test(line))      return 'Value update — modifying an existing variable with math';
    
    // Fallback logic
    if (line.includes('(') && line.includes(')')) return 'Method/Function call — executing a specific action or command';
    
    return 'Computation step — executing logic to process data';
}


// ─── Complexity Estimator ────────────────────────────────────────

function estimateComplexity(code) {
    for (const rule of COMPLEXITY_RULES) {
        if (rule.pattern.test(code)) {
            return { level: rule.level, desc: rule.desc };
        }
    }
    return { level: 'O(1)', desc: 'Constant or simple operations' };
}


// ─── Summary Builder ─────────────────────────────────────────────

function buildSummary(prediction, code, complexity) {
    const lineCount = code.split('\n').filter(l => l.trim()).length;
    const category  = prediction.label.replace(/_/g, ' ');

    return (
        `This is a **${category}** code snippet with ${lineCount} lines of meaningful code. ` +
        `The estimated time complexity is **${complexity.level}** (${complexity.desc}). ` +
        `Classification confidence: ${(prediction.confidence * 100).toFixed(1)}%.`
    );
}


// ─── Export ──────────────────────────────────────────────────────

module.exports = { analyzeCode };
