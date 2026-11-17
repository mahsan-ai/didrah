"""Extract text from a text-bearing PDF read from stdin. Scanned PDFs yield nothing."""
import sys, io
try:
    from pypdf import PdfReader
except ImportError:
    sys.stderr.write("pypdf not installed\n"); sys.exit(2)
data = sys.stdin.buffer.read()
reader = PdfReader(io.BytesIO(data))
sys.stdout.write("\n".join((p.extract_text() or "") for p in reader.pages))
