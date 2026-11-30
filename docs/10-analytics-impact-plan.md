# PM.zip 추가 개발 — Data Analytics & Personal Impact (v1.3) 검토·통합 로드맵

작성 2026-11-30. 입력: "PM.zip 추가 개발 지시서 — Data Analytics & Personal Impact Management".
지시서 2장(착수 전 필수 확인)에 따라 **코드 작성 전** 기존 문서·구현과의 중복, 공백, 충돌을 정리하고
기존 Phase 구조에 연결하는 계획을 둔다. 기존 F01~F44/T01~T44는 그대로 유지하고 F45~F60/T45~T60을 추가한다.

## 1. 검토한 자료

README, [PRD](01-PRD.md), [FRD](02-FRD.md), [Architecture](03-architecture.md), [Phases](04-phases.md),
[Tests](05-tests.md), [v1.2 명세](06-v1.2-spec.md), [요구사항 추적](07-requirements-trace.md),
[IA·기능명세](08-service-ia-spec.md), [포트폴리오 방향](09-portfolio-direction.md),
[Coach DB 세션](COACH_DB_SESSIONS.md), [Coach GA](COACH_GA_EXPORT.md), [요구사항 수집](REQUIREMENT_INTAKE.md),
[진행 현황](PROGRESS.md), ADR 0001·0002, AGENTS.md, 그리고 `src/` 현재 구현.

## 2. 현재 구현 상태 (2026-11-30, preview/development = main)

| 영역      | 구현된 것                                                                                                                | 저장 위치                                  |
| --------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------ |
| 기록      | 고객사·프로젝트·원문·과제(케이스 스터디 8줄)·측정 계획·지표 사전                                                         | localStorage + (선택) 비공개 시트 동기화   |
| 수집      | 붙여넣기·Teams 붙여넣기·Gmail/캘린더/Slack(Apps Script, 첨부 글자 포함)·자동 알림 숨김·수집 규칙(숨기기/키워드만 남기기) | 원문은 localStorage, 수집 시트는 링크 공유 |
| GA4       | Apps Script → 시트 → 읽기 전용 동기화, 1월부터 월별, 정의 버전 검증, UU 비합산                                           | localStorage                               |
| 공개 지표 | DART 공시, StatCounter 점유율, 공개 부문 실적(MX/네트워크) 직접 입력                                                     | localStorage                               |
| Coach DB  | MongoDB Extended JSON V1/V2 세션 정규화, 국가·월·버전 집계, 품질 점검, CSV·XLSX·README, 1GB 스트리밍                     | 집계만 localStorage(+시트 동기화)          |
| 성과      | 배포 전후 7일/월 GA 비교(관찰값), 성과 보고서(확정 스냅샷 불변), 비즈니스 줄(공개 자료)                                  | localStorage                               |
| 동기화    | 기기 간 기록 동기화(별도 Apps Script 웹 앱, 버전 충돌 시 선택)                                                           | 사용자 드라이브 비공개 시트                |

인증·서버 DB·프로젝트별 권한(RLS)·감사 로그·IndexedDB·Web Worker·AI 분류는 **없다**.

## 3. 지시서 ↔ 기존 요구사항 매핑 (중복·공백)

