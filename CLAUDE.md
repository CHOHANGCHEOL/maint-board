# 정비실 현황판

TAYOTA 오토바이 리스 CMS 데이터를 보여 주는 정비CELL용 현황판입니다. 화면은 `index.html` 파일 하나이고 GitHub Pages(main 브랜치 루트)로 배포됩니다.

## 소통

- 답변, 설명, 커밋 메시지는 모두 **한국어**로 씁니다. 영어로 답하지 않습니다.
- 결론을 먼저 짧게 말하고, 사용자가 직접 할 일은 번호 단계로 안내합니다.

## 파일

| 경로 | 역할 |
| --- | --- |
| `index.html` | 화면 전체(HTML·CSS·JS). 탭: 출고 준비, 반납·재리스, 부자재 소요, 월별 출고, 부품·공임 단가 + 수리 견적서 |
| `정비실현황판_업로드용/queries.json` | CMS 조회 SQL (데이터셋 이름 → SQL) |
| `정비실현황판_업로드용/build.py` | `data/*.json`을 읽어 `index.html`의 `const D = {...};` **한 줄만** 교체 |
| `정비실현황판_업로드용/data/` | 마지막 CMS 조회 결과. **커밋하지 않음**(.gitignore, 고객 실명 포함) |
| `정비실현황판_업로드용/apps_script/Code.gs` | 구글 시트에 붙은 Apps Script 웹 앱: 상태·숨김·단가·견적·직원·차종 저장, 견적 메일 발송, [새로고침] 시 CMS 실시간 조회 |
| `정비실현황판_업로드용/config.json` | Apps Script 웹 앱 주소(`api_url`) |
| `정비실현황판_업로드용/HANDOFF.md` | 예전 안내. JDBC 접속·매시 자동 갱신 부분은 **현재와 다름**(아래가 기준) |
| `template.html` | 예전 틀. 쓰지 않음 |

## 데이터 갱신

1. `queries.json`의 각 SQL을 CMS-MCP `query_db`로 실행하고, 결과 rows를 `data/<이름>.json`으로 저장합니다.
2. `python3 정비실현황판_업로드용/build.py`를 실행합니다. `changed`면 `index.html`이 바뀐 것입니다.
3. `index.html`만 커밋합니다. `data/`는 커밋하지 않습니다.

- **매시 자동 갱신은 사용자가 꺼 두었습니다. 다시 켜지 않습니다.** 갱신은 화면의 [새로고침] 버튼(Apps Script가 CMS-MCP로 실시간 조회)이나 요청받았을 때 수동으로 합니다.
- 일부 데이터셋만 새로 받았다면, 화면 위 갱신 시각(`D.meta.updated`, `<span id="upd">`)이 실제 기준 시각과 맞는지 확인합니다. 섞여 있으면 오래된 쪽 시각을 씁니다.

## CMS SQL 규칙 (CMS-MCP `query_db`)

- SELECT만 되고, 결과는 **최대 200줄**입니다. 200줄에 가까워질 쿼리는 차종×12개월처럼 가로로 펼쳐(`base`, `m0`~`m11` 열) 줄 수를 줄입니다. 화면의 `normModels()`가 이 형태를 월별 세로형으로 풀어 줍니다.
- `REPLACE`라는 단어가 들어가면 거부됩니다. 괄호 앞 연식 제거는 `TRIM(SUBSTRING_INDEX(이름,'(',1))`을 씁니다.
- 차종 이름은 CMS 트림명 기준입니다: `COALESCE(t.trim_name, t2.trim_name, mo.model_name, mo2.model_name, '미지정')`.

## queries.json을 바꾸면

1. `Code.gs`의 `const CMS_QUERIES = {...};` 블록을 `queries.json` 내용으로 다시 만듭니다. 들여쓰기는 `queries.json`이 `indent=1` 형식입니다.
2. 새 데이터셋이면 `build.py`의 `CMS_NAMES`와 `index.html`의 `CMS_KEYS`에도 이름을 넣습니다.
3. 문법 확인: `Code.gs`를 스크래치 폴더에 `.js`로 복사한 뒤 `node --check`를 실행합니다(`.gs`는 node가 읽지 못함).
4. 커밋해서 올린 뒤, 사용자에게 Apps Script 업데이트를 안내합니다.

