/**
 * 정비실 현황판 — 수정 내용 저장소 (Google Apps Script 웹 앱)
 *
 * 저장하는 것: 매물 미등록 차량 상태값, 숨긴(삭제) 차량, 부품·공임 단가, 변경 기록
 * CMS 실시간 조회: 페이지의 [새로고침]을 누르면 CMS를 조회해 돌려준다. 두 방식 중 설정된 것을 쓴다.
 *   설정은 코드가 아니라 스크립트 속성에 둔다 (프로젝트 설정 → 스크립트 속성).
 *   (가) CMS-MCP 서버 경유 (우선)
 *     CMS_MCP_URL   예) https://ai-cd.tayota.co.kr/mcp
 *     CMS_MCP_AUTH  (서버가 키를 요구할 때만) 보낼 헤더 값. 예) Bearer xxxxx
 *     CMS_MCP_AUTH_HEADER (기본 Authorization) 키를 다른 헤더로 받는 서버일 때만
 *     → 먼저 편집기에서 probeMcp 를 실행해 서버가 인증을 요구하는지 확인한다.
 *   (나) DB 직접 접속
 *     CMS_JDBC_URL  예) jdbc:mysql://DB주소:3306/DB이름?useUnicode=true&characterEncoding=UTF-8
 *     CMS_DB_USER / CMS_DB_PASS  읽기 전용 계정
 *   아무것도 없으면 실시간 조회 없이 기존처럼 동작한다(매시 자동 갱신 값만 보임).
 * 견적서 메일 보내기: 페이지의 [메일 보내기]가 보낸 견적 내용으로 PDF를 만들어 이 계정의 메일로 보낸다.
 *   받는 사람은 시트 'staff' 탭(name, title, email, order)에 있는 in-flow.co.kr 직원만 고를 수 있다.
 *   MAIL_ALLOWED_DOMAINS (선택) 허용 도메인, 기본 in-flow.co.kr
 *   MAIL_DAILY_LIMIT     (선택) 하루 최대 발송 수, 기본 50
 * 접속 키: API_KEY (선택) 를 넣으면 페이지가 같은 키를 보낼 때만 읽기·저장·메일 발송을 받는다.
 *   비워 두면 키 없이 동작한다. 키는 비공개 저장소의 index.html(API_KEY)에만 둔다.
 *
 * 설치: README의 "Apps Script 배포" 순서를 따르세요.
 */

const SHEETS = {
  status: ['id', 'plate', 'status', 'updated_at'],
  hidden: ['detail_id', 'plate', 'client', 'model', 'hidden_at'],
  price: ['id', 'model', 'part', 'price', 'labor', 'sort', 'updated_at'],
  estimate: ['id', 'detail_id', 'plate', 'model', 'client', 'total', 'items', 'writer', 'memo', 'detail', 'created_at', 'updated_at'],
  staff: ['name', 'title', 'email', 'order'],
  models: ['model', 'created_at'],
  log: ['time', 'action', 'detail'],
};
const STATUS_VALUES = ['입고예정', '작업대기', '작업중'];

function sheet_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, SHEETS[name].length).setValues([SHEETS[name]]);
    sh.setFrozenRows(1);
  }
  return sh;
}

// 시트의 실제 머리글을 읽는다. 필요한 열이 없으면 오른쪽에 덧붙인다(예전 시트와도 호환).
function head_(sh, name) {
  const lastCol = sh.getLastColumn();
  let head = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
  while (head.length && head[head.length - 1] === '') head.pop();
  const miss = SHEETS[name].filter((h) => head.indexOf(h) < 0);
  if (miss.length) { sh.getRange(1, head.length + 1, 1, miss.length).setValues([miss]); head = head.concat(miss); }
  return head;
}

function rows_(name) {
  const sh = sheet_(name);
  const head = head_(sh, name);
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, head.length).getValues().map((r) => {
    const o = {};
    head.forEach((h, i) => { if (h) o[h] = r[i] instanceof Date ? Utilities.formatDate(r[i], 'Asia/Seoul', 'yyyy-MM-dd HH:mm') : r[i]; });
    return o;
  });
}

function findRow_(name, key, value) {
  const sh = sheet_(name);
  const head = head_(sh, name);
  const last = sh.getLastRow();
  if (last < 2) return -1;
  const col = head.indexOf(key) + 1;
  const vals = sh.getRange(2, col, last - 1, 1).getValues();
  for (let i = 0; i < vals.length; i++) if (String(vals[i][0]) === String(value)) return i + 2;
  return -1;
}

// 있는 줄은 주어진 칸만 바꾸고 나머지는 그대로 둔다.
function upsert_(name, key, obj) {
  const sh = sheet_(name);
  const head = head_(sh, name);
  const at = findRow_(name, key, obj[key]);
  const cur = at > 0 ? sh.getRange(at, 1, 1, head.length).getValues()[0] : head.map(() => '');
  const row = head.map((h, i) => (obj[h] === undefined || obj[h] === null ? cur[i] : obj[h]));
  if (at > 0) sh.getRange(at, 1, 1, head.length).setValues([row]);
  else sh.appendRow(row);
}

function remove_(name, key, value) {
  const at = findRow_(name, key, value);
  if (at > 0) sheet_(name).deleteRow(at);
}

function log_(action, detail) {
  sheet_('log').appendRow([now_(), action, JSON.stringify(detail).slice(0, 500)]);
}