| 지시서                  | 기존 ID                        | 현재                                           | 판단                                                                            |
| ----------------------- | ------------------------------ | ---------------------------------------------- | ------------------------------------------------------------------------------- |
| 3 데이터 소스 관리      | F30(소스), datasets(아키텍처)  | GA/DART/점유율/Coach DB가 각각 따로 있음       | **확장**: 공통 데이터 소스 레지스트리 F45로 통합, 기존 4종을 소스 유형으로 편입 |
| 4 정규화·필드 매핑      | F32 일부, Coach DB 정규화      | Coach 전용 고정 규칙                           | **확장**: 공통 세션 모델 + 매핑 템플릿 F46, Coach V1/V2는 첫 템플릿             |
| 4 가명화·교차 소스 연결 | —                              | 사용자 ID를 저장 안 함                         | **신규** F47 (키 기반 HMAC)                                                     |
| 5 대용량                | —                              | 스트리밍·추리기·진행률은 Coach DB에만          | **확장** F48: Worker·취소·오류 행 분리·IndexedDB                                |
| 6.1 성장 KPI            | F31·F34                        | GA 월별 UU/완료율                              | **신규 엔진** F49 (세션 모델 기반)                                              |
| 6.2 품질 KPI            | F35 일부                       | 완료율·평균 점수(GA), 세션 완료율(DB)          | **확장** F50                                                                    |
| 6.3 리텐션·코호트       | F36 일부, 아키텍처 D7/D30 규칙 | 없음                                           | **신규** F51                                                                    |
| 7 개편 전후             | F14·F42·F28                    | 7일/월 창 관찰 비교만                          | **확장** F52 (안정화 기간, 플랫폼 대비, 비교 가능성 판정)                       |
| 8 고객사 협업 분류      | F41                            | 원문 수집·후보 추출(유형: 오류/요청/변경/질문) | **확장** F53: 12개 협업 유형, 업무 건 묶기                                      |
| 9 협업 KPI              | F37 일부                       | 없음                                           | **신규** F54                                                                    |
| 10 개인 기여            | F37, initiative.contribution   | 과제별 "내 역할" 한 줄                         | **확장** F55: 기여 기록 엔티티                                                  |
| 11 M/M 효율             | —                              | 없음                                           | **신규** F56                                                                    |
| 12 개인 성과 리포트     | F15·F25·F43                    | 기간 성과 보고서(1종)                          | **확장** F57: 7종 템플릿                                                        |
| 13 인사평가 매핑        | —                              | 없음                                           | **신규** F58                                                                    |
| 14 보안·개인정보        | F27·T27, 아키텍처 RLS          | 로컬 전용, 서버 없음                           | **결정 필요**(5장 D1) F59                                                       |
| 15 P2 외부 연동         | F29·F33·F41                    | Apps Script로 Gmail·Slack·GA·DART 수집 중      | 기존 Phase 7 유지, 정기 분석만 추가 F60                                         |

## 4. 충돌·위험

1. **실제 데이터 사용 원칙 충돌.** 지시서는 "보안·권한 체계 검증 전 실제 운영 데이터 사용 금지"인데, 현재 본인 계정의 Gmail·Slack·GA·Coach DB 파일을 이미 실제로 쓰고 있다(브라우저 로컬, 사용자 드라이브). 지시서가 우선이면 신규 기능은 합성 데이터로만 검증하고, 기존 실제 연결은 유지할지 멈출지 사용자가 정해야 한다(D2).
2. **권한·격리(14장)는 서버 없이는 의미가 약하다.** 현재는 한 사람·한 브라우저 구조라 "프로젝트별 접근 권한"은 UI 필터 수준이다. 진짜 권한·감사 로그는 서버(원 설계의 Supabase Auth + RLS)가 필요하고, 이는 외부 계정 생성·비용·회사 데이터 외부 저장이라 승인 대상이다(D1).
3. **AI 분류(8·13장)는 조직 승인 전 불가**(AGENTS.md). 규칙 기반 초안 + 사용자 확정으로 먼저 만들고, AI는 승인 후 같은 초안 계약에 붙인다(D3).
4. **localStorage 한계.** 대용량 원본·정규화 세션은 localStorage(5MB 내외)에 넣지 않는다(지시서 5장). IndexedDB로 원본 메타·정규화 세션을 두고, localStorage에는 집계·설정만 둔다. 기존 키는 그대로 두고 새 저장소를 추가한다(마이그레이션 없음).
5. **XLSX 읽기**에는 zip 해제(inflate)가 필요하다. 의존성 추가(fflate, MIT, 무설치 런타임) 또는 CSV 변환 안내 중 선택이 필요하다(D4).
6. **GA4 이벤트와 DB 세션의 단위 차이**: 이미 화면에서 분리 표시 중. 통합 KPI에서도 출처 단위가 다르면 합산·직접 비교하지 않는다(T52).

## 5. 결정이 필요한 사항

| ID  | 질문                                                                                                                | 제안                                                                                                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D1  | 저장·권한: 로컬 우선(IndexedDB + 기존 비공개 시트 동기화)으로 P0를 진행하고 서버(Auth·RLS·감사)는 별도 승인 후 ADR? | **로컬 우선**. 14장 항목 중 가명화·원문/집계 분리·삭제/보존·백업·포트폴리오 익명화·외부 AI 차단은 로컬에서 구현, 인증·서버 권한·서버 감사는 승인 대기로 표시 |
| D2  | 실제 데이터: 신규 기능 검증은 합성만. 기존 실제 연결(Gmail·Slack·GA·Coach DB)은?                                    | 기존 연결은 **본인 로컬 사용으로 유지**하되, 신규 분석 기능은 합성 데이터 인수 후 실제 파일 적용. 회사 승인 필요 여부는 사용자가 확인                        |
| D3  | 협업 분류: 규칙 기반 초안으로 시작?                                                                                 | **예**. AI는 회사 키·승인 후                                                                                                                                 |
| D4  | XLSX 가져오기: fflate 의존성 추가?                                                                                  | **예**(약 8KB gzip, MIT). 쓰기는 기존 자체 생성 유지                                                                                                         |

