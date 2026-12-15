# PC02 Case Management System

## Project Overview
Internal case management system (NestJS backend + React frontend) for managing legal cases, petitions, incidents.

## Key Features
- Auto-create Petition when creating a Case with petitionType (via metadata)
- Bi-directional sync: update Case petitionType syncs to linked Petition
- STT auto-generation for Petitions (format: `YYYY-NNNNN`, ví dụ `2026-11973` — đo 20/09/2026: 46.750/47.169 hồ sơ. Trước đây tài liệu ghi `DT-YYYY-NNNNN`, SAI)
- Petition-to-Case conversion (convertToCase) with atomic transaction
- Quản lý Vụ việc theo 4 giai đoạn BCA (TT28/2020/TT-BCA): Tiếp nhận, Xác minh, Kết quả, Tạm đình chỉ
- 15 trạng thái vụ việc với transition map validation theo BLTTHS 2015
- SystemSetting: cấu hình thời hạn xử lý với default theo BLTTHS (Đ.147, Đ.148, Đ.149)
- Auto-deadline: tự tính thời hạn giải quyết khi tạo vụ việc
- Team/Data Access Control: phân quyền theo tổ/nhóm/đơn vị
- Modular feature architecture: `src/features/*` (frontend) + `feature.manifest.ts` per module (backend). Auto-discovered via Vite `import.meta.glob` + central registry. Runtime on/off via `feature_flags` table + `@FeatureFlag(key)` guard. Build-time packs via `ENABLED_FEATURES` env.
- KPI Dashboard (`/kpi`): 4 chỉ tiêu cứng TT28/2020/TT-BCA — thụ lý 100%, giải quyết >90%, khám phá >80%, án NT/ĐBNT >95%. Drill-down theo Tổ, biểu đồ 12 tháng.
- DataScope enforcement: tất cả 12 resource (Cases, Incidents, Petitions + 9 child resources) đều enforce phạm vi dữ liệu theo tổ/điều tra viên. `assertParentInScope`/`assertCreatorInScope` trong `scope-filter.util.ts`.

## Testing
- Backend tests: `cd backend && npx jest --no-coverage`
- Full test suite: `cd backend && npm test`
- Frontend tests: `cd frontend && npx vitest run --no-coverage`
- Test count: 1728 backend + 733 frontend = 2461 total

## Shared Enum Infrastructure
- **Generator**: `cd backend && npm run gen:enums` — re-generates `frontend/src/shared/enums/generated.ts` from `schema.prisma`. Runs automatically on `npm run build`.
- **Frontend shared enums**: `frontend/src/shared/enums/` — typed constants for all Prisma enums + status labels + badge styles. Never hardcode enum string literals.
- **Backend constants**: `backend/src/common/constants/` — `ROLE_NAMES`, `TOKEN_TYPE`, `SETTINGS_KEY`, `TWO_FA_METHOD`, `FCM_ERROR`, `EXPORT_FORMAT`. Constants with `WIRE FORMAT` JSDoc comment must never be renamed without migration.
- **Status labels**: `frontend/src/shared/enums/status-labels.ts` — CASE/INCIDENT/PETITION status Vietnamese labels + Tailwind badge classes.
- **Rule**: All enum comparisons must use constants/enum values, never string literals. Verified by grep guard in CI.

## Deploy Configuration

- **Platform**: Viettel Cloud VM (171.244.40.245), Ubuntu 24.04 LTS
- **Production URL**: http://171.244.40.245/ (sẽ là `https://<domain>` khi có domain)
- **Pipeline**: GitHub Actions (`.github/workflows/deploy.yml`)
- **Deploy trigger**: auto-deploy khi push `main` HOẶC tạo tag `v*`
- **Project type**: NestJS API (systemd `pc02-backend`) + React SPA (nginx serve `/var/www/pc02`)
- **Health check**: `http://171.244.40.245/api/v1/health` (return `{"status":"ok"}`)

### Pipeline
1. **test** job: `npm ci backend` → `prisma generate` → `npm test` (1054 tests) → `tsc --noEmit`
2. **build** job: build backend (`dist/src/main.js`) + frontend (`dist/`) → tar artifact
3. **deploy** job: rsync artifact lên VM → `bash /home/pc02/bin/deploy.sh <sha>`
4. (Tag only) **release** job: tạo GitHub Release với CHANGELOG section