function now_() { return Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm'); }

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function all_() {
  return {
    ok: true,
    status: rows_('status').map((r) => ({ id: String(r.id), status: r.status, plate: r.plate, updated_at: r.updated_at })),
    hidden: rows_('hidden').map((r) => ({ ...r, detail_id: String(r.detail_id) })),
    price: rows_('price').map((r) => ({ ...r, id: String(r.id), price: r.price === '' ? null : Number(r.price), labor: r.labor === '' ? null : Number(r.labor), sort: Number(r.sort) || 0 })),
    staff: staff_(),
    models: rows_('models').map((r) => String(r.model || '').trim()).filter(Boolean),
    estimate: rows_('estimate').filter((r) => r.id !== '' && r.id != null).map((r) => ({ ...r, id: String(r.id), detail_id: String(r.detail_id), total: Number(r.total) || 0 })),
  };
}


// ───── CMS 실시간 조회 ─────
const CMS_QUERIES = {
  "prep_list": "SELECT c.start_date AS ship_date, CASE c.contract_sts WHEN '00' THEN '가계약' WHEN '10' THEN '출고가능' WHEN '20' THEN '출고확인' WHEN '30' THEN '출고준비완료' WHEN '70' THEN '출고완료' END AS status, cl.cus_name AS client, COALESCE(t.trim_name, t2.trim_name, mo.model_name, mo2.model_name, '미지정') AS model, CASE WHEN c.contract_type='EXTENSION' THEN '연장' WHEN cd.is_used='Y' THEN '중고' ELSE '신차' END AS kind, COALESCE(cd.plate_number,'') AS plate, COALESCE((SELECT GROUP_CONCAT(sm.div_value SEPARATOR ', ') FROM tb_contract_material cm JOIN tb_sub_material sm ON sm.idx=cm.material_idx WHERE cm.contract_detail_idx=cd.idx AND sm.div_code='01'),'') AS box, COALESCE((SELECT GROUP_CONCAT(sm.div_value SEPARATOR ', ') FROM tb_contract_material cm JOIN tb_sub_material sm ON sm.idx=cm.material_idx WHERE cm.contract_detail_idx=cd.idx AND sm.div_code='07'),'') AS crossbar, COALESCE((SELECT GROUP_CONCAT(sm.div_value SEPARATOR ', ') FROM tb_contract_material cm JOIN tb_sub_material sm ON sm.idx=cm.material_idx WHERE cm.contract_detail_idx=cd.idx AND sm.div_code IN ('02','04','05','06')),'') AS etc_parts, cd.idx AS detail_id FROM tb_contract c JOIN tb_contract_detail cd ON cd.contract_idx=c.idx JOIN tb_client cl ON cl.idx=c.cus_idx LEFT JOIN tb_chassis ch ON ch.idx=cd.chassis_idx LEFT JOIN tb_trim t ON t.trim_code=ch.trim_code LEFT JOIN tb_model mo ON mo.model_code=t.model_code LEFT JOIN tb_price pr ON pr.idx=cd.product_idx LEFT JOIN tb_trim t2 ON t2.trim_code=pr.trim_code LEFT JOIN tb_model mo2 ON mo2.model_code=t2.model_code WHERE c.start_date BETWEEN DATE_FORMAT(CURDATE(),'%Y-%m-%d') AND DATE_FORMAT(DATE_ADD(CURDATE(), INTERVAL 7 DAY),'%Y-%m-%d') AND c.contract_sts IN ('00','10','20','30','70') AND c.contract_type NOT IN ('TRANSFER','TRANSFERED') ORDER BY c.start_date, model LIMIT 200",
  "prep_parts": "SELECT COALESCE(cc.code_name,'기타') AS gubun, sm.div_value AS item, SUM(cm.quantity) AS qty FROM tb_contract c JOIN tb_contract_detail cd ON cd.contract_idx=c.idx JOIN tb_contract_material cm ON cm.contract_detail_idx=cd.idx JOIN tb_sub_material sm ON sm.idx=cm.material_idx LEFT JOIN tb_code cc ON cc.group_code='SUB_MATERIAL_CODE' AND cc.code_value=sm.div_code WHERE c.start_date BETWEEN DATE_FORMAT(CURDATE(),'%Y-%m-%d') AND DATE_FORMAT(DATE_ADD(CURDATE(), INTERVAL 7 DAY),'%Y-%m-%d') AND c.contract_sts IN ('00','10','20','30') AND c.contract_type NOT IN ('TRANSFER','TRANSFERED') AND sm.div_code IN ('01','02','04','05','06','07') GROUP BY gubun, sm.div_code, sm.div_value ORDER BY sm.div_code, qty DESC LIMIT 200",
  "relist": "SELECT p.post_no, CASE p.status WHEN 'AVAILABLE' THEN '재리스 대기' WHEN 'PENDING' THEN '출고 예정' END AS status, p.trim_name, p.plate_number AS plate, p.mileage, p.delivery_box_label AS box, p.key_info, p.maintenance_history AS maintenance, p.exterior_condition AS exterior, p.start_date AS ship_date FROM tb_lease_remain_post p WHERE p.status IN ('AVAILABLE','PENDING') ORDER BY p.status, p.in_dtm DESC LIMIT 200",
  "materials": "SELECT COALESCE(cc.code_name,'기타') AS gubun, sm.div_value AS item, sm.inventory AS cms_stock, (SELECT COALESCE(SUM(cm.quantity),0) FROM tb_contract_material cm JOIN tb_contract_detail cd ON cd.idx=cm.contract_detail_idx JOIN tb_contract c ON c.idx=cd.contract_idx WHERE cm.material_idx=sm.idx AND c.contract_sts='70' AND c.start_date >= DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 30 DAY),'%Y-%m-%d')) AS used30 FROM tb_sub_material sm LEFT JOIN tb_code cc ON cc.group_code='SUB_MATERIAL_CODE' AND cc.code_value=sm.div_code WHERE sm.use_yn='Y' AND sm.div_code IN ('01','03','04','05','06','07') ORDER BY sm.div_code, used30 DESC LIMIT 200",
  "trend": "SELECT r.ym AS month, r.total_cnt, COALESCE(m.box_qty,0) AS box_qty, COALESCE(m.crossbar_qty,0) AS crossbar_qty FROM (SELECT LEFT(c.start_date,7) ym, COUNT(DISTINCT cd.idx) total_cnt FROM tb_contract c JOIN tb_contract_detail cd ON cd.contract_idx=c.idx WHERE c.contract_sts='70' AND c.contract_type='NEW' AND cd.is_used='N' AND c.start_date >= DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 11 MONTH),'%Y-%m-01') GROUP BY ym) r LEFT JOIN (SELECT LEFT(c.start_date,7) ym, SUM(CASE WHEN sm.div_code='01' THEN cm.quantity ELSE 0 END) box_qty, SUM(CASE WHEN sm.div_code='07' OR sm.div_value LIKE '크로스바%' THEN cm.quantity ELSE 0 END) crossbar_qty FROM tb_contract c JOIN tb_contract_detail cd ON cd.contract_idx=c.idx JOIN tb_contract_material cm ON cm.contract_detail_idx=cd.idx JOIN tb_sub_material sm ON sm.idx=cm.material_idx WHERE c.contract_sts='70' AND c.contract_type='NEW' AND cd.is_used='N' AND c.start_date >= DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 11 MONTH),'%Y-%m-01') GROUP BY ym) m ON m.ym=r.ym ORDER BY r.ym",
  "returns_unreg": "SELECT DATE_FORMAT(COALESCE((SELECT MAX(s.in_dtm) FROM tb_contract_cancel_snapshot s WHERE s.contract_detail_idx=cd.idx), cd.up_dtm),'%Y-%m-%d') AS return_date, COALESCE((SELECT MAX(s.apply_date) FROM tb_contract_cancel_snapshot s WHERE s.contract_detail_idx=cd.idx), cd.contract_end_date) AS apply_date, cl.cus_name AS client, cd.plate_number AS plate, RIGHT(ch.chassis_number,6) AS chassis6, COALESCE(t.trim_name, mo.model_name,'미지정') AS model, p.mileage, i.insu_end_date AS insu_end, CASE WHEN p.status='AVAILABLE' THEN '재리스 대기' WHEN p.status='PENDING' THEN '출고 예정' WHEN p.status='COMPLETED' THEN '재출고 완료' WHEN EXISTS (SELECT 1 FROM tb_contract_detail cd2 JOIN tb_contract c2 ON c2.idx=cd2.contract_idx WHERE cd2.chassis_idx=cd.chassis_idx AND cd2.idx>cd.idx AND c2.contract_sts NOT IN ('90','91','92')) THEN '재출고 완료' ELSE '미등록' END AS relist_status, cd.idx AS detail_id FROM tb_contract_detail cd JOIN tb_contract c ON c.idx=cd.contract_idx JOIN tb_client cl ON cl.idx=c.cus_idx JOIN tb_price pr ON pr.idx=cd.product_idx LEFT JOIN tb_chassis ch ON ch.idx=cd.chassis_idx LEFT JOIN tb_trim t ON t.trim_code=ch.trim_code LEFT JOIN tb_model mo ON mo.model_code=t.model_code LEFT JOIN tb_insurance i ON i.idx=cd.insurance_idx LEFT JOIN tb_lease_remain_post p ON p.contract_detail_idx=cd.idx WHERE cd.status='EXPIRE' AND pr.product_div='02' AND c.contract_type<>'EXTENSION' AND COALESCE(cd.is_extended,'')<>'Y' AND p.idx IS NULL AND NOT EXISTS (SELECT 1 FROM tb_contract_detail cd2 JOIN tb_contract c2 ON c2.idx=cd2.contract_idx WHERE cd2.chassis_idx=cd.chassis_idx AND cd2.idx>cd.idx AND c2.contract_sts NOT IN ('90','91','92')) ORDER BY return_date LIMIT 200",
  "returns": "SELECT DATE_FORMAT(COALESCE((SELECT MAX(s.in_dtm) FROM tb_contract_cancel_snapshot s WHERE s.contract_detail_idx=cd.idx), cd.up_dtm),'%Y-%m-%d') AS return_date, COALESCE((SELECT MAX(s.apply_date) FROM tb_contract_cancel_snapshot s WHERE s.contract_detail_idx=cd.idx), cd.contract_end_date) AS apply_date, cl.cus_name AS client, cd.plate_number AS plate, RIGHT(ch.chassis_number,6) AS chassis6, COALESCE(t.trim_name, mo.model_name,'미지정') AS model, p.mileage, i.insu_end_date AS insu_end, CASE WHEN p.status='AVAILABLE' THEN '재리스 대기' WHEN p.status='PENDING' THEN '출고 예정' WHEN p.status='COMPLETED' THEN '재출고 완료' WHEN EXISTS (SELECT 1 FROM tb_contract_detail cd2 JOIN tb_contract c2 ON c2.idx=cd2.contract_idx WHERE cd2.chassis_idx=cd.chassis_idx AND cd2.idx>cd.idx AND c2.contract_sts NOT IN ('90','91','92')) THEN '재출고 완료' ELSE '미등록' END AS relist_status, cd.idx AS detail_id FROM tb_contract_detail cd JOIN tb_contract c ON c.idx=cd.contract_idx JOIN tb_client cl ON cl.idx=c.cus_idx JOIN tb_price pr ON pr.idx=cd.product_idx LEFT JOIN tb_chassis ch ON ch.idx=cd.chassis_idx LEFT JOIN tb_trim t ON t.trim_code=ch.trim_code LEFT JOIN tb_model mo ON mo.model_code=t.model_code LEFT JOIN tb_insurance i ON i.idx=cd.insurance_idx LEFT JOIN tb_lease_remain_post p ON p.contract_detail_idx=cd.idx WHERE cd.status='EXPIRE' AND pr.product_div='02' AND c.contract_type<>'EXTENSION' AND COALESCE(cd.is_extended,'')<>'Y' AND p.status IN ('AVAILABLE','PENDING') ORDER BY return_date DESC LIMIT 200",
  "ret_summary": "SELECT CASE WHEN p.status='AVAILABLE' THEN '재리스 대기' WHEN p.status='PENDING' THEN '출고 예정' WHEN p.status='COMPLETED' THEN '재출고 완료' WHEN EXISTS (SELECT 1 FROM tb_contract_detail cd2 JOIN tb_contract c2 ON c2.idx=cd2.contract_idx WHERE cd2.chassis_idx=cd.chassis_idx AND cd2.idx>cd.idx AND c2.contract_sts NOT IN ('90','91','92')) THEN '재출고 완료' ELSE '미등록' END AS relist_status, COUNT(DISTINCT cd.idx) AS cnt FROM tb_contract_detail cd JOIN tb_contract c ON c.idx=cd.contract_idx JOIN tb_client cl ON cl.idx=c.cus_idx JOIN tb_price pr ON pr.idx=cd.product_idx LEFT JOIN tb_chassis ch ON ch.idx=cd.chassis_idx LEFT JOIN tb_trim t ON t.trim_code=ch.trim_code LEFT JOIN tb_model mo ON mo.model_code=t.model_code LEFT JOIN tb_insurance i ON i.idx=cd.insurance_idx LEFT JOIN tb_lease_remain_post p ON p.contract_detail_idx=cd.idx WHERE cd.status='EXPIRE' AND pr.product_div='02' AND c.contract_type<>'EXTENSION' AND COALESCE(cd.is_extended,'')<>'Y' AND COALESCE((SELECT MAX(s.in_dtm) FROM tb_contract_cancel_snapshot s WHERE s.contract_detail_idx=cd.idx), cd.up_dtm) >= DATE_SUB(CURDATE(), INTERVAL 1 YEAR) GROUP BY relist_status",
  "ret_model": "SELECT COALESCE(t.trim_name, mo.model_name,'미지정') AS model, COUNT(DISTINCT cd.idx) AS cnt FROM tb_contract_detail cd JOIN tb_contract c ON c.idx=cd.contract_idx JOIN tb_client cl ON cl.idx=c.cus_idx JOIN tb_price pr ON pr.idx=cd.product_idx LEFT JOIN tb_chassis ch ON ch.idx=cd.chassis_idx LEFT JOIN tb_trim t ON t.trim_code=ch.trim_code LEFT JOIN tb_model mo ON mo.model_code=t.model_code LEFT JOIN tb_insurance i ON i.idx=cd.insurance_idx LEFT JOIN tb_lease_remain_post p ON p.contract_detail_idx=cd.idx WHERE cd.status='EXPIRE' AND pr.product_div='02' AND c.contract_type<>'EXTENSION' AND COALESCE(cd.is_extended,'')<>'Y' AND COALESCE((SELECT MAX(s.in_dtm) FROM tb_contract_cancel_snapshot s WHERE s.contract_detail_idx=cd.idx), cd.up_dtm) >= DATE_SUB(CURDATE(), INTERVAL 1 YEAR) GROUP BY model ORDER BY cnt DESC LIMIT 200",
  "boxes_m": "SELECT LEFT(c.start_date,7) AS month, sm.div_value AS item, SUM(cm.quantity) AS qty FROM tb_contract c JOIN tb_contract_detail cd ON cd.contract_idx=c.idx JOIN tb_contract_material cm ON cm.contract_detail_idx=cd.idx JOIN tb_sub_material sm ON sm.idx=cm.material_idx WHERE c.contract_sts='70' AND c.contract_type='NEW' AND cd.is_used='N' AND c.start_date >= DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 11 MONTH),'%Y-%m-01') AND sm.div_code='01' GROUP BY month, sm.div_value ORDER BY month, qty DESC LIMIT 200",
  "crossbars_m": "SELECT LEFT(c.start_date,7) AS month, sm.div_value AS item, SUM(cm.quantity) AS qty FROM tb_contract c JOIN tb_contract_detail cd ON cd.contract_idx=c.idx JOIN tb_contract_material cm ON cm.contract_detail_idx=cd.idx JOIN tb_sub_material sm ON sm.idx=cm.material_idx WHERE c.contract_sts='70' AND c.contract_type='NEW' AND cd.is_used='N' AND c.start_date >= DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 11 MONTH),'%Y-%m-01') AND (sm.div_code='07' OR sm.div_value LIKE '크로스바%') GROUP BY month, sm.div_value ORDER BY month, qty DESC LIMIT 200",
  "m_kind": "SELECT LEFT(c.start_date,7) AS month, CASE WHEN c.contract_type='EXTENSION' THEN '연장' WHEN cd.is_used='Y' THEN '중고' ELSE '신차' END AS kind, COUNT(DISTINCT cd.idx) AS cnt FROM tb_contract c JOIN tb_contract_detail cd ON cd.contract_idx=c.idx WHERE c.contract_sts='70' AND c.contract_type NOT IN ('TRANSFER','TRANSFERED') AND c.start_date >= DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 11 MONTH),'%Y-%m-01') GROUP BY month, kind ORDER BY month, kind",
  "m_model": "SELECT x.model, DATE_FORMAT(CURDATE(),'%Y-%m') AS base, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 0 MONTH),'%Y-%m')) AS m0, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 1 MONTH),'%Y-%m')) AS m1, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 2 MONTH),'%Y-%m')) AS m2, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 3 MONTH),'%Y-%m')) AS m3, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 4 MONTH),'%Y-%m')) AS m4, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 5 MONTH),'%Y-%m')) AS m5, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 6 MONTH),'%Y-%m')) AS m6, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 7 MONTH),'%Y-%m')) AS m7, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 8 MONTH),'%Y-%m')) AS m8, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 9 MONTH),'%Y-%m')) AS m9, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 10 MONTH),'%Y-%m')) AS m10, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 11 MONTH),'%Y-%m')) AS m11 FROM (SELECT DISTINCT LEFT(c.start_date,7) AS month, TRIM(SUBSTRING_INDEX(COALESCE(t.trim_name, t2.trim_name, mo.model_name, mo2.model_name, '미지정'),'(',1)) AS model, cd.idx AS did FROM tb_contract c JOIN tb_contract_detail cd ON cd.contract_idx=c.idx LEFT JOIN tb_chassis ch ON ch.idx=cd.chassis_idx LEFT JOIN tb_trim t ON t.trim_code=ch.trim_code LEFT JOIN tb_model mo ON mo.model_code=t.model_code LEFT JOIN tb_price pr ON pr.idx=cd.product_idx LEFT JOIN tb_trim t2 ON t2.trim_code=pr.trim_code LEFT JOIN tb_model mo2 ON mo2.model_code=t2.model_code WHERE c.contract_sts='70' AND c.contract_type NOT IN ('TRANSFER','TRANSFERED') AND c.start_date >= DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 11 MONTH),'%Y-%m-01')) x GROUP BY x.model HAVING (m0+m1+m2+m3+m4+m5+m6+m7+m8+m9+m10+m11) > 0 ORDER BY (m0+m1+m2+m3+m4+m5+m6+m7+m8+m9+m10+m11) DESC LIMIT 200",
  "m_used": "SELECT x.model, DATE_FORMAT(CURDATE(),'%Y-%m') AS base, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 0 MONTH),'%Y-%m')) AS m0, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 1 MONTH),'%Y-%m')) AS m1, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 2 MONTH),'%Y-%m')) AS m2, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 3 MONTH),'%Y-%m')) AS m3, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 4 MONTH),'%Y-%m')) AS m4, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 5 MONTH),'%Y-%m')) AS m5, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 6 MONTH),'%Y-%m')) AS m6, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 7 MONTH),'%Y-%m')) AS m7, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 8 MONTH),'%Y-%m')) AS m8, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 9 MONTH),'%Y-%m')) AS m9, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 10 MONTH),'%Y-%m')) AS m10, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 11 MONTH),'%Y-%m')) AS m11 FROM (SELECT DISTINCT LEFT(c.start_date,7) AS month, TRIM(SUBSTRING_INDEX(COALESCE(t.trim_name, t2.trim_name, mo.model_name, mo2.model_name, '미지정'),'(',1)) AS model, cd.idx AS did FROM tb_contract c JOIN tb_contract_detail cd ON cd.contract_idx=c.idx LEFT JOIN tb_chassis ch ON ch.idx=cd.chassis_idx LEFT JOIN tb_trim t ON t.trim_code=ch.trim_code LEFT JOIN tb_model mo ON mo.model_code=t.model_code LEFT JOIN tb_price pr ON pr.idx=cd.product_idx LEFT JOIN tb_trim t2 ON t2.trim_code=pr.trim_code LEFT JOIN tb_model mo2 ON mo2.model_code=t2.model_code WHERE c.contract_sts='70' AND c.contract_type NOT IN ('TRANSFER','TRANSFERED') AND c.start_date >= DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 11 MONTH),'%Y-%m-01') AND c.contract_type<>'EXTENSION' AND cd.is_used='Y') x GROUP BY x.model HAVING (m0+m1+m2+m3+m4+m5+m6+m7+m8+m9+m10+m11) > 0 ORDER BY (m0+m1+m2+m3+m4+m5+m6+m7+m8+m9+m10+m11) DESC LIMIT 200",
  "m_cancel": "SELECT x.model, DATE_FORMAT(CURDATE(),'%Y-%m') AS base, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 0 MONTH),'%Y-%m')) AS m0, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 1 MONTH),'%Y-%m')) AS m1, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 2 MONTH),'%Y-%m')) AS m2, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 3 MONTH),'%Y-%m')) AS m3, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 4 MONTH),'%Y-%m')) AS m4, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 5 MONTH),'%Y-%m')) AS m5, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 6 MONTH),'%Y-%m')) AS m6, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 7 MONTH),'%Y-%m')) AS m7, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 8 MONTH),'%Y-%m')) AS m8, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 9 MONTH),'%Y-%m')) AS m9, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 10 MONTH),'%Y-%m')) AS m10, SUM(x.month=DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 11 MONTH),'%Y-%m')) AS m11 FROM (SELECT DISTINCT LEFT(COALESCE((SELECT MAX(s.apply_date) FROM tb_contract_cancel_snapshot s WHERE s.contract_detail_idx=cd.idx), cd.contract_end_date),7) AS month, TRIM(SUBSTRING_INDEX(COALESCE(t.trim_name, mo.model_name,'미지정'),'(',1)) AS model, cd.idx AS did FROM tb_contract_detail cd JOIN tb_contract c ON c.idx=cd.contract_idx LEFT JOIN tb_chassis ch ON ch.idx=cd.chassis_idx LEFT JOIN tb_trim t ON t.trim_code=ch.trim_code LEFT JOIN tb_model mo ON mo.model_code=t.model_code WHERE cd.status='EXPIRE' AND c.contract_type<>'EXTENSION') x GROUP BY x.model HAVING (m0+m1+m2+m3+m4+m5+m6+m7+m8+m9+m10+m11) > 0 ORDER BY (m0+m1+m2+m3+m4+m5+m6+m7+m8+m9+m10+m11) DESC LIMIT 200"
};
const CMS_MIN_GAP_SEC = 30; // 이 시간 안의 재요청은 직전 결과를 돌려준다(DB 보호)
const NUM_TYPES = [-7, -6, -5, 2, 3, 4, 5, 6, 7, 8];

function cmsConn_() {
  const p = PropertiesService.getScriptProperties();
  const url = p.getProperty('CMS_JDBC_URL');
  if (!url) return null;
  return Jdbc.getConnection(url, p.getProperty('CMS_DB_USER') || '', p.getProperty('CMS_DB_PASS') || '');
}

function query_(conn, sql) {
  const st = conn.createStatement();
  st.setQueryTimeout(25);
  const rs = st.executeQuery(sql);
  const md = rs.getMetaData();
  const n = md.getColumnCount();
  const cols = [];
  for (let i = 1; i <= n; i++) cols.push({ name: md.getColumnLabel(i), num: NUM_TYPES.indexOf(md.getColumnType(i)) >= 0 });
  const rows = [];
  while (rs.next()) {
    const o = {};
    cols.forEach((c, i) => {
      const v = rs.getString(i + 1);
      o[c.name] = v === null ? null : (c.num ? Number(v) : v);
    });
    rows.push(o);
  }
  rs.close(); st.close();
  return rows;
}

// ───── CMS-MCP 서버 경유 조회 ─────
// 접속 키 확인: 스크립트 속성 API_KEY가 비어 있으면 통과
function keyOk_(k) { const want = prop_('API_KEY'); return !want || String(k || '') === want; }
function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k) || ''; }