### 결정 기록 (2026-11-30, 사용자 확인)

- D1 **로컬 우선**: IndexedDB + 기존 비공개 시트 동기화. 로그인·서버 권한·서버 감사 로그는 승인 대기로 표시.
- D2 **기존 실제 연결 유지**(본인 로컬 사용). 신규 분석 기능은 합성 데이터로 인수한 뒤 실제 파일에 적용. 회사 승인 여부는 사용자가 확인.
- D3 협업 분류는 **규칙 기반 초안 → 사용자 확정**으로 시작, AI는 회사 승인 후.
- D4 XLSX 읽기에 **fflate(MIT) 의존성 허용**.

## 6. 데이터 모델 추가 (기존 엔티티 재사용)

원본·정규화·집계를 분리한다. ID는 UUID, 모두 workspace_id·project_id 소속.

| 엔티티                  | 주요 속성                                                                                                                                                                                                                                                                 | 저장                          |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| data_sources (F45)      | id, project_id, name, type(ga4_csv/ga4_xlsx/mongo_json/csv/xlsx/manual/mail_export/req_export/ga4_sheet/dart/statcounter/coach_db), extracted_at, period_start/end, timezone, filters, grain, source_version, sampled, test_excluded, quality_status, mapping_template_id | localStorage(메타)            |
| dataset_imports         | id, source_id, file_name, size, content_hash(SHA-256 스트림), row_count, error_count, imported_at, supersedes_id, status                                                                                                                                                  | IndexedDB                     |
| mapping_templates (F46) | id, project_id, name, source_type, version, field_paths{공통필드: 경로[]}, status_map{원값: completed/incomplete/…}, approved_at                                                                                                                                          | localStorage                  |
| sessions (F46)          | 지시서 4장 공통 세션 모델 + import_id; user_id는 가명                                                                                                                                                                                                                     | IndexedDB(원본과 분리)        |
| error_rows (F48)        | import_id, row_no, reason, raw_excerpt(≤500자)                                                                                                                                                                                                                            | IndexedDB                     |
| pseudonym_key (F47)     | 워크스페이스별 HMAC-SHA256 키(브라우저 생성, 내보내지 않음, 백업 시 선택)                                                                                                                                                                                                 | IndexedDB                     |
| kpi_runs (F49~51)       | id, project_id, source_ids, formula_version, params, computed_at, result(집계), approved_at                                                                                                                                                                               | localStorage(결과만)          |
| comparisons (F52)       | release_id/initiative_id, baseline/after/stabilization 창, 대상, 비교 서비스, 결과, comparability                                                                                                                                                                         | 기존 measurement·release 확장 |
| collab_items (F53)      | source_id, type(12종), status(draft/confirmed/rejected), evidence_quote, date, counterpart_role, project_id, initiative_id, thread_id                                                                                                                                     | 기록(records) 확장            |
| work_threads (F53)      | id, title, key(정규화 제목·참조), first_at, last_at, item_ids                                                                                                                                                                                                             | 기록 확장                     |
| proposals (F54)         | collab_item_id, proposed_at, decision(pending/accepted/rejected), decided_at                                                                                                                                                                                              | 기록 확장                     |
| contributions (F55)     | id, person, period, contribution_type(13종), role, initiative_ids, artifacts, release_ids, kpi_run_ids, feedback_item_ids, evidence_refs, co_contributors                                                                                                                 | 기록 확장                     |
| effort_mm (F56)         | project_id, period, role(기획/개발/디자인/QA/운영), mm, kind(estimate/confirmed)                                                                                                                                                                                          | 기록 확장                     |
| report_templates (F57)  | 7종 유형, 구성 섹션, 기간·범위                                                                                                                                                                                                                                            | 코드                          |
| appraisal_forms (F58)   | 회사별 항목 트리, 항목↔KPI/기여/피드백/증빙 링크                                                                                                                                                                                                                          | 기록 확장                     |

기존 기록 스키마는 필드 추가 시 기본값을 두어 이전 저장본이 그대로 열리게 한다(케이스 스터디 필드와 같은 방식). 삭제·구조 변경은 없다.