`deploy.sh` trên VM:
- Extract artifact → `/home/pc02/releases/<sha>/`
- Symlink shared resources (`.env`, `keys/`, `uploads/`) từ `/home/pc02/shared/`
- pg_dump pre-deploy backup (`/var/backups/pc02/pre-deploy-<sha>-*.sql.gz`)
- `prisma migrate deploy` (auto, fail-safe — symlink chưa switch nếu migration fail)
- Atomic symlink switch `/home/pc02/current → releases/<sha>`
- Copy frontend `dist/*` → `/var/www/pc02/`
- `systemctl restart pc02-backend` + health check
- Prune giữ 5 releases gần nhất

### Rollback
- **Code**: `ssh pc02@171.244.40.245 'bash /home/pc02/bin/rollback.sh'` (về release trước)
- **DB**: `pg_restore` từ `/var/backups/pc02/pre-deploy-<sha>-*.sql.gz`
- Chi tiết: [docs/DEPLOY.md](docs/DEPLOY.md)

### CRITICAL — feature_flags seed
`prisma migrate deploy` không chạy seed. Nếu fresh DB hoặc `feature_flags` table trống → sidebar trống cho mọi user. Sau khi setup VM mới, chạy 1 lần:
```bash
cd /home/pc02/current/backend && npm run db:seed:features
```
Seed idempotent — rerun an toàn.

### GitHub Secrets cần
- `VM_HOST` = `171.244.40.245`
- `VM_PORT` = `22`
- `VM_USER` = `pc02`
- `VM_SSH_PRIVATE_KEY` = full PEM (private key, public key paste vào VM `~pc02/.ssh/authorized_keys`)

## Tiêu chuẩn thiết kế: TẠO thì phải SỬA và XOÁ (bắt buộc, anh chốt 13/10/2026)

Mọi đối tượng người dùng tạo ra trong hệ thống (báo cáo, mẫu, lịch, danh sách tổ/người nhập, ghi chú, quy tắc, tệp xuất…)
phải có **đường sửa** và **đường xoá/gỡ** ở ngay màn tạo/xem nó. Không có "tạo xong là kẹt".

1. **Sửa.** Có nút Sửa cùng chỗ với nút Tạo. Đối tượng bất biến (vd phiên bản mẫu đã xuất bản) thì "sửa" = **tạo phiên bản mới**
   kèm quy tắc áp dụng rõ ràng (D09), không bao giờ là ngõ cụt.
2. **Xoá.** Xoá cứng khi chưa có dữ liệu phụ thuộc. Đã có số liệu thì **không** để người dùng bị chặn vô vọng: cho **lưu trữ** (ẩn, giữ dữ liệu)
   và, cho quản trị viên, **xoá kèm số liệu** — phải gõ lại mã đối tượng để xác nhận, màn xác nhận nêu rõ số bản ghi sẽ mất.
3. **Mặt sau của mọi thao tác.** Ngừng ⇒ có Tiếp tục; Lưu trữ ⇒ có Khôi phục; Miễn nộp ⇒ có Bỏ miễn; Yêu cầu ⇒ có Rút lại.
4. **Máy chủ.** Có route `PATCH`/`DELETE` riêng, kiểm quyền (xoá kèm dữ liệu cần quyền admin), chạy trong một giao dịch, ghi audit (chỉ
   metadata, không ghi số liệu), có ca kiểm **trên PostgreSQL thật** cho thứ tự xoá (mọi quan hệ là Restrict nên thứ tự là toàn bộ việc).
5. **Cổng review.** PR thêm một thao tác "Tạo" mà thiếu Sửa hoặc Xoá/Gỡ thì **chưa được merge**, trừ khi PR nêu rõ lý do đối tượng đó
   phải bất biến (vd sổ audit) và đường thay thế người dùng có.

## Git Branching Convention

**Model:** Simplified Trunk-based development. `main` là nhánh duy nhất thường trú — luôn deployable.

### Quy tắc đặt tên nhánh