function mcpHeaders_(sid) {
  const h = { Accept: 'application/json, text/event-stream' };
  const auth = prop_('CMS_MCP_AUTH');
  if (auth) h[prop_('CMS_MCP_AUTH_HEADER') || 'Authorization'] = auth;
  else { const at = mcpAccessToken_(); if (at) h.Authorization = 'Bearer ' + at; }
  if (sid) h['Mcp-Session-Id'] = sid;
  return h;
}

// 응답 본문이 JSON 이든 SSE(data: ...) 든 JSON-RPC 메시지를 꺼낸다.
function mcpParse_(text, id) {
  const msgs = [];
  const t = String(text || '').trim();
  if (t.charAt(0) === '{' || t.charAt(0) === '[') {
    const v = JSON.parse(t); (Array.isArray(v) ? v : [v]).forEach((m) => msgs.push(m));
  } else {
    t.split(/\r?\n/).forEach((line) => {
      if (line.indexOf('data:') === 0) { try { msgs.push(JSON.parse(line.slice(5).trim())); } catch (e) { /* 무시 */ } }
    });
  }
  return msgs.filter((m) => m && m.id === id)[0] || null;
}

function mcpPost_(url, sid, body) {
  return UrlFetchApp.fetch(url, {
    method: 'post', contentType: 'application/json', headers: mcpHeaders_(sid),
    payload: JSON.stringify(body), muteHttpExceptions: true, followRedirects: true,
  });
}

