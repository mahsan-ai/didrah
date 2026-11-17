"""Verify original educational data; requires only Python's standard library."""
from pathlib import Path
from hashlib import sha256
import json

base = Path(__file__).resolve().parent
manifest = json.loads((base / 'data/provenance.json').read_text(encoding='utf-8'))
for item in manifest['files']:
    target = (base / item['path']).resolve()
    if not target.is_relative_to(base):
        raise ValueError('Invalid manifest path')
    content = target.read_bytes()
    if len(content) != item['bytes'] or sha256(content).hexdigest() != item['sha256']:
        raise ValueError('Dataset mismatch: ' + item['path'])
print(f"Verified {len(manifest['files'])} official files, byte for byte.")