| Loại | Pattern | Ví dụ |
|------|---------|-------|
| Feature mới | `feat/short-description` | `feat/export-pdf-report` |
| Bug fix | `fix/short-description` | `fix/overdue-filter-broken` |
| Hotfix production | `hotfix/short-description` | `hotfix/login-500-error` |
| Refactor / cleanup | `refactor/short-description` | `refactor/enum-constants` |
| Chore / tooling | `chore/short-description` | `chore/update-dependencies` |
| Release preparation | `release/vX.Y.Z` | `release/v1.0.0` *(hiếm dùng)* |

### Quy tắc sử dụng

1. **1 branch = 1 mục đích rõ ràng.** Không dùng chung branch cho nhiều feature không liên quan.
2. **Sống ngắn.** Branch nên được PR và merge trong vòng 1-3 ngày. Branch tồn tại > 1 tuần là dấu hiệu scope quá lớn — tách nhỏ.
3. **Branch từ `main`, merge về `main`.** Không có `develop` hay long-running integration branch.
4. **Squash merge khi PR.** Mỗi PR tạo ra 1 commit gọn trên `main` với commit message chuẩn (Conventional Commits).
5. **Xóa branch sau khi merge.** `git push origin --delete <branch>` hoặc tick "Delete branch" trên GitHub PR.
6. **Không commit thẳng vào `main`.** Mọi thay đổi qua PR, dù nhỏ.

### Commit Message Convention (Conventional Commits)

```
<type>(<scope>): <description>

feat(cases):     tính năng mới liên quan Cases
fix(auth):       bug fix
refactor(backend): tái cấu trúc không thay đổi behavior
chore(deps):     update dependency, config
docs:            chỉ thay đổi tài liệu
test:            thêm/sửa test
perf:            cải thiện performance
```

### Workflow nhanh

```bash
# Bắt đầu task mới
git checkout main && git pull
git checkout -b feat/ten-feature-ngan

# ... code, commit thường xuyên ...

# Khi xong
git push -u origin feat/ten-feature-ngan
gh pr create --base main --title "feat: ..."

# Sau khi merge
git checkout main && git pull
git branch -d feat/ten-feature-ngan
```

## GBrain Configuration (configured by /setup-gbrain)
- Engine: pglite (local PGLite, single-machine)
- Config file: `~/.gbrain/config.json`
- Database path: `~/.gbrain/brain.pglite/`
- Setup date: 2026-05-08 (Windows repair path — fixed PATH + re-registered MCP with `.exe` suffix)
- MCP registered: yes (Claude Code, user scope) — `C:\Users\Than Minh Trung\.bun\bin\gbrain.exe serve`
- Memory sync: off (no `~/.gstack/.git`; run `/setup-gbrain` and pick a sync mode to enable)
- Current repo policy: unset (run `/setup-gbrain --repo` from this directory to set)
- Pages indexed: 0 — run `/sync-gbrain --full` to import this repo's code surface
- Platform: Windows. The skill is Mac-targeted; if you redo setup, expect manual fixups (PATH propagation, `gbrain put` requires `--content` instead of stdin pipe).

## Skill routing

When the user's request matches an available skill, invoke it via the Skill tool. When in doubt, invoke the skill.

Key routing rules:
- Product ideas/brainstorming → invoke /office-hours
- Strategy/scope → invoke /plan-ceo-review
- Architecture → invoke /plan-eng-review
- Design system/plan review → invoke /design-consultation or /plan-design-review
- Full review pipeline → invoke /autoplan
- Bugs/errors → invoke /investigate
- QA/testing site behavior → invoke /qa or /qa-only
- Code review/diff check → invoke /review
- Visual polish → invoke /design-review
- Ship/deploy/PR → invoke /ship or /land-and-deploy
- Save progress → invoke /context-save
- Resume context → invoke /context-restore

<!-- sdlc-kit: workflow block. Keep this block; the hooks and prompts rely on it. -->
## Workflow commands
- The owner drives the process with the /sdlc skill (.claude/skills/sdlc). Each step is a file under
  .claude/skills/sdlc/steps/. After a context compaction in the middle of a step, re-read that step file
  (its name is recorded in the run record, or follows from PROGRESS.md) before continuing.