function mcpOpen_(url) {
  const r = mcpPost_(url, '', { jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'maint-board', version: '1' } } });
  const code = r.getResponseCode();
  if (code !== 200) throw new Error('CMS-MCP 연결 실패 HTTP ' + code + ' ' + String(r.getContentText()).slice(0, 200));
  const hs = r.getAllHeaders();
  const sid = hs['Mcp-Session-Id'] || hs['mcp-session-id'] || '';
  mcpPost_(url, sid, { jsonrpc: '2.0', method: 'notifications/initialized' });
  return sid;
}

function mcpQuery_(url, sid, id, sql) {
  const r = mcpPost_(url, sid, { jsonrpc: '2.0', id: id, method: 'tools/call', params: { name: 'query_db', arguments: { sql: sql } } });
  if (r.getResponseCode() !== 200) throw new Error('query_db HTTP ' + r.getResponseCode());
  const m = mcpParse_(r.getContentText(), id);
  if (!m) throw new Error('query_db 응답을 읽지 못함');
  if (m.error) throw new Error('query_db 오류: ' + (m.error.message || JSON.stringify(m.error)));
  const res = m.result || {};
  if (res.isError) throw new Error('query_db 오류: ' + JSON.stringify(res.content).slice(0, 200));
  if (res.structuredContent && res.structuredContent.rows) return res.structuredContent.rows;
  const txt = (res.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
  const v = JSON.parse(txt);
  return Array.isArray(v) ? v : (v.rows || []);
}

function fetchViaMcp_(url) {
  const sid = mcpOpen_(url);
  const data = {};
  let id = 10;
  Object.keys(CMS_QUERIES).forEach((k) => { data[k] = mcpQuery_(url, sid, id++, CMS_QUERIES[k]); });
  return data;
}

// 편집기에서 실행: CMS-MCP 서버가 인증을 요구하는지, 어떤 방식인지 로그로 보여 준다(데이터는 조회하지 않음).
function probeMcp() {
  const url = prop_('CMS_MCP_URL') || 'https://ai-cd.tayota.co.kr/mcp';
  const r = mcpPost_(url, '', { jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'maint-board-probe', version: '1' } } });
  const hs = r.getAllHeaders();
  Logger.log('HTTP ' + r.getResponseCode());
  Logger.log('WWW-Authenticate: ' + (hs['WWW-Authenticate'] || hs['www-authenticate'] || '(없음)'));
  Logger.log('본문: ' + String(r.getContentText()).slice(0, 300));
  if (r.getResponseCode() === 200) {
    const sid = hs['Mcp-Session-Id'] || hs['mcp-session-id'] || '';
    mcpPost_(url, sid, { jsonrpc: '2.0', method: 'notifications/initialized' });
    const t = mcpPost_(url, sid, { jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const m = mcpParse_(t.getContentText(), 2);
    Logger.log('도구: ' + (m && m.result ? m.result.tools.map((x) => x.name).join(', ') : String(t.getContentText()).slice(0, 200)));
  }
}

// 편집기에서 실행: CMS-MCP 서버의 로그인(OAuth) 방식을 로그로 보여 준다(비밀값 없음).
function probeAuth() {
  const get = (u) => {
    const r = UrlFetchApp.fetch(u, { muteHttpExceptions: true, headers: { Accept: 'application/json' } });
    Logger.log(u + ' → HTTP ' + r.getResponseCode());
    try { return JSON.parse(r.getContentText()); } catch (e) { Logger.log(String(r.getContentText()).slice(0, 200)); return {}; }
  };
  const pr = get('https://ai-cd.tayota.co.kr/.well-known/oauth-protected-resource/mcp');
  const as = (pr.authorization_servers || [])[0] || 'https://ai-cd.tayota.co.kr';
  Logger.log('인증 서버: ' + as);
  let md = get(as.replace(/\/$/, '') + '/.well-known/oauth-authorization-server');
  if (!md.token_endpoint) md = get(as.replace(/\/$/, '') + '/.well-known/openid-configuration');
  ['grant_types_supported', 'registration_endpoint', 'token_endpoint_auth_methods_supported', 'scopes_supported', 'code_challenge_methods_supported']
    .forEach((k) => Logger.log(k + ': ' + JSON.stringify(md[k])));
  Logger.log('이 스크립트의 콜백 주소: https://script.google.com/macros/d/' + ScriptApp.getScriptId() + '/usercallback');
}

// ───── CMS-MCP 로그인(OAuth, Keycloak) ─────
// 1) 편집기에서 connectMcp 실행 → 로그에 나온 주소를 브라우저로 열어 로그인 → "연결 완료" 화면
// 2) 그 뒤로는 저장된 로그인 정보로 자동 조회한다(스크립트 속성 MCP_REFRESH_TOKEN 등에 저장).
const MCP_RESOURCE = 'https://ai-cd.tayota.co.kr/mcp';
const MCP_SCOPE = 'openid profile email offline_access';
const MCP_META = 'https://ai-cd.tayota.co.kr/.well-known/oauth-protected-resource/mcp';

function setProp_(k, v) { PropertiesService.getScriptProperties().setProperty(k, v); }
function jget_(u) { return JSON.parse(UrlFetchApp.fetch(u, { headers: { Accept: 'application/json' } }).getContentText()); }
function cbUrl_() { return 'https://script.google.com/macros/d/' + ScriptApp.getScriptId() + '/usercallback'; }
function b64url_(bytes) { return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, ''); }

