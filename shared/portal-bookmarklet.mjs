// "고시 확인으로 보내기" 북마크: 장기요양정보시스템(Nexacro 화면)에 로그인한 채 누르면
// 1) 지금 보이는 공지 목록의 구분·제목·날짜·글 번호를 백오피스 고시 확인 창을 새로 열며 넘기고(주소의 # 뒤라 공단 서버로는 가지 않는다),
// 2) 그 창이 "아직 본문이 없는 글"을 알려 주면, 정보시스템이 공지를 열 때 쓰는 요청(selectBillboardDtl.do)을 글마다 대신 불러
//    본문과 첨부(base64)를 그 창으로 넘긴다. 창끼리는 postMessage로만 주고받고, 상대 주소를 확인한다.
// 인증서·로그인 정보·수급자 정보는 읽지 않는다(날짜가 있는 줄만 공지로 본다).

/** Runs on the portal page. Kept ES5 so it works in whatever browser the portal asks for. */
function collect(appUrl) {
  var DATE = /(\d{4})-(\d{2})-(\d{2})/, out = [], seen = {}, host = null;
  var appOrigin = appUrl.replace(/^(https?:\/\/[^/]+).*$/, '$1');
  var squeeze = function (text) { return String(text == null ? '' : text).replace(/\s+/g, ' ').trim(); };
  function add(cells, ids) {
    var date = '', texts = [];
    for (var i = 0; i < cells.length; i++) {
      var text = squeeze(cells[i]);
      if (!text) continue;
      var match = DATE.exec(text);
      if (match && text.length <= 16) { date = match[0]; continue; }
      texts.push(text);
    }
    if (!date || !texts.length) return;
    var title = texts[0];
    for (var j = 1; j < texts.length; j++) if (texts[j].length > title.length) title = texts[j];
    var category = '';
    for (var k = 0; k < texts.length; k++) if (texts[k] !== title && texts[k].length <= 10) { category = texts[k]; break; }
    if (title.length < 4) return;
    var key = date + '|' + title;
    if (seen[key]) return;
    seen[key] = 1;
    out.push({ category: category, title: title, postedAt: date, blbdId: ids ? ids.blbdId : '', artiNo: ids ? ids.artiNo : '' });
  }
  function nexacroGrid(path) {
    try {
      var node = window.nexacro.getApplication(), parts = path.split('.');
      for (var i = 0; i < parts.length && node; i++) node = node[parts[i]];
      return node && node.getCellText && node.getCellCount ? node : null;
    } catch (error) { return null; }
  }
  // 칸 목록을 직접 읽는다(getColumnInfo는 이 화면에서 믿을 수 없다).
  function columnsOf(dataset) {
    var names = {};
    try { for (var i = 0; i < dataset.getColCount(); i++) names[dataset.getColID(i)] = 1; } catch (error) { /* 없으면 빈 목록 */ }
    return names;
  }
  function column(dataset, names, row, name) {
    try { return names[name] ? squeeze(dataset.getColumn(row, name)) : ''; } catch (error) { return ''; }
  }
  var bodies = document.querySelectorAll('.GridBandControl.body');
  for (var b = 0; b < bodies.length; b++) {
    var body = bodies[b];
    if (!body.getClientRects().length) continue; // 숨은 탭(자료실·FAQ)은 건너뛴다
    var grid = nexacroGrid(String(body.id).replace(/\.body$/, ''));
    var dataset = grid && (grid._binddataset || (grid.getBindDataset && grid.getBindDataset()));
    if (dataset && dataset.getRowCount) {
      // 화면에 그려진 줄만이 아니라 목록 전체(스크롤 아래 포함)를 읽는다
      var count = grid.getCellCount('body'), before = out.length, names = columnsOf(dataset);
      for (var r = 0; r < dataset.getRowCount(); r++) {
        var ids = { blbdId: column(dataset, names, r, 'BLBD_ID'), artiNo: column(dataset, names, r, 'ARTI_NO') };
        var written = column(dataset, names, r, 'WRT_DT').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
        if (names.ARTI_TITL && DATE.test(written)) {
          // 공지 목록 자료(ds_mainNoti 등): 구분·제목·작성일을 칸에서 바로 읽는다
          add([column(dataset, names, r, 'BLBD_PTTN_CD_NM'), column(dataset, names, r, 'ARTI_TITL'), written], ids);
          continue;
        }
        var cells = [];
        for (var c = 0; c < count; c++) cells.push(grid.getCellText(r, c));
        add(cells, ids);
      }
      if (out.length > before && !host && grid.parent && grid.parent.transaction) host = grid.parent;
      continue;
    }
    var rows = body.querySelectorAll('.GridRowControl');
    for (var w = 0; w < rows.length; w++) {
      var found = rows[w].querySelectorAll('.GridCellControl'), texts = [];
      for (var x = 0; x < found.length; x++) texts.push(found[x].innerText || found[x].textContent);
      add(texts, null);
    }
  }
  if (!out.length) { alert('가져올 공지 목록을 찾지 못했습니다. 장기요양정보시스템에서 공지사항 목록이 보이는 화면에서 눌러 주세요.'); return; }
  var win = window.open(appUrl + '#portal=' + encodeURIComponent(JSON.stringify({ v: 2, items: out.slice(0, 200) })), '_blank');
  if (!win) { alert('새 창이 막혔습니다. 이 사이트의 팝업을 허용한 뒤 다시 눌러 주세요.'); return; }

  // ---- 2) 본문·첨부: 고시 확인 창이 필요한 글을 알려 주면 하나씩 받아 넘긴다 ----
  function userIp() {
    try {
      var app = window.nexacro.getApplication(), ip = /^\d{1,3}(\.\d{1,3}){3}$/;
      for (var name in app) if (typeof app[name] === 'string' && ip.test(app[name])) return app[name];
      var info = app.gds_userInfo;
      if (info && info.getColCount) for (var i = 0; i < info.getColCount(); i++) { var v = squeeze(info.getColumn(0, info.getColID(i))); if (ip.test(v)) return v; }
    } catch (error) { /* 없으면 빼고 보낸다 */ }
    return '';
  }
  function makeDataset(name) {
    var found = host[name];
    if (!found) { found = new window.nexacro.NormalDataset(name, host); host.addChild(name, found); }
    return found;
  }
  function fetchDetail(item, done) {
    var cond = makeDataset('miso_cond'), desc = makeDataset('miso_desc'), files = makeDataset('miso_files'), finished = false;
    if (!cond.getColCount()) { cond.addColumn('BLBD_ID', 'STRING'); cond.addColumn('ARTI_NO', 'STRING'); cond.addColumn('ATMT_FILE_DOC_NO', 'STRING'); cond.addColumn('LOGIN_ID', 'STRING'); }
    cond.clearData();
    var row = cond.addRow();
    cond.setColumn(row, 'BLBD_ID', item.blbdId); cond.setColumn(row, 'ARTI_NO', item.artiNo);
    desc.clear(); files.clear();
    var finish = function (error) {
      if (finished) return; finished = true;
      if (error) { done({ sourceKey: item.sourceKey, error: error }); return; }
      var list = [];
      for (var f = 0; f < files.getRowCount(); f++) {
        list.push({ name: squeeze(files.getColumn(f, 'ATMT_FILE_NM')), size: Number(files.getColumn(f, 'ATMT_FILE_SIZE')) || 0, data: String(files.getColumn(f, 'ATMT_FILE') || '') });
      }
      done({ sourceKey: item.sourceKey, body: String(desc.getRowCount() ? desc.getColumn(0, 'REG_CONTN') || '' : ''), files: list });
    };
    var timer = setTimeout(function () { finish('응답이 없습니다.'); }, 60000);
    host.fn_misoDetail = function (id, code, message) { clearTimeout(timer); finish(code < 0 ? (message || '불러오지 못했습니다.') : ''); };
    var ip = userIp();
    try {
      host.transaction('misoDetail', 'svcUrl::/t/z/701/selectBillboardDtl.do?_SCRN_ID=nptz701p02' + (ip ? '&_USER_IP=' + ip : ''),
        'gds_userInfo=gds_userInfo ds_cond=miso_cond', 'miso_desc=ds_BillboardDesc miso_files=ds_fileInfoList', '', 'fn_misoDetail');
    } catch (error) { clearTimeout(timer); finish(String(error && error.message || error)); }
  }
  if (window.__misoPortalListener) window.removeEventListener('message', window.__misoPortalListener);
  window.__misoPortalListener = function (event) {
    if (event.origin !== appOrigin || event.source !== win || !event.data || event.data.type !== 'miso-portal-need') return;
    var queue = (event.data.items || []).slice(0, 200);
    if (!host) { win.postMessage({ type: 'miso-portal-done', error: '이 화면에서는 공지 본문을 불러올 수 없습니다.' }, appOrigin); return; }
    (function next() {
      if (!queue.length) { win.postMessage({ type: 'miso-portal-done' }, appOrigin); window.removeEventListener('message', window.__misoPortalListener); return; }
      fetchDetail(queue.shift(), function (result) { result.type = 'miso-portal-detail'; win.postMessage(result, appOrigin); next(); });
    })();
  };
  window.addEventListener('message', window.__misoPortalListener);
}

/** The bookmark address for this backoffice, e.g. `https://miso.example/?view=inbox`. */
export function portalBookmarklet(origin) {
  const appUrl = `${String(origin).replace(/\/+$/, '')}/?view=inbox`;
  return `javascript:${encodeURIComponent(`(${collect.toString()})(${JSON.stringify(appUrl)});void 0`)}`;
}

/** `#portal=…` from the bookmark, as its rows; anything else is null. */
export function readPortalHash(hash) {
  const match = /^#portal=(.+)$/.exec(String(hash ?? ''));
  if (!match) return null;
  try {
    const value = JSON.parse(decodeURIComponent(match[1]));
    return Array.isArray(value?.items) ? value.items : null;
  } catch { return null; }
}

/** Messages from the portal window are trusted only from the long-term-care site. */
export const isPortalOrigin = origin => /^https:\/\/(www\.)?longtermcare\.or\.kr$/.test(String(origin));
export const portalOrigins = ['https://www.longtermcare.or.kr', 'https://longtermcare.or.kr'];
