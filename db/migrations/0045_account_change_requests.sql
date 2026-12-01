-- Migration 0045: Sửa thông tin cá nhân qua xác nhận đơn vị (góp ý 01/12/2026)
-- Đoàn viên gửi yêu cầu:
--   • INFO  — sửa chức vụ trong Đoàn: đơn vị HIỆN TẠI xác nhận mới hiển thị.
--   • UNIT  — chuyển sang đơn vị khác: đơn vị MỚI xác nhận mới hiển thị.
-- Đơn vị chịu trách nhiệm duyệt không có tài khoản quản trị riêng → Trung ương duyệt.

CREATE TABLE IF NOT EXISTS account_change_requests (
  id                    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id            BIGINT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  -- INFO: sửa chức vụ · UNIT: chuyển đơn vị
  request_kind          VARCHAR(10) NOT NULL
                        CONSTRAINT acr_kind_ck CHECK (request_kind IN ('INFO', 'UNIT')),
  -- đơn vị của tài khoản TẠI THỜI ĐIỂM GỬI (đơn vị duyệt yêu cầu INFO)
  current_org_unit_id   BIGINT NOT NULL REFERENCES org_units (id),
  new_contact_position  VARCHAR(150),
  new_org_unit_id       BIGINT REFERENCES org_units (id),
  note                  TEXT,
  status                VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                        CONSTRAINT acr_status_ck CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  decided_by_account_id BIGINT REFERENCES accounts (id),
  reject_reason         TEXT,
  decided_at            TIMESTAMPTZ,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_acr_current_org ON account_change_requests (current_org_unit_id, status);
CREATE INDEX IF NOT EXISTS idx_acr_new_org ON account_change_requests (new_org_unit_id, status);
CREATE INDEX IF NOT EXISTS idx_acr_account ON account_change_requests (account_id, status);