function authMeta_() {
  if (prop_('MCP_TOKEN_URL')) return { auth: prop_('MCP_AUTH_URL'), token: prop_('MCP_TOKEN_URL'), reg: prop_('MCP_REG_URL') };
  const as = (jget_(MCP_META).authorization_servers || [])[0];
  const md = jget_(as.replace(/\/$/, '') + '/.well-known/oauth-authorization-server');
  setProp_('MCP_AUTH_URL', md.authorization_endpoint);
  setProp_('MCP_TOKEN_URL', md.token_endpoint);
  setProp_('MCP_REG_URL', md.registration_endpoint || '');
  return { auth: md.authorization_endpoint, token: md.token_endpoint, reg: md.registration_endpoint };
}

function registerClient_(m) {
  if (prop_('MCP_CLIENT_ID')) return;
  const r = UrlFetchApp.fetch(m.reg, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    payload: JSON.stringify({ client_name: '정비실 현황판 (Apps Script)', redirect_uris: [cbUrl_()],
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
      token_endpoint_auth_method: 'none', scope: MCP_SCOPE }),
  });
  if (r.getResponseCode() >= 300) throw new Error('클라이언트 자동 등록 실패 HTTP ' + r.getResponseCode() + ' ' + String(r.getContentText()).slice(0, 300));
  const c = JSON.parse(r.getContentText());
  setProp_('MCP_CLIENT_ID', c.client_id);
  if (c.client_secret) setProp_('MCP_CLIENT_SECRET', c.client_secret);
}

// 편집기에서 실행: 로그인 주소를 로그에 출력한다.
function connectMcp() {
  const m = authMeta_();
  registerClient_(m);
  const verifier = (Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  CacheService.getScriptCache().put('mcp_pkce', verifier, 900);
  const challenge = b64url_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, verifier, Utilities.Charset.US_ASCII));
  const state = ScriptApp.newStateToken().withMethod('mcpAuthCallback').withTimeout(900).createToken();
  const q = { response_type: 'code', client_id: prop_('MCP_CLIENT_ID'), redirect_uri: cbUrl_(), scope: MCP_SCOPE,
    state: state, code_challenge: challenge, code_challenge_method: 'S256', resource: MCP_RESOURCE };
  const url = m.auth + '?' + Object.keys(q).map((k) => k + '=' + encodeURIComponent(q[k])).join('&');
  Logger.log('아래 주소를 브라우저에서 열어 로그인하세요 (15분 안에):');
  Logger.log(url);
}

