"""Write the follow-up quarter as a Persian accounting workbook (sample for the importer):
Persian headers, real Excel dates, and a line total instead of a unit price.
    python3 scripts/make_sample_xlsx.py"""
import csv, datetime, pathlib
from openpyxl import Workbook
root = pathlib.Path(__file__).resolve().parent.parent / "data" / "cases" / "sepideh" / "followup"
rows = list(csv.reader(open(root / "11-invoices-2025-q1.csv", encoding="utf-8")))[1:]
wb = Workbook(); ws = wb.active; ws.title = "فروش فصل اول"
ws.append(["شماره فاکتور", "تاریخ", "کد مشتری", "کانال فروش", "منطقه", "شرکت پخش", "کد کالا", "تعداد", "مبلغ کل (یورو)", "درصد تخفیف", "کمپین"])
for r in rows:
    inv, date, cust, ch, reg, dist, sku, qty, price, disc, promo = r
    total = round(int(qty) * float(price) * (1 - float(disc) / 100), 2)
    ws.append([inv, datetime.date.fromisoformat(date), cust, ch, reg, dist, sku, int(qty), total, float(disc), promo])
for c in ws["B"][1:]: c.number_format = "yyyy-mm-dd"
wb.save(root / "11-persian-accounting-2025-q1.xlsx")
print("rows", len(rows))