## Lệnh của quy trình (đã chạy thử 11/12/2026, trừ deploy)
| Việc | Lệnh |
| --- | --- |
| Build backend | `cd backend && npm run build` |
| Build frontend | `cd frontend && npm run build` |
| Kiểm kiểu | `cd backend && npx tsc --noEmit -p tsconfig.json` (cần `NODE_OPTIONS=--max-old-space-size=8192`) · `cd frontend && npx tsc -b` |
| Lint | `cd backend && npx eslint src/<thư mục>` · `cd frontend && npx eslint src/<thư mục>` |
| Test backend | `cd backend && npx jest --no-coverage` (spec PostgreSQL: đặt `DYN_REPORTS_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5433/pc02_dynamic_reports_test`, thêm `--runInBand`) |
| Test frontend | `cd frontend && npx vitest run --no-coverage` (chạy từ PowerShell, đường dẫn `C:\`) |
| Kiểm tra nhanh | `npm run check:quick` ở thư mục gốc (lint + test của các tệp đã đổi so với nhãn git gần nhất) |
| Chạy tại máy | `cd backend && npm run start:dev` (cổng 3000) · `cd frontend && npm run dev` (cổng 5173); CSDL PostgreSQL 18 tại `127.0.0.1:5433` |
| Chạy UAT | `node tools/uat-<đợt>/workflow.cjs` (HTTP) và `node tools/uat-<đợt>/browser.cjs` (Chromium), trỏ vào máy chủ tại máy; không bao giờ trỏ production |
| Deploy thử | Không có môi trường thử riêng: thử trên máy với CSDL `pc02_uat_*`. Production deploy khi merge vào `main` (không chạy trong quy trình) |

## Workflow files
- Specification: docs/spec/SPEC.md (business rules BR-xx, acceptance criteria AC-xx, examples, assumptions)
- Large project split into modules: docs/spec/SYSTEM.md (system map, wins over module specs), docs/spec/SCREENS.md
  (screen inventory), docs/spec/modules/<CODE>/SPEC.md (one spec per module), uat/approved/<CODE>/, docs/plans/.
  The module in progress is on the "Module:" line under STATUS in PROGRESS.md.
- Spec run records: next to the spec (intake.md, spec-run.md, research.md, review-summary.md)
- Execution law: AUTONOMOUS_EXECUTION_PROTOCOL.md. Re-read it after every compaction and follow it during implementation.
- UAT scenarios: uat/approved (written from the AC before coding, locked), uat/added (additions during coding), UAT-COVERAGE.md
- Plan and state: PLAN.md, PROGRESS.md (first line is STATUS), docs/decisions.md
- Test evidence: docs/evidence-report.md
- Sensibility rules every screen must follow: docs/quality-rules.md (QR-xx). You may add rules under its
  "Bài học" section, never delete or weaken one. Findings of the real-user trial: docs/user-trial-report.md (BH-n).

## Decisions
- Every decision follows docs/decision-rules.md.
- Technical decisions and decisions that change user-visible behaviour go to docs/decisions.md.
- Business assumptions and "decision instead of blocker" entries made during implementation go to PROGRESS.md,
  because the owner reviews them at acceptance.

## Document lock
- The user switches the permission profile by typing KHOA TAI LIEU, MO KHOA TAI LIEU or TRANG THAI KHOA
  (English: LOCK DOCS, UNLOCK DOCS, LOCK STATUS).
  A hook answers such a message with a line starting with [sdlc-lock]. Only when the user has just typed one
  of these three commands and no such line is in your context: say the hook did not run, and never claim the
  profile changed. At any other time do not mention the hook; read the active profile from .claude/settings.json.
- Never edit anything under .claude/, and never try to switch the profile yourself.
- Work in the project root on the current branch. Never create or enter a git worktree: the lock rules and the
  Stop hook only apply in the project root.
- While the first line of PROGRESS.md is "STATUS: RUNNING" a Stop hook will not let you end the turn, and you must
  not call a tool that asks the user a question.
  Finished (protocol section 8a): write "STATUS: DONE". Hit an obstacle: do not stop. Decide by
  docs/decision-rules.md, record it in PROGRESS.md under "Quyết định thay blocker", keep going and report it at
  the end (protocol section 8b). Write "STATUS: BLOCKED" only for an irreversible or security-risky action (8c).
- Files named .env* cannot be read, including .env.example. Keep the list of required variables in env.example
  (no leading dot) or in the README.