function tokenRequest_(params) {
  const m = authMeta_();
  params.client_id = prop_('MCP_CLIENT_ID');
  if (prop_('MCP_CLIENT_SECRET')) params.client_secret = prop_('MCP_CLIENT_SECRET');
  params.resource = MCP_RESOURCE;
  const r = UrlFetchApp.fetch(m.token, { method: 'post', payload: params, muteHttpExceptions: true });
  const j = JSON.parse(r.getContentText() || '{}');
  if (r.getResponseCode() !== 200) throw new Error('토큰 발급 실패 HTTP ' + r.getResponseCode() + ' ' + (j.error_description || j.error || ''));
  if (j.refresh_token) setProp_('MCP_REFRESH_TOKEN', j.refresh_token);
  CacheService.getScriptCache().put('mcp_at', j.access_token, Math.max(60, Math.min(21600, (j.expires_in || 300) - 30)));
  return j;
}

function mcpAuthCallback(req) {
  try {
    const code = req.parameter.code || '';
    if (code && CacheService.getScriptCache().get('mcp_code_done') === code) {
      return HtmlService.createHtmlOutput('<h2>연결 완료</h2><p>이 창을 닫고 편집기에서 whoAmI 와 testCms 를 실행해 보세요.</p>');
    }
    const verifier = CacheService.getScriptCache().get('mcp_pkce');
    if (!verifier) throw new Error('로그인 시간이 지났습니다. connectMcp 를 다시 실행하세요.');
    const j = tokenRequest_({ grant_type: 'authorization_code', code: req.parameter.code, redirect_uri: cbUrl_(), code_verifier: verifier });
    setProp_('CMS_MCP_URL', MCP_RESOURCE);
    CacheService.getScriptCache().put('mcp_code_done', code, 600);
    return HtmlService.createHtmlOutput('<h2>연결 완료</h2><p>이 창을 닫고 편집기에서 testCms 를 실행해 보세요.' +
      (j.refresh_token ? '' : '<br>(주의: 로그인 유지 토큰을 받지 못해 잠시 뒤 다시 로그인이 필요할 수 있습니다.)') + '</p>');
  } catch (e) {
    return HtmlService.createHtmlOutput('<h2>연결 실패</h2><p>' + String(e).replace(/</g, '&lt;') + '</p>');
  }
}

function mcpAccessToken_() {
  const at = CacheService.getScriptCache().get('mcp_at');
  if (at) return at;
  const rt = prop_('MCP_REFRESH_TOKEN');
  if (!rt) return '';
  return tokenRequest_({ grant_type: 'refresh_token', refresh_token: rt }).access_token;
}

// 편집기에서 실행: 로그인 정보가 어떤 계정·어떤 앱으로 발급됐는지 보여 준다(토큰 자체는 출력하지 않음).
function whoAmI() {
  const at = mcpAccessToken_();
  if (!at) { Logger.log('로그인 정보 없음: connectMcp 부터 실행하세요.'); return; }
  const part = at.split('.')[1] || '';
  const c = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(part + '==='.slice((part.length + 3) % 4))).getDataAsString());
  ['preferred_username', 'email', 'name', 'sub', 'azp', 'aud', 'scope', 'realm_access']
    .forEach((k) => Logger.log(k + ': ' + JSON.stringify(c[k])));
  Logger.log('만료: ' + new Date((c.exp || 0) * 1000));
}

// 편집기에서 실행: 저장된 CMS-MCP 로그인·등록 정보를 모두 지운다(다시 connectMcp 부터).
function resetMcp() {
  ['MCP_CLIENT_ID', 'MCP_CLIENT_SECRET', 'MCP_REFRESH_TOKEN', 'MCP_AUTH_URL', 'MCP_TOKEN_URL', 'MCP_REG_URL']
    .forEach((k) => PropertiesService.getScriptProperties().deleteProperty(k));
  CacheService.getScriptCache().removeAll(['mcp_at', 'mcp_pkce', 'cms']);
  Logger.log('초기화 완료 (코드 버전 2). 이제 connectMcp 를 실행하세요.');
}

// ───── 견적서 메일 ─────
function esc_(v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function won_(n) { return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '원'; }

// 페이지가 보낸 값은 글자로만 쓰고(모두 escape), 금액은 여기서 다시 계산한다.
function estHtml_(e, note) {
  const items = (Array.isArray(e.items) ? e.items : []).slice(0, 60).map((r) => ({ name: String(r[0] || '').slice(0, 80), qty: Math.max(1, Math.round(Number(r[1]) || 1)), price: Math.round(Number(r[2]) || 0), labor: Math.round(Number(r[3]) || 0) }));
  const extra = (Array.isArray(e.extra) ? e.extra : []).slice(0, 20).map((r) => ({ name: String(r[0] || '기타').slice(0, 80), amt: Math.round(Number(r[1]) || 0) }));
  let sp = 0, sl = 0, sx = 0;
  items.forEach((r) => { sp += r.price * r.qty; sl += r.labor * r.qty; });
  extra.forEach((r) => { sx += r.amt; });
  const total = sp + sl + sx;
  const td = 'padding:9px 8px;border-bottom:1px solid #ECEDF0;font-size:13px';
  const tdn = td + ';text-align:right;white-space:nowrap';
  const th = 'padding:8px;border-bottom:1px solid #14161B;font-size:11px;color:#6B6F7A;text-align:left';
  let n = 0;
  const rows = items.map((r) => '<tr><td style="' + td + ';color:#9A9EA8">' + (++n) + '</td><td style="' + td + '">' + esc_(r.name) + '</td><td style="' + tdn + '">' + r.qty + '</td><td style="' + tdn + '">' + won_(r.price * r.qty) + '</td><td style="' + tdn + '">' + won_(r.labor * r.qty) + '</td><td style="' + tdn + ';font-weight:bold">' + won_((r.price + r.labor) * r.qty) + '</td></tr>').join('') +
    extra.map((r) => '<tr><td style="' + td + ';color:#9A9EA8">' + (++n) + '</td><td style="' + td + '" colspan="4">' + esc_(r.name) + '</td><td style="' + tdn + ';font-weight:bold">' + won_(r.amt) + '</td></tr>').join('');
  const kv = (k, v) => '<td style="padding:6px 12px 6px 0;vertical-align:top"><div style="font-size:11px;color:#6B6F7A">' + k + '</div><div style="font-size:13px;font-weight:bold">' + esc_(v || '—') + '</div></td>';
  const sum = (k, v) => '<tr><td style="padding:4px 0;font-size:13px;color:#4B4F59">' + k + '</td><td style="padding:4px 0;font-size:13px;text-align:right">' + won_(v) + '</td></tr>';
  const doc = '<div style="font-family:Apple SD Gothic Neo,Malgun Gothic,Noto Sans KR,sans-serif;color:#14161B;max-width:720px">' +
    '<table style="width:100%;border-collapse:collapse;border-bottom:2px solid #14161B"><tr><td style="padding:0 0 14px"><div style="font-size:24px;font-weight:bold">수리 견적서</div><div style="font-size:13px;color:#6B6F7A;margin-top:4px">' + esc_(e.plate) + ' · ' + esc_(e.model) + '</div></td>' +
    '<td style="padding:0 0 14px;text-align:right;vertical-align:bottom;font-size:13px"><span style="color:#6B6F7A">견적일</span>&nbsp;&nbsp;<b>' + esc_(e.date) + '</b></td></tr></table>' +
    '<table style="width:100%;border-collapse:collapse;margin:12px 0;border-bottom:1px solid #E6E7EB"><tr>' + kv('차량번호', e.plate) + kv('차종', e.model) + kv('업체명', e.client) + '</tr><tr>' + kv('차대번호(끝 6자리)', e.chassis6) + kv('해지일', e.apply_date) + '<td></td></tr></table>' +
    '<table style="width:100%;border-collapse:collapse;margin-top:8px"><tr><th style="' + th + '">#</th><th style="' + th + '">항목</th><th style="' + th + ';text-align:right">수량</th><th style="' + th + ';text-align:right">부품가</th><th style="' + th + ';text-align:right">공임</th><th style="' + th + ';text-align:right">금액</th></tr>' + rows + '</table>' +
    '<table style="width:320px;margin:12px 0 0 auto;border-collapse:collapse">' + sum('부품 합계', sp) + sum('공임 합계', sl) + (sx ? sum('기타 합계', sx) : '') +
    '<tr><td colspan="2" style="padding-top:8px"><div style="background:#EEF2FF;border-radius:10px;padding:12px 14px"><table style="width:100%;border-collapse:collapse"><tr><td style="font-size:12px;font-weight:bold;color:#2F5BFF">총 견적 금액 (부가세 포함)</td><td style="font-size:20px;font-weight:bold;color:#2F5BFF;text-align:right;white-space:nowrap">' + won_(total) + '</td></tr></table></div></td></tr></table>' +
    '<table style="width:320px;margin:12px 0 0 auto;border-collapse:collapse;border:1px solid #E6E7EB;border-radius:10px"><tr><td style="padding:10px 14px;font-size:11px;font-weight:bold;color:#6B6F7A;white-space:nowrap">입금 계좌</td><td style="padding:10px 14px 10px 0"><div style="font-size:14px;font-weight:bold">하나은행 342-910011-94804</div><div style="font-size:11px;color:#4B4F59">예금주 주식회사 인플로우</div></td></tr></table>' +
    (e.memo ? '<div style="margin-top:18px"><div style="font-size:11px;color:#6B6F7A;font-weight:bold">비고</div><div style="font-size:13px;white-space:pre-wrap;border:1px solid #E6E7EB;border-radius:8px;padding:10px;margin-top:4px">' + esc_(String(e.memo).slice(0, 500)) + '</div></div>' : '') +
    '<p style="font-size:11px;color:#9A9EA8;margin-top:16px;line-height:1.6">부품가·공임은 소비자가 기준(부가세 포함)이며, 공임은 혼다/야마하 기준 시간당 125cc 이하 46,200원, 125cc 초과 64,900원입니다. 실제 수리 시 금액이 달라질 수 있습니다.</p></div>';
  const body = '<div style="font-family:Apple SD Gothic Neo,Malgun Gothic,Noto Sans KR,sans-serif;color:#14161B">' + (note ? '<p style="font-size:14px;white-space:pre-wrap">' + esc_(String(note).slice(0, 1000)) + '</p>' : '<p style="font-size:14px">수리 견적서를 보내드립니다. 첨부한 PDF를 확인해 주세요.</p>') + '<hr style="border:0;border-top:1px solid #E6E7EB;margin:16px 0">' + doc + '</div>';
  return { doc: doc, body: body, total: total, count: items.length + extra.length };
}

function mailDomains_() {
  const d = prop_('MAIL_ALLOWED_DOMAINS').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  return d.length ? d : ['in-flow.co.kr'];
}
// 메일 받을 수 있는 직원 목록 (staff 탭, 허용 도메인만)
function staff_() {
  const dom = mailDomains_();
  return rows_('staff').map((r) => ({ name: String(r.name || '').trim(), title: String(r.title || '').trim(), email: String(r.email || '').trim().toLowerCase(), order: Number(r.order) || 999 }))
    .filter((r) => r.email && dom.indexOf(r.email.split('@')[1]) >= 0)
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'ko'))
    .map((r) => ({ name: r.name, title: r.title, email: r.email }));
}

