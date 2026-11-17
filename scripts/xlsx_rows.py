"""Read an .xlsx workbook from stdin and print its largest sheet as JSON rows.
Dates become ISO strings (YYYY-MM-DD); numbers stay numbers. Used by the importer."""
import sys, io, json, datetime
try:
    from openpyxl import load_workbook
except ImportError:
    sys.stderr.write("openpyxl not installed\n"); sys.exit(2)
wb = load_workbook(io.BytesIO(sys.stdin.buffer.read()), read_only=True, data_only=True)
best = None
for ws in wb.worksheets:
    rows = []
    for r in ws.iter_rows(values_only=True):
        if r is None or all(v is None or str(v).strip() == "" for v in r):
            continue
        out = []
        for v in r:
            if isinstance(v, datetime.datetime): out.append(v.date().isoformat())
            elif isinstance(v, datetime.date): out.append(v.isoformat())
            elif v is None: out.append("")
            else: out.append(v)
        rows.append(out)
    if best is None or len(rows) > len(best[1]):
        best = (ws.title, rows)
json.dump({"sheet": best[0] if best else "", "rows": best[1] if best else []}, sys.stdout, ensure_ascii=False)
