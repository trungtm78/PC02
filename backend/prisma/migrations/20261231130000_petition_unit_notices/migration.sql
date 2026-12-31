-- The bell tells the sender side that the processing unit has reported a result (BH-25). The notice to the unit a
-- petition is given to uses PETITION_RECEIVED, which has been there since the notification centre and was never sent.
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'PETITION_RESULT_REPORTED' AFTER 'PETITION_ASSIGNED';

-- The one switch of both notices, ON. An administrator turns it off under "Cấu hình hệ thống"; a missing row reads as ON.
INSERT INTO "system_settings" ("id", "key", "value", "label", "updatedAt")
VALUES (
  gen_random_uuid()::text,
  'THONG_BAO_DON_VI_XU_LY',
  'true',
  'Thông báo chuông cho đơn vị xử lý khi được giao đơn, và cho người nhập, đơn vị tạo khi có báo cáo kết quả',
  CURRENT_TIMESTAMP
)
ON CONFLICT ("key") DO NOTHING;