function sendEstimate_(b) {
  const to = String(b.to || '').split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
  if (!to.length || to.length > 5) throw new Error('받는 사람은 1~5명이어야 합니다');
  const re = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;
  const bad = to.filter((x) => !re.test(x));
  if (bad.length) throw new Error('메일 주소 형식 오류: ' + bad.join(', '));
  const list = staff_().map((m) => m.email);
  const out = to.filter((x) => list.indexOf(x.toLowerCase()) < 0);
  if (out.length) throw new Error('직원 목록에 없는 주소: ' + out.join(', '));
  const p = PropertiesService.getScriptProperties();
  const key = 'mail_count_' + Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyyMMdd');
  const used = Number(p.getProperty(key) || 0), limit = Number(prop_('MAIL_DAILY_LIMIT') || 50);
  if (used + to.length > limit) throw new Error('오늘 보낼 수 있는 메일 수(' + limit + '통)를 넘었습니다');
  const e = b.est || {};
  const h = estHtml_(e, b.note);
  if (!(h.total > 0)) throw new Error('견적 금액이 없습니다');
  const safe = (v) => String(v || '').replace(/[\\/:*?"<>|\s]+/g, '').slice(0, 30);
  const subject = (String(e.plate || '').slice(0, 30) || '차량') + ' 견적서입니다.';
  const opts = { to: to.join(','), subject: subject, htmlBody: h.body, name: '정비CELL' };
  // 차량 사진: 페이지에서 JPEG로 줄여 보낸 것만, 최대 20장 · 합계 20MB
  const photos = [];
  let bytesTotal = 0;
  (Array.isArray(b.photos) ? b.photos : []).slice(0, 20).forEach((ph, i) => {
    if (!ph || typeof ph.data !== 'string' || ph.data.length > 8000000) return;
    const bytes = Utilities.base64Decode(ph.data);
    if (bytes.length < 4 || (bytes[0] & 255) !== 0xFF || (bytes[1] & 255) !== 0xD8) return;  // JPEG만
    bytesTotal += bytes.length;
    if (bytesTotal > 20 * 1024 * 1024) throw new Error('사진 용량이 너무 큽니다(합계 20MB 이하)');
    photos.push(Utilities.newBlob(bytes, 'image/jpeg', '사진' + String(photos.length + 1).padStart(2, '0') + '.jpg'));
  });
  opts.attachments = [];
  try {
    const html = '<html><head><meta charset="utf-8"></head><body style="margin:24px">' + h.doc + '</body></html>';
    opts.attachments.push(Utilities.newBlob(html, 'text/html', 'estimate.html').getAs('application/pdf').setName('수리견적서_' + (safe(e.plate) || '차량') + '_' + safe(e.date) + '.pdf'));
  } catch (err) { /* PDF 변환이 안 되면 본문만 보낸다(본문에 견적 전체가 들어 있음) */ }
  const hasPdf = opts.attachments.length > 0;
  opts.attachments = opts.attachments.concat(photos);
  if (photos.length) opts.htmlBody = opts.htmlBody.replace('<hr ', '<p style="font-size:13px;color:#6B6F7A">차량 사진 ' + photos.length + '장을 함께 첨부했습니다.</p><hr ');
  if (!opts.attachments.length) delete opts.attachments;
  MailApp.sendEmail(opts);
  p.setProperty(key, String(used + to.length));
  log_('견적 메일', { to: to.join(','), plate: e.plate, total: h.total, pdf: hasPdf, photos: photos.length });
  return { pdf: hasPdf, photos: photos.length };
}

function cachedCms_() {
  const s = CacheService.getScriptCache().get('cms');
  return s ? JSON.parse(s) : null;
}

function fetchCms_() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const prev = cachedCms_();
    if (prev && Date.now() - prev.ts < CMS_MIN_GAP_SEC * 1000) return prev;
    let data = {};
    const mcpUrl = prop_('CMS_MCP_URL');
    if (mcpUrl) {
      data = fetchViaMcp_(mcpUrl);
    } else {
      const conn = cmsConn_();
      if (!conn) throw new Error('CMS 접속 정보(스크립트 속성)가 설정되지 않음');
      try {
        Object.keys(CMS_QUERIES).forEach((k) => { data[k] = query_(conn, CMS_QUERIES[k]); });
      } finally { conn.close(); }
    }
    const cms = { ts: Date.now(), updated: now_(), data: data };
    try { CacheService.getScriptCache().put('cms', JSON.stringify(cms), 21600); } catch (e) { /* 100KB 초과 시 캐시 생략 */ }
    return cms;
  } finally {
    lock.releaseLock();
  }
}

