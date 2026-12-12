"""Regression tests for label extraction; no customer/contract values enter the parser."""
import unittest
from datetime import date, timedelta

from extract_fields import check_invoice_lookup, line_items, parse, recover_series

def fields(text,category="PRESCRIPTION"):
 return {f["code"]:f for f in parse([{"text":t,"confidence":1,"page":1,"box":None} for t in text.splitlines()],category)}

class ExtractionTests(unittest.TestCase):
 def test_name_age_column(self):
  self.assertEqual(fields("Họ tên: LÊ THỊ MAI. Tuổi: 40 tuổi (Nữ)")["PATIENT_NAME"]["value"],"LÊ THỊ MAI")
 def test_name_keeps_accents(self):
  self.assertEqual(fields("Họ và tên bệnh nhân: TRẦN VĂN MINH")["PATIENT_NAME"]["value"],"TRẦN VĂN MINH")
 def test_no_accent_restoration(self):
  self.assertEqual(fields("Họ tên: TRAN VAN MINH")["PATIENT_NAME"]["value"],"TRAN VAN MINH")
 def test_patient_identifier_not_name(self):
  self.assertIsNone(fields("Mã bệnh nhân trên ảnh: BNDEMO000022")["PATIENT_NAME"]["value"])
 def test_footer_date_not_followup(self):
  self.assertEqual(fields("Ngày tái khám: 18/1/2024 Ngày 16 Tháng 1 Năm 2024")["PRESCRIPTION_DATE"]["value"],"2024-01-16")
 def test_followup_only_not_prescription(self):
  self.assertIsNone(fields("Ngày tái khám: Ngày 18 tháng 1 năm 2024")["PRESCRIPTION_DATE"]["value"])
 def test_birth_date_not_prescription(self):
  self.assertIsNone(fields("Sinh ngày 16 tháng 1 năm 2020")["PRESCRIPTION_DATE"]["value"])
 def test_multiple_signing_dates_are_ambiguous(self):
  self.assertEqual(len(fields("Ngày 16 tháng 1 năm 2024\nNgày 17 tháng 1 năm 2024")["PRESCRIPTION_DATE"]["alternatives"]),2)
 def test_explicit_prescription_date_wins(self):
  self.assertEqual(fields("Ngày kê đơn: 15/01/2024\nNgày 16 tháng 1 năm 2024")["PRESCRIPTION_DATE"]["value"],"2024-01-15")
 def test_ocr_diagnosis_label_variant(self):
  f=fields("Chén đoán: J02 - Viêm họng cấp")
  self.assertEqual(f["ICD10_CODE"]["value"],"J02")
  self.assertEqual(f["DIAGNOSIS_TEXT"]["value"],"J02 - Viêm họng cấp")
 def test_doctor_is_not_patient(self):
  self.assertEqual(fields("Họ tên bác sĩ: LÊ THỊ MAI\nHọ tên bệnh nhân: PHẠM THỊ LAN")["PATIENT_NAME"]["value"],"PHẠM THỊ LAN")
 def test_no_confidence_threshold(self):
  self.assertEqual(fields("Họ tên: PHẠM THỊ LAN")["PATIENT_NAME"]["status"],"READ")
 def test_imaging_is_not_diagnosis(self):
  self.assertEqual(fields("Chẩn đoán hình ảnh 1 900.000\nChẩn đoán: Viêm họng cấp")["DIAGNOSIS_TEXT"]["value"],"Viêm họng cấp")

 def test_invoice_name_labels(self):
  for label in ("Người mua:", "Họ và tên người mua:", "Họ tên"):
   with self.subTest(label=label):
    field=fields(f"{label}       Đỗ Thị Ánh","INVOICE")["PATIENT_NAME"]
    self.assertEqual((field["value"],field["status"]),("Đỗ Thị Ánh","READ"))

 def test_cost_statement_name_in_right_cell(self):
  lines=[
   {"text":"Họ tên","box":[10,10,80,42],"page":1},
   {"text":"Đỗ Thị Ánh","box":[160,13,290,43],"page":1},
   {"text":"Nguyễn Văn An","box":[160,58,290,85],"page":1},
  ]
  result={f["code"]:f for f in parse(lines,"COST_STATEMENT")}
  self.assertEqual(result["PATIENT_NAME"]["value"],"Đỗ Thị Ánh")

 def test_invoice_patient_name_preferred_to_buyer(self):
  result=fields("Người mua: Đỗ Thị Ánh\nHọ tên bệnh nhân: Lê Hoàng Phúc","INVOICE")
  self.assertEqual(result["PATIENT_NAME"]["value"],"Lê Hoàng Phúc")

 def test_patient_name_drops_repeated_or_damaged_labels(self):
  for text in ("Họ tên: người muac Hoàng Nhật Vy",
               "Họ tên: nguời mua | Họ và tên: Hoàng Nhật Vy",
               "Họ vàtên người mua: ho va ten Hoàng Nhật Vy",
               "Người muac: Hoàng Nhật Vy"):
   with self.subTest(text=text):
    field=fields(text,"INVOICE")["PATIENT_NAME"]
    self.assertEqual((field["value"],field["status"]),("Hoàng Nhật Vy","READ"))
  self.assertIsNone(fields("Họ tên: họ và tên bác sĩ Lê Thị Mai")["PATIENT_NAME"]["value"])
  self.assertEqual(fields("Họ tên: Hồ Văn Tên")["PATIENT_NAME"]["value"],"Hồ Văn Tên")

 def test_pharmacy_invoice_labels(self):
  result=fields("Số phiếu:     000007\nNgày bán:    16/07/2020","INVOICE")
  self.assertEqual(result["INVOICE_NUMBER"]["value"],"000007")
  self.assertEqual(result["INVOICE_DATE"]["value"],"2020-07-16")

 def test_series_and_inline_tax_code(self):
  result=fields("Ký hiệu hóa đơn:   AA/20E\nĐịa chỉ: 3 phố Mây MST: 0301440023 Phường 4","INVOICE")
  self.assertEqual(result["SERIES"]["value"],"AA/20E")
  self.assertEqual(result["SELLER_TAX_CODE"]["value"],"0301440023")

 def test_series_preserves_slash_and_compact_formats(self):
  for raw, expected in (("AA /21E","AA/21E"),("AA/ 21E","AA/21E"),("AA ⁄ 21E","AA/21E"),
                        ("1C24TAA","1C24TAA"),("01 / KBCB","01/KBCB")):
   with self.subTest(raw=raw):
    field=fields(f"Ký hiệu: {raw} Số hóa đơn: 123","INVOICE")["SERIES"]
    self.assertEqual((field["value"],field["status"]),(expected,"READ"))

 def test_series_with_incomplete_slash_is_invalid(self):
  for raw in ("AA /", "AA//21E", "AA / ?"):
   with self.subTest(raw=raw):
    field=fields(f"Ký hiệu: {raw}","INVOICE")["SERIES"]
    self.assertEqual((field["value"],field["status"],field["raw"]),(None,"INVALID",raw))

 def test_series_joins_aligned_continuation_cell(self):
  for first,second in (("Ký hiệu: AA","/21E"),("Ký hiệu: AA /","21E")):
   lines=[{"text":first,"box":[0,10,120,30]}, {"text":second,"box":[130,11,190,31]}]
   found={field["code"]:field for field in parse(lines,"INVOICE")}
   self.assertEqual(found["SERIES"]["value"],"AA/21E")

 def test_series_fallback_requires_corroboration(self):
  def series(raw):
   return fields(f"Ký hiệu: {raw}","INVOICE")["SERIES"]
  full=series("AA / 21E")
  self.assertEqual(recover_series(series("AA"),full)["value"],"AA/21E")
  self.assertEqual(recover_series(series("AA"),series("AA /"))["status"],"LOW_CONFIDENCE")
  self.assertEqual(recover_series(series(""),full)["status"],"LOW_CONFIDENCE")
  self.assertEqual(recover_series(series("01"),series("01/KBCB"))["value"],"01/KBCB")
  self.assertIsNone(recover_series(series("1C24TAA"),series("1C/24TAA")))

 def test_long_invoice_date_near_title(self):
  self.assertEqual(fields("HÓA ĐƠN GTGT\nNgày 16 tháng 7 năm 2020","INVOICE")["INVOICE_DATE"]["value"],"2020-07-16")
  self.assertIsNone(fields("Sinh ngày 16 tháng 7 năm 2020","INVOICE")["INVOICE_DATE"]["value"])
  self.assertIsNone(fields("HÓA ĐƠN\nSinh ngày 16 tháng 7 năm 2020","INVOICE")["INVOICE_DATE"]["value"])

 def test_total_labels(self):
  for label in ("Tổng cộng", "Tổng cộng tiền thanh toán", "Tổng cộng viện phí (không VAT)"):
   with self.subTest(label=label):
    self.assertEqual(fields(f"{label}  :    770,400 VND","INVOICE")["TOTAL_AMOUNT"]["value"],"770400")

 def test_tax_code_format(self):
  for tax in ("0301440023", "0301440023-001", "0301440023001", "MST-DEMO-001"):
   with self.subTest(tax=tax):
    self.assertEqual(fields(f"MST: {tax}","INVOICE")["SELLER_TAX_CODE"]["value"],tax)
  for tax in ("026149202", "0301440023-01", "0301440023abc"):
   with self.subTest(tax=tax):
    field=fields(f"MST: {tax}","INVOICE")["SELLER_TAX_CODE"]
    self.assertEqual((field["status"],field["value"],field["raw"]),("INVALID",None,tax))

 def test_invalid_dates_and_totals_are_not_read(self):
  for label, code, raw in (
   ("Ngày bán", "INVOICE_DATE", "31/02/2020"),
   ("Ngày bán", "INVOICE_DATE", "31/12/1989"),
   ("Ngày bán", "INVOICE_DATE", (date.today()+timedelta(days=2)).isoformat()),
   ("Tổng cộng", "TOTAL_AMOUNT", "0"),
   ("Tổng cộng", "TOTAL_AMOUNT", "-1.000"),
   ("Tổng cộng", "TOTAL_AMOUNT", "10.000.000.001"),
   ("Tổng cộng", "TOTAL_AMOUNT", "1,00,000"),
  ):
   with self.subTest(label=label,raw=raw):
    field=fields(f"{label}: {raw}","INVOICE")[code]
    self.assertEqual((field["status"],field["value"]),("INVALID",None))

 def test_line_items_and_total_review(self):
  text="1   Bột bù điện giải    gói   120   6,420    770,400"
  item=line_items([{"text":text}])[0]
  self.assertEqual((item["description"],item["quantity"],item["unitPrice"],item["amount"]),
                   ("Bột bù điện giải","120","6420","770400"))
  self.assertEqual(len(line_items([{"text":"1 Siro thảo dược lọ 3 6.420 19.261"}])),1)
  self.assertEqual(line_items([{"text":"1 Siro thảo dược lọ 3 6.420 19.262"}]),[])
  field=fields(f"{text}\nTổng cộng: 771,400","INVOICE")["TOTAL_AMOUNT"]
  self.assertEqual((field["status"],field["value"]),("READ","771400"))
  field=fields(f"{text}\nTổng cộng: 771,401","INVOICE")["TOTAL_AMOUNT"]
  self.assertEqual((field["status"],field["value"],field["reason"],field["itemsTotal"],field["difference"]),
                   ("LOW_CONFIDENCE","771401","LINE_ITEMS_TOTAL_MISMATCH","770400","1001"))

 def test_cost_table_price_before_quantity(self):
  lines=[{"text":"STT Dịch vụ   Đơn giá  Số lượng  Thành tiền"},
         {"text":"1 Khám nội   20.000    2        40.000"}]
  item=line_items(lines)[0]
  self.assertEqual((item["quantity"],item["unitPrice"],item["amount"]),("2","20000","40000"))

 def test_cost_row_with_joined_ordinal_unit_and_grouped_numbers(self):
  lines=[{"text":"| 12Xét   nghiệm  | lọ | 2,5 | 1.234 000,50 | 3.085.001,25 |"}]
  self.assertEqual(line_items(lines),[{"lineNo":1,"description":"Xét nghiệm","quantity":"2.5",
                                      "unitPrice":"1234000.50","amount":"3085001.25","page":1}])

 def test_cost_row_wrap_and_footer_boundary(self):
  lines=[{"text":text} for text in ("1. Chụp X-quang","ngực kỹ thuật số  2  69.000  138.000",
                                    "2 Khám nội", "Tổng cộng 1 2.000 2.000",
                                    "2  5.000  10.000")]
  self.assertEqual([item["description"] for item in line_items(lines)],["Chụp X-quang ngực kỹ thuật số"])
  lines=[{"text":"1 Khám nội", "page":1}, {"text":"2 69.000 138.000", "page":2}]
  self.assertEqual(line_items(lines),[])

 def test_cost_row_never_wraps_an_invalid_numeric_row(self):
  lines=[{"text":"8 Công thức máu 237.000 4 048.000"},
         {"text":"M Xét nghiệm nước tiểu 1 107.000 107.000"}]
  self.assertEqual(line_items(lines),[])

 def test_cost_table_joins_cells_in_reading_order(self):
  cells=[("100.000",[400,11,477,30]),("1",[10,10,30,28]),("Khám nội",[50,10,160,30]),
         ("50.000",[260,11,315,30]),("2",[200,10,210,28]),("ngoại trú",[50,33,150,53]),
         ("100.000",[400,32,477,49])]
  lines=[{"text":text,"box":box,"page":2 if index==6 else 1} for index,(text,box) in enumerate(cells)]
  self.assertEqual(line_items(lines),[{"lineNo":1,"description":"Khám nội ngoại trú","quantity":"2",
                                      "unitPrice":"50000","amount":"100000","page":1}])

 def test_cost_table_combines_passes_without_duplicate_rows(self):
  lines=[{"text":"2 Đo điện tim 2 300.000 600.000","box":[15,50,477,70]}]
  alternate=[{"text":"1 Khám nội 1 200.000 200.000","box":[10,10,475,30]},
             {"text":"2 Đo điện tim 2 300.000 600.000","box":[10,52,475,72]},
             {"text":"3 Siêu âm 2 100.000 300.000","box":[10,90,475,110]}]
  main=[{"text":"3 Siêu âm 2 100.000 200.000","box":[10,90,475,110]},*lines]
  self.assertEqual([(item["lineNo"],item["amount"]) for item in line_items(main,[alternate])],
                   [(1,"200000"),(2,"600000"),(3,"200000")])

 def test_damaged_invoice_labels_and_right_cells(self):
  result=fields("Mau sé: DEMO-01\nKi hieu: DEMO/26E\nS6 héa don: 00010096\nMã sb thuế: MST-DEMO-001","INVOICE")
  self.assertEqual(result["TEMPLATE_NUMBER"]["value"],"DEMO-01")
  self.assertEqual(result["SERIES"]["value"],"DEMO/26E")
  self.assertEqual(result["INVOICE_NUMBER"]["value"],"00010096")
  self.assertEqual(result["SELLER_TAX_CODE"]["value"],"MST-DEMO-001")
  cells=[{"text":"Mẫu số:","box":[10,10,120,35],"page":1},{"text":"DEMO-01","box":[220,12,350,36],"page":1},
         {"text":"Số hóa đơn:","box":[10,50,150,75],"page":1},{"text":"00010096","box":[220,52,360,76],"page":1}]
  cell_fields={f["code"]:f for f in parse(cells,"INVOICE")}
  self.assertEqual(cell_fields["TEMPLATE_NUMBER"]["value"],"DEMO-01")
  self.assertEqual(cell_fields["INVOICE_NUMBER"]["value"],"00010096")

 def test_invoice_number_vs_lookup_code_mismatch_flags_low_confidence(self):
  parsed=parse([{"text":"Số hóa đơn: 00010098","page":1,"box":None},
                {"text":"Mã tra cứu: TRA-CUU-DEMO-00010096","page":1,"box":None}],"INVOICE")
  check_invoice_lookup(parsed)
  inv=next(f for f in parsed if f["code"]=="INVOICE_NUMBER")
  self.assertEqual(inv["status"],"LOW_CONFIDENCE")
  self.assertEqual(inv["alternatives"],["00010096","00010098"])
  self.assertEqual(inv["reason"],"INVOICE_LOOKUP_MISMATCH")
  # Matching suffix stays READ.
  ok=parse([{"text":"Số hóa đơn: 00010096","page":1,"box":None},
            {"text":"Mã tra cứu: TRA-CUU-DEMO-00010096","page":1,"box":None}],"INVOICE")
  check_invoice_lookup(ok)
  self.assertEqual(next(f for f in ok if f["code"]=="INVOICE_NUMBER")["status"],"READ")

if __name__=="__main__":unittest.main()
