/**
 * chatService.js — Chat / Conversational AI Service
 *
 * Handles user messages:
 *   • Detects intent (greeting, code question, general)
 *   • Uses the ML model (when context contains code) for intelligent responses
 *   • Returns structured bot replies
 */

const { predict, tokenizeCode } = require('./modelLoader');

// ─── Intent Patterns ─────────────────────────────────────────────
const GREETING_PATTERNS = [
    /^(hi|hello|hey|greetings|good\s*(morning|afternoon|evening))/i,
    /^(what'?s?\s*up|howdy|yo)/i
];

const HELP_PATTERNS = [
    /^(help|how\s*(do|does|can|to)|what\s*(is|are|does)|explain|tell\s*me)/i,
    /\?$/
];

const CODE_KEYWORDS = [
    'code', 'function', 'algorithm', 'sort', 'search', 'loop', 'class',
    'def', 'return', 'variable', 'array', 'list', 'recursive', 'complexity',
    'bug', 'error', 'optimize', 'refactor', 'snippet'
];


// ─── Response Templates ──────────────────────────────────────────

const GREETINGS = [
    "Hello! 👋 I'm your Neural Code Explainer. Paste any code snippet and I'll analyze it for you!",
    "Hey there! Ready to decode some code? Send me a snippet or ask a question!",
    "Hi! I'm here to help you understand code. You can paste code or ask me anything about programming."
];

const HELP_RESPONSES = [
    "I can help you with:\n• **Analyze code** — paste a snippet and I'll explain what it does\n• **Classify code** — I'll identify the algorithm category\n• **Answer questions** — ask me about sorting, recursion, data structures, etc.",
];

const CODE_CATEGORY_EXPLANATIONS = {
    sorting:              "This code implements a **sorting algorithm** — it arranges elements in a specific order (ascending/descending). Common examples include bubble sort, merge sort, and quicksort.",
    searching:            "This code implements a **searching algorithm** — it finds the position or existence of a target value within a data structure.",
    recursion:            "This code uses **recursion** — a technique where a function calls itself to solve smaller sub-problems until a base case is reached.",
    dynamic_programming:  "This code uses **dynamic programming** — an optimization technique that breaks problems into overlapping sub-problems and stores intermediate results.",
    data_structure:       "This code implements a **data structure** — an organized way of storing and accessing data, such as linked lists, stacks, queues, or trees.",
    graph:                "This code implements a **graph algorithm** — it operates on nodes and edges, commonly for traversal (BFS/DFS), shortest paths, etc.",
    math:                 "This code performs **mathematical computation** — operations like matrix multiplication, GCD, prime checking, etc.",
    string_manipulation:  "This code performs **string manipulation** — operations on text such as reversing, searching for patterns, or checking properties like palindromes.",
};


const fetch = require('node-fetch');

async function handleChat(message, context = null) {
    const GROQ_API_KEY = process.env.GROQ_API_KEY;
    
    if (!GROQ_API_KEY) {
        return { reply: "Groq API key is not configured. Falling back to basic responses.\n\n" + (await handleChatBasic(message, context)).reply };
    }

    const systemPrompt = `You are a Senior AI Code Reviewer and Assistant named "Neural Code Explainer". 
Be professional, helpful, and concise. 
If the user provides code, help them understand it, find bugs, and suggest improvements. 
Always use markdown for code blocks and headers.`;

    const userPrompt = context ? `Context Code:\n\`\`\`python\n${context}\n\`\`\`\n\nUser Message: ${message}` : message;

    try {
        const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${GROQ_API_KEY}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                model: 'llama-3.1-8b-instant',
                messages: [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: userPrompt }
                ],
                temperature: 0.5,
                max_tokens: 1000
            })
        });

        if (!response.ok) throw new Error(`Groq API returned ${response.status}`);

        const data = await response.json();
        return { reply: data.choices?.[0]?.message?.content || 'No response generated.' };
    } catch (error) {
        console.error('[Chat Service Error]', error.message);
        return await handleChatBasic(message, context);
    }
}

async function handleChatBasic(message, context = null) {
    const trimmed = message.trim();
    
    // 1. Check for greetings
    if (GREETING_PATTERNS.some(p => p.test(trimmed))) {
        return { reply: GREETINGS[Math.floor(Math.random() * GREETINGS.length)] };
    }

    // 2. Check for help intent
    if (HELP_PATTERNS.some(p => p.test(trimmed)) && trimmed.length < 60) {
        return { reply: HELP_RESPONSES[0] };
    }

    // 3. If context (code) is attached, run prediction
    if (context && context.trim().length > 10) {
        return await handleCodeQuestionBasic(trimmed, context);
    }

    // 4. Check if the message itself looks like code
    const codeIndicators = ['def ', 'class ', 'function ', 'for ', 'while ', 'if ', 'return ', '{', '=>'];
    const looksLikeCode = codeIndicators.some(ind => trimmed.includes(ind));
    if (looksLikeCode && trimmed.length > 30) {
        return await handleCodeQuestionBasic("What does this code do?", trimmed);
    }

    // 5. Check for code-related keywords in the question
    const hasCodeKeyword = CODE_KEYWORDS.some(kw => trimmed.toLowerCase().includes(kw));
    if (hasCodeKeyword) {
        return {
            reply: `Great question! To give you the best explanation, please paste the code you're referring to into the **Code Editor** panel and click **Analyze**. I'll then break it down for you step by step. 🧠`
        };
    }

    // 6. General fallback
    return {
        reply: "I'm specialized in explaining code! You can:\n• **Paste code** in the editor and click Analyze\n• **Ask me** about algorithms, data structures, or programming concepts\n• Type **help** to see what I can do"
    };
}

async function handleCodeQuestionBasic(question, code) {
    const prediction = await predict(code);
    const category = prediction.label;
    const explanation = CODE_CATEGORY_EXPLANATIONS[category] || "I've analyzed this code snippet.";

    const tokens = tokenizeCode(code);
    const lineCount = code.split('\n').filter(l => l.trim()).length;

    let reply = `## Basic Code Analysis 🔍\n\n`;
    reply += `**Category:** ${category.replace(/_/g, ' ').toUpperCase()}\n`;
    reply += `**Confidence:** ${(prediction.confidence * 100).toFixed(1)}%\n\n`;
    reply += `${explanation}\n\n`;
    reply += `**Quick stats:** ${lineCount} lines of code, ${tokens.length} tokens.\n\n`;

    return { reply, prediction };
}


// ─── Export ──────────────────────────────────────────────────────

module.exports = { handleChat };