## 7. KPI 정의 (코드 계산, AI 미사용)

공통: 분모 0은 N/A, 결측은 0으로 바꾸지 않음, UU·사용자 수는 기간·차원 간 합산하지 않음, 월은 데이터 소스 타임존, 출처 단위(GA 이벤트/DB 세션)가 다르면 같은 표에서 합치지 않음. 산식마다 `formula_version`을 둔다.

- **성장**: 활성 사용자 = 기간 내 세션이 1건 이상인 고유 사용자(일·주·월). 신규 = 관측 기간 내 최초 세션이 해당 기간인 사용자 → 표기 "관측 기간 내 신규"(데이터 시작일 이전 이력은 모름). 누적 순사용자 = 시작~해당일 고유 사용자. 이용 건수 = 고유 세션. 성장률 = (이번−비교)÷비교, 비교 0이면 N/A. 플랫폼 대비 = 서비스 지표 ÷ 플랫폼 지표(같은 단위일 때만).
- **품질**: 시작·완료·미완료 세션, 세션 완료율 = 완료÷시작, 사용자 완료율 = 1회 이상 완료 사용자÷시작 사용자, 점수 평균·분포(유효 범위만), 소요 시간 = completed_at−started_at(**completed_at이 없으면 계산하지 않음, updated_at 대체 금지**), 시나리오·국가·법인·언어별 같은 산식.
- **재이용·리텐션**: 2회 이상 이용 비율(세션 기준)과 서로 다른 날짜 이용 비율(달력일 기준, 프로젝트 타임존)을 따로. D-N 정확 리텐션 = 첫 이용일 + N일에 이용한 비율, N일 이내 누적 재이용 = (첫날 제외) 1~N일 사이 이용 비율 — 이름과 산식 분리. 관측 종료일 < 첫 이용일 + N 인 사용자는 분모에서 빼고, 남는 분모가 0이면 "미집계"(0% 아님). 월별 신규 코호트 × 경과 월 히트맵, 미성숙 칸은 미집계. 익월 재이용 = M월 이용자 중 M+1월 이용 비율. 이용 횟수 분포·재이용 간격(중앙값)·고유 시나리오 수.
- **개편 전후**: 전/후 창(안정화 기간 제외), 절대값·증가량·증가율·배수·월평균, 플랫폼 성장 대비 상대 성장(서비스 증가율 − 플랫폼 증가율, 같은 단위일 때). 집계 단위·이벤트 정의·DB 스키마 버전이 창 사이에 바뀌면 "비교 불가" 판정과 이유. 문구는 "관찰된 변화"이며 인과 단정 금지.
- **협업**: 직접 요청·자문 요청·자체 제안·채택(결정 완료 건만 분모)·긍정·부정·추가 개발·신규 사업·담당자 수(역할 기준, 실명 저장 안 함)·요구사항 확정 소요(첫 원문→결정)·이슈 해결 소요(이슈 원문→해결 기록). 메일 수 ≠ 업무 건 수(업무 건 = thread). 만족도·신뢰 점수는 만들지 않음.
- **M/M 효율**: KPI ÷ 총 M/M(확정치만, 예상치는 별도 표시), 매출 환산 없음.

## 8. 개발 단계 (기존 Phase와 연결, PR 단위)

