import sys
import os
import json
import numpy as np
import tensorflow as tf
import pickle

os.environ['TF_CPP_MIN_LOG_LEVEL'] = '3'

MODEL_DIR = os.path.join(os.path.dirname(__file__), "saved_model")
MODEL_PATH = os.path.join(MODEL_DIR, "code_classifier.keras")
META_PATH = os.path.join(MODEL_DIR, "model_meta.json")

def main():
    if len(sys.argv) < 2:
        sys.exit(1)

    file_path = sys.argv[1]
    with open(file_path, 'r', encoding='utf-8') as f:
        code = f.read()

    if not os.path.exists(MODEL_PATH) or not os.path.exists(META_PATH):
        sys.exit(1)

    # Load model and meta
    model = tf.keras.models.load_model(MODEL_PATH)
    with open(META_PATH, 'r') as f:
        meta = json.load(f)

    # Simple Tokenizer (must match modelLoader.js / tokenizer.py)
    cleaned = code.replace('#', '').replace('\n', ' ').strip().lower()
    tokens = cleaned.split()[:meta['max_sequence_length']]
    
    # Simple hash-based encoding (matching modelLoader.js)
    encoded = []
    for t in tokens:
        h = 0
        for char in t:
            h = ((h << 5) - h + ord(char)) & 0x7fffffff
        encoded.append((h % meta['vocab_size']) or 1)
    
    # Pad
    encoded = encoded + [0] * (meta['max_sequence_length'] - len(encoded))
    
    # Predict
    input_data = np.array([encoded])
    prediction = model.predict(input_data, verbose=0)
    max_idx = np.argmax(prediction[0])
    
    # Label Map
    label_map = {int(v): k for k, v in meta['labels'].items()}
    label = label_map.get(max_idx, "unknown")
    
    result = {
        "label": label,
        "confidence": float(prediction[0][max_idx]),
        "fallback": False
    }
    
    print(f"__JSON_RESULT__={json.dumps(result)}")

if __name__ == "__main__":
    main()