function doGet(e) {
  if (!keyOk_(e && e.parameter && e.parameter.key)) return out_({ ok: false, error: '접속 키가 맞지 않습니다' });
  const res = all_();
  if (e && e.parameter && e.parameter.refresh) {
    try { res.cms = fetchCms_(); res.refresh = { ok: true }; }
    catch (err) { res.cms = cachedCms_(); res.refresh = { ok: false, error: String(err) }; }
  } else {
    res.cms = cachedCms_();
  }
  return out_(res);
}

// 스크립트 편집기에서 한 번 실행해 접속을 시험한다(로그에 데이터셋별 행 수 출력).
function testCms() {
  const c = fetchCms_();
  Logger.log(Object.keys(c.data).map((k) => k + ':' + c.data[k].length).join(', '));
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const b = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!keyOk_(b.key)) return out_({ ok: false, error: '접속 키가 맞지 않습니다' });
    const t = now_();
    const extra = {};
    switch (b.action) {
      case 'status': {
        if (STATUS_VALUES.indexOf(b.status) < 0) return out_({ ok: false, error: '허용되지 않는 상태값' });
        upsert_('status', 'id', { id: String(b.id), plate: b.plate || '', status: b.status, updated_at: t });
        log_('상태 변경', { id: b.id, plate: b.plate, status: b.status });
        break;
      }
      case 'hide': {
        upsert_('hidden', 'detail_id', { detail_id: String(b.detail_id), plate: b.plate || '', client: b.client || '', model: b.model || '', hidden_at: t });
        log_('차량 삭제(숨김)', { detail_id: b.detail_id, plate: b.plate });
        break;
      }
      case 'unhide': {
        remove_('hidden', 'detail_id', String(b.detail_id));
        log_('차량 복원', { detail_id: b.detail_id, plate: b.plate });
        break;
      }
      case 'price': {
        const num = (v) => (v === '' || v === null || v === undefined || isNaN(Number(v)) ? '' : Math.round(Number(v)));
        const at = findRow_('price', 'id', b.id);
        if (at < 0) return out_({ ok: false, error: '없는 단가 항목' });
        const cur = rows_('price').find((r) => String(r.id) === String(b.id));
        const upd = { ...cur, price: num(b.price), labor: num(b.labor), updated_at: t };
        if (b.part !== undefined && String(b.part).trim()) upd.part = String(b.part).trim().slice(0, 80);
        if (b.model !== undefined && String(b.model).trim()) upd.model = String(b.model).trim().slice(0, 40);
        upsert_('price', 'id', upd);
        log_('단가 수정', { id: b.id, part: upd.part, model: upd.model, price: b.price, labor: b.labor });
        break;
      }
      case 'seed': {
        // 처음 한 번만: 시트가 비어 있을 때 페이지에 들어 있는 초기값을 채운다.
        if (rows_('price').length === 0 && Array.isArray(b.price)) {
          const sh = sheet_('price');
          const vals = b.price.slice(0, 1000).map((p) => [p.id, p.model, p.part, p.price == null ? '' : p.price, p.labor == null ? '' : p.labor, p.sort || 0, t]);
          if (vals.length) sh.getRange(2, 1, vals.length, SHEETS.price.length).setValues(vals);
        }
        if (rows_('status').length === 0 && Array.isArray(b.status)) {
          b.status.forEach((s) => { if (STATUS_VALUES.indexOf(s.status) >= 0) upsert_('status', 'id', { id: String(s.id), plate: s.plate || '', status: s.status, updated_at: t }); });
        }
        if (rows_('hidden').length === 0 && Array.isArray(b.hidden)) {
          b.hidden.forEach((h) => upsert_('hidden', 'detail_id', { detail_id: String(h.detail_id), plate: h.plate || '', client: h.client || '', model: h.model || '', hidden_at: t }));
        }
        log_('초기값 채움', { price: (b.price || []).length });
        break;
      }
      case 'estimate': {
        const total = Math.round(Number(b.total) || 0);
        if (!(total > 0)) return out_({ ok: false, error: '견적 금액이 없습니다' });
        let id = String(b.id || '');
        const exists = id !== '' && findRow_('estimate', 'id', id) > 0;
        if (!exists) id = 'E' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
        const rec = { id: id, detail_id: String(b.detail_id || ''), plate: b.plate || '', model: b.model || '', client: b.client || '', total: total,
          items: String(b.items || '').slice(0, 1000), writer: String(b.writer || '').slice(0, 50), memo: String(b.memo || '').slice(0, 500),
          detail: String(b.detail || '').slice(0, 5000), updated_at: t };
        if (!exists) rec.created_at = t;
        upsert_('estimate', 'id', rec);
        extra.saved_id = id;
        log_(exists ? '견적 수정' : '견적 저장', { id: id, plate: rec.plate, total: total });
        break;
      }
      case 'send_estimate': {
        extra.mail = sendEstimate_(b);
        break;
      }
      case 'del_estimate': {
        remove_('estimate', 'id', String(b.id));
        log_('견적 삭제', { id: b.id });
        break;
      }
      case 'add_price': {
        const model = String(b.model || '').trim(), part = String(b.part || '').trim();
        if (!model || !part) return out_({ ok: false, error: '차종과 부품명을 입력하세요' });
        const num = (v) => (v === '' || v === null || v === undefined || isNaN(Number(v)) ? '' : Math.round(Number(v)));
        const sort = rows_('price').reduce((m, r) => Math.max(m, Number(r.sort) || 0), 0) + 1;
        upsert_('price', 'id', { id: 'P' + Date.now(), model: model, part: part, price: num(b.price), labor: num(b.labor), sort: sort, updated_at: t });
        log_('단가 추가', { model: model, part: part });
        break;
      }
      case 'add_model': {
        const name = String(b.model || '').trim().slice(0, 40);
        if (!name) return out_({ ok: false, error: '차종 이름을 입력하세요' });
        const have = rows_('models').map((r) => String(r.model).trim().toLowerCase()).concat(rows_('price').map((r) => String(r.model).trim().toLowerCase()));
        if (have.indexOf(name.toLowerCase()) >= 0) return out_({ ok: false, error: '이미 있는 차종입니다' });
        upsert_('models', 'model', { model: name, created_at: t });
        log_('차종 추가', { model: name });
        break;
      }
      case 'rename_model': {
        const from = String(b.from || '').trim(), to = String(b.to || '').trim().slice(0, 40);
        if (!from || !to) return out_({ ok: false, error: '차종 이름을 입력하세요' });
        if (from === '범용') return out_({ ok: false, error: '범용은 이름을 바꿀 수 없습니다' });
        const sh = sheet_('price'), head = head_(sh, 'price'), col = head.indexOf('model') + 1, last = sh.getLastRow();
        let n = 0;
        if (last >= 2) {
          const vals = sh.getRange(2, col, last - 1, 1).getValues();
          vals.forEach((v, i) => { if (String(v[0]).trim() === from) { vals[i][0] = to; n++; } });
          sh.getRange(2, col, last - 1, 1).setValues(vals);
        }
        remove_('models', 'model', from);
        if (findRow_('models', 'model', to) < 0) upsert_('models', 'model', { model: to, created_at: t });
        log_('차종 이름 변경', { from: from, to: to, rows: n });
        break;
      }
      case 'del_model': {
        const name = String(b.model || '').trim();
        if (rows_('price').some((r) => String(r.model).trim() === name)) return out_({ ok: false, error: '단가가 남아 있는 차종은 지울 수 없습니다' });
        remove_('models', 'model', name);
        log_('차종 삭제', { model: name });
        break;
      }
      case 'del_price': {
        remove_('price', 'id', String(b.id));
        log_('단가 삭제', { id: b.id });
        break;
      }
      default:
        return out_({ ok: false, error: '알 수 없는 요청' });
    }
    return out_(Object.assign(all_(), extra));
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}