| 단계  | PR(브랜치)                 | 내용                                                                                         | 연결 Phase | 의존   |
| ----- | -------------------------- | -------------------------------------------------------------------------------------------- | ---------- | ------ |
| P0-A1 | feat/p3-data-store         | IndexedDB 저장소(원본 메타·세션·오류 행 분리), 가명화 키·HMAC, 삭제·보존·백업                | 3          | D1     |
| P0-A2 | feat/p3-data-sources       | 데이터 소스 레지스트리 + 기존 GA·DART·점유율·Coach DB를 소스로 표시, 재업로드 중복·변경 감지 | 3          | A1     |
| P0-B1 | feat/p3-import-worker      | Web Worker 가져오기(JSON·JSONL·CSV·TSV·XLSX), 진행률·취소·오류 행·미리보기                   | 3          | A1, D4 |
| P0-B2 | feat/p3-field-mapping      | 공통 세션 모델 매핑 템플릿(버전), Coach V1/V2·GA4 CSV 기본 템플릿, 검증                      | 3          | B1     |
| P0-B3 | feat/p4-kpi-growth-quality | 성장·품질 KPI 엔진 + 화면                                                                    | 4          | B2     |
| P0-B4 | feat/p4-retention-cohort   | 리텐션·코호트 히트맵(성숙도 처리)                                                            | 4          | B3     |
| P0-B5 | feat/p4-before-after       | 개편 전후 비교(안정화·플랫폼 대비·비교 가능성) — 기존 release-compare 확장                   | 4          | B3     |
| P0-C1 | feat/p5-collab-classify    | 협업 12유형 규칙 초안·검토 확정, 업무 건 묶기, 증빙 연결                                     | 5          | —      |
| P0-C2 | feat/p5-contributions      | 개인 기여 기록·공동 기여자·제안/채택 관리, 협업 KPI                                          | 5          | C1     |
| P1-1  | feat/p5-reports-v2         | 리포트 7종·기간/범위 축·데이터 출처·한계 섹션                                                | 5          | B3~C2  |
| P1-2  | feat/p6-appraisal          | 인사평가 양식 정의·근거 매핑(코멘트 생성은 D3 이후)                                          | 6          | P1-1   |
| P1-3  | feat/p6-effort-mm          | M/M 등록·효율 지표                                                                           | 6          | B3     |
| P1-4  | feat/p6-export             | Markdown·PDF(브라우저 인쇄)·익명화 포트폴리오                                                | 6          | P1-1   |
| P2    | Phase 7                    | Gmail·GA4·Slack은 기존 Apps Script 유지, MongoDB 읽기 전용 연동·정기 분석은 승인 후          | 7          | D1     |

각 PR은 합성 fixture로 인수 테스트를 통과한 뒤 기존 체인(검사 → preview 병합 → 배포 확인 → main 동기화)을 따른다.

## 9. 인수 테스트 (지시서 16장 → T ID)

| 지시서 16장                       | ID       | 이미 있는 근거                                          |
| --------------------------------- | -------- | ------------------------------------------------------- |
| 동일 파일 중복 등록 방지          | T45      | 공시·점유율·GA 동기화 해시 중복 제외                    |
| MongoDB Extended JSON 파싱        | T46      | coach-db 단위 테스트                                    |
| 100MB 처리·UI 응답성              | T48      | 80MB e2e, 1.06GB 수동 측정(UI 응답성은 Worker로 추가)   |
| 사용자 ID 중복 제거·가명 연결     | T47      | —                                                       |
| 완료 세션 집계 정확성             | T50      | coach-db V1/V2                                          |
| 같은 날 반복 vs 날짜 간 재이용    | T51      | —                                                       |
| 월별 코호트 정확성·관측 부족 처리 | T51      | —                                                       |
| GA 이벤트 vs DB 세션 단위 구분    | T52      | 화면 분리 표시                                          |
| 반복 메일 업무 건 묶기            | T53      | 원문 중복 방지(같은 링크/본문)만                        |
| AI(규칙) 분류 검토·승인           | T53      | 후보 → 사용자 확인 후 등록                              |
| 원문 증빙 연결                    | T53, T55 | 과제↔원문 연결                                          |
| 프로젝트별 권한·격리              | T59      | 로컬: 프로젝트 범위 필터·혼합 집계 금지. 서버 권한은 D1 |
| 기존 Phase 회귀                   | 전체 e2e | 현재 115개                                              |
| 미집계 지표 가상 수치 금지        | 전체     | N/A·미집계 표시 테스트                                  |

## 10. 하지 않는 것 (승인 전)

외부 서비스 계정 생성·서버 DB·비용 발생, 회사 데이터의 외부 AI 전송, 실제 수치를 레포·대화·공개 시트에 저장, 고객 만족도·신뢰도 점수 생성, 이용량의 매출 환산, 팀 성과의 개인 단독 귀속, updated_at의 완료 시각 대체.

## 11. 진행 기록

- 2026-11-30 P0-A1 분석 데이터 저장소: IndexedDB(`pmzip-analytics`)에 가져오기 메타·세션 행(5,000행 단위 묶음)·오류 행(최대 1만)을 기록과 분리해 저장. 사용자 ID는 워크스페이스 키 HMAC-SHA256 가명(`p_` + 80비트), 같은 원래 ID는 모든 소스에서 같은 가명. 같은 내용 재업로드는 저장하지 않고, 바뀐 재업로드는 이전 버전을 남긴 채 세션·완료·사용자 증감을 표시. 보존 기간(30/90/365일), 가져오기 삭제, 가명 키 복사·이전. 설정 > 분석 데이터 저장소. Coach DB 세션 CSV는 가명 ID로만 내려받는다.
