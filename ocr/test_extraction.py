"""Regression tests for label extraction; no customer/contract values enter the parser."""
import unittest
from extract_fields import parse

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

if __name__=="__main__":unittest.main()