### Apps Script 업데이트 안내 (사용자가 직접 함)

1. 편집기 열기: https://script.google.com/home/projects/110m3dFkPOh74VU0nf-yC44JtskpPLLHpc5LuZ33POrbMO-DuLTDY4RCk/edit
2. 새 코드 열기: `https://raw.githubusercontent.com/chohangcheol/maint-board/<커밋>/정비실현황판_업로드용/apps_script/Code.gs`
3. Code.gs에서 Ctrl+A → Delete → Ctrl+V → Ctrl+S (붙여넣기 전에 반드시 전체를 지워야 `SHEETS` 중복 선언 오류가 안 남)
4. 배포 → 배포 관리 → ✏️ → 새 버전 → 배포 (주소 유지)

## Git

- **main에 직접 올려도 됩니다**(사용자 승인). 작업 브랜치가 따로 있으면 거기에도 같은 커밋을 올립니다.
- 올리기 전에 `git fetch origin main`으로 최신을 받고, 그 위에서 작업합니다.
- 올린 뒤 GitHub Pages `deploy` 검사가 `success`인지 확인하고 사용자에게 알립니다. 반영 확인은 Ctrl+Shift+R(휴대폰은 탭 닫고 다시 열기)로 안내합니다.
- PR은 사용자가 요청할 때만 만듭니다.

## 디자인

- 색은 `index.html`의 `/* ===== 테마: 웜그레이 + 코발트 포인트 */` 아래 `:root` 변수만 씁니다. 디자인 시스템: https://claude.ai/artifact/LekmkU7VcVni4ANBHwtQ4o
- 흰 바탕 위 상태 글자에는 `--ok`/`--warn`/`--bad` 대신 `--ok-ink`/`--warn-ink`/`--bad-ink`를 씁니다(앞의 셋은 대비 3.2~3.9:1이라 테두리·아이콘·차트용).
- 상태 배지는 연한 배경(`*-tint`) + 진한 글자(`*-ink`) + 상태 색 테두리 조합입니다.
- 삭제 같은 되돌릴 수 없는 동작의 확인 버튼은 `--bad-ink` 배경입니다. 코발트(`--c0`)는 주 버튼·선택된 탭·차트 기본 막대에 씁니다.
- 새 색을 넣어야 하면 `:root`에 변수로 추가하고 디자인 시스템에도 반영합니다.
- 글꼴은 Pretendard 하나입니다.

## 코드 메모

- 차트 함수: `hbars(box, rows, label, segs, opts)`, `vbars(box, rows, key, tick, segs, active, click)`, `kpis(box, [[label, value, sub]])`, `cbChart(...)`.
- 다시 그릴 때 스크롤이 튀지 않게 `keepScroll(fn)`으로 감쌉니다. 포커스를 되돌릴 버튼에는 `data-tog` 값을 줍니다.
- 월 단위 `vbars`는 진행 중인 달(`D.meta.updated`의 달)에 `*`와 "○/○까지 집계" 안내를 자동으로 붙입니다.
- 월별 출고 카드 구성은 브라우저 `localStorage`의 `maint.mWidgets`에 저장됩니다(사람마다 다름).
- `Code.gs`의 시트 읽기·쓰기는 머리글 이름 기준 헬퍼(`head_`, `rows_`, `upsert_`, `remove_`)를 씁니다. 열 순서에 기대지 않습니다.
- 견적 메일: 보내는 이름 "정비CELL", 제목 "{차량번호} 견적서입니다.", 받는 사람은 시트 staff 탭의 in-flow.co.kr 주소만, 사진 최대 20장.

## 확인

- 수정 후 Playwright로 `index.html`을 PC(1280px)와 휴대폰(390px) 폭으로 열고, 5개 탭을 모두 눌러 `pageerror`가 없는지, 가로 스크롤이 없는지 봅니다. `script.google.com` 요청은 가짜 응답으로 막고 테스트합니다.
- JS를 크게 고쳤으면 `<script>` 안 코드만 뽑아 `node --check`로 문법을 확인합니다.
- `cdn.jsdelivr.net`(Pretendard 글꼴)은 이 작업 공간에서 막혀 있어 경고가 나와도 정상입니다.
