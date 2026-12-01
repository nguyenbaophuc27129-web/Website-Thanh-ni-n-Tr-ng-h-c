#!/usr/bin/env bash
# Khôi phục 1 database từ file sao lưu. XÓA toàn bộ nội dung hiện có của database đó.
# Dùng: deploy/db-restore.sh <tnth_dev|tnth_prod> <file.dump>
#   Bản "sạch" của tnth_dev (schema v1, chưa có dữ liệu): /var/backups/tnth/baseline/tnth_dev-schema_v1.dump
set -euo pipefail
cd "$(dirname "$0")/.."

db=${1:?thiếu tên database}; file=${2:?thiếu đường dẫn file .dump}
case "$db" in tnth_dev) owner=coder_dev ;; tnth_prod) owner=tnth_app ;; *) echo "Database không hợp lệ: $db"; exit 1 ;; esac
[[ -f "$file" ]] || { echo "Không thấy file: $file"; exit 1; }

read -r -p "Sẽ XÓA và nạp lại '$db' từ $file. Gõ tên database để xác nhận: " answer
[[ "$answer" == "$db" ]] || { echo "Đã hủy."; exit 1; }

psql_admin() { docker compose exec -T db psql -v ON_ERROR_STOP=1 -q -U postgres -d postgres "$@"; }
# Schema `work` (web phân công, repo tnth-work) nằm chung database tnth_dev, có chủ sở hữu và phân quyền
# riêng (role tnth_work) nên phải nạp tách khỏi phần của cổng thông tin:
#  - file sao lưu có `work` → nạp lại `work` từ file đó;
#  - file không có (bản sạch, bản chép từ tnth_prod) → giữ nguyên `work` đang chạy.
# Database khác không bao giờ nhận `work`.
work_db=tnth_dev
toc=$(docker compose exec -T db pg_restore -l < "$file")
work_src=""
if [[ "$db" == "$work_db" ]]; then
  if grep -q ' SCHEMA - work ' <<<"$toc"; then
    work_src=$file
  elif [[ -n "$(docker compose exec -T db psql -U postgres -d postgres -Atc "SELECT 1 FROM pg_database WHERE datname = '$db'")" &&
          -n "$(docker compose exec -T db psql -U postgres -d "$db" -Atc "SELECT 1 FROM pg_namespace WHERE nspname = 'work'")" ]]; then
    work_src="${TNTH_BACKUP_DIR:-/var/backups/tnth}/work-schema-$(date +%Y%m%d-%H%M%S).dump"
    (umask 077; docker compose exec -T db pg_dump -U postgres -d "$db" --format=custom --schema=work > "$work_src")
    echo "Giữ lại schema work hiện tại, bản dự phòng: $work_src"
    echo "CẢNH BÁO: thành viên của web phân công gắn theo id tài khoản. Nếu dữ liệu nạp vào đánh id khác," >&2
    echo "          người khác có thể nhận nhầm quyền. Kiểm tra lại danh sách thành viên sau khi khôi phục." >&2
  fi
fi

# put_list <tên> : đọc danh sách mục lục từ stdin, ghi vào trong container
put_list() { docker compose exec -T db sh -c "cat > /tmp/$1"; }

psql_admin -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$db' AND pid <> pg_backend_pid()" >/dev/null
psql_admin -c "DROP DATABASE IF EXISTS $db"
psql_admin -c "CREATE DATABASE $db OWNER $owner TEMPLATE template0 ENCODING 'UTF8' LOCALE_PROVIDER icu ICU_LOCALE 'vi-VN' LOCALE 'en_US.utf8'"
psql_admin -c "REVOKE ALL ON DATABASE $db FROM PUBLIC"
[[ "$db" == tnth_prod ]] && psql_admin -c "GRANT CONNECT ON DATABASE tnth_prod TO coder_readonly"

# --no-owner + --role: mọi đối tượng thuộc về chủ sở hữu database, kể cả khi nạp bản của database kia
grep -v ' work ' <<<"$toc" | put_list restore-main.list
docker compose exec -T db pg_restore -U postgres -d "$db" --no-owner --no-acl --role="$owner" --exit-on-error \
  -L /tmp/restore-main.list < "$file"

if [[ -n "$work_src" ]]; then
  # Giữ nguyên chủ sở hữu và phân quyền (không --no-owner / --no-acl)
  work_toc=$(docker compose exec -T db pg_restore -l < "$work_src")
  grep ' work ' <<<"$work_toc" | put_list restore-work.list
  docker compose exec -T db pg_restore -U postgres -d "$db" --exit-on-error -L /tmp/restore-work.list < "$work_src"
  # Hai thiết lập gắn với database nên mất khi DROP DATABASE
  psql_admin -c "GRANT CONNECT ON DATABASE $db TO tnth_work"
  psql_admin -c "ALTER ROLE tnth_work IN DATABASE $db SET search_path = work"
fi

if [[ "$db" == tnth_prod ]]; then
  docker compose exec -T db psql -v ON_ERROR_STOP=1 -q -U tnth_app -d tnth_prod <<'SQL'
GRANT USAGE ON SCHEMA public TO coder_readonly;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO coder_readonly;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO coder_readonly;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO coder_readonly;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON SEQUENCES TO coder_readonly;
SQL
fi
echo "Xong: $db đã được khôi phục từ $file"
